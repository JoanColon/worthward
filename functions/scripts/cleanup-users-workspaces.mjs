#!/usr/bin/env node
/**
 * One-off administrative cleanup of users and workspaces (development/production hygiene).
 *
 * Keeps an explicit allow-list of users and every workspace they belong to, plus the reserved demo
 * workspace. Everything else is removed by reusing the production deletion services
 * (`deleteWorkspaceData`, `deleteAccountData`). Dry-run by default; `--apply` is required to write.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { deleteAccountData } from '../features/accounts/service.js'
import { deleteWorkspaceData } from '../features/workspaces/service.js'
import { workspaceOwnerId } from '../features/workspaces/access.js'
import { DEMO_WORKSPACE_ID, isDemoWorkspaceId } from '../shared/workspaces/demo.js'

const CONFIRMATION_ENV = 'WORTHWARD_CLEANUP_CONFIRM'

// ───────────────────────────── Pure planning (unit-tested) ─────────────────────────────

/**
 * Builds the cleanup plan from loaded state. No I/O.
 * `state`: { keepUsers, keepWorkspaces, authUsers, userDocs: [{ id, paths }], workspaces:
 * [{ id, exists, data }], invites: [{ id, data }], purchases: [{ id, data }], references }.
 */
export function buildCleanupPlan(state) {
  const keepUsers = new Set(state.keepUsers)
  const keepWorkspaces = new Set([...state.keepWorkspaces, DEMO_WORKSPACE_ID])
  const authIds = new Set(state.authUsers.map(({ uid }) => uid))
  const errors = []
  const conflicts = []

  for (const uid of keepUsers) {
    if (!authIds.has(uid)) errors.push(`Keep user ${uid} does not exist in Authentication`)
  }

  const users = state.authUsers.map((user) => {
    const doc = state.userDocs.find(({ id }) => id === user.uid)
    return {
      uid: user.uid,
      email: user.email || null,
      providers: user.providerIds,
      lastSignIn: user.lastSignIn || null,
      action: keepUsers.has(user.uid) ? 'keep' : 'delete',
      userDocument: Boolean(doc),
      privateDocuments: doc?.privateDocuments || [],
    }
  })
  const orphanUserDocs = state.userDocs
    .filter(({ id }) => !authIds.has(id) && !keepUsers.has(id))
    .map(({ id }) => id)

  const workspaces = state.workspaces.map(({ id, exists, data }) => {
    const memberIds = data?.memberIds || []
    const keptMembers = memberIds.filter((memberId) => keepUsers.has(memberId))
    const removedMembers = memberIds.filter(
      (memberId) => !keepUsers.has(memberId) && !isDemoWorkspaceId(id),
    )
    const keep = isDemoWorkspaceId(id) || keepWorkspaces.has(id) || keptMembers.length > 0
    const ownerId = workspaceOwnerId(data || {})
    if (keep && !isDemoWorkspaceId(id) && ownerId && !keepUsers.has(ownerId)) {
      conflicts.push(
        `Workspace ${id} has a kept member but its owner ${ownerId} would be deleted; decide ownership first`,
      )
    }
    return {
      id,
      name: data?.name || null,
      type: data?.type || null,
      ownerId,
      memberIds,
      tier: data?.entitlement?.tier || null,
      documentExists: exists,
      action: keep ? 'keep' : 'delete',
      reason: isDemoWorkspaceId(id) ?
        'reserved demo workspace' :
        keep ?
          `member(s) kept: ${keptMembers.join(', ')}` :
          exists ?
            'no kept member' :
            'orphan: subcollections without workspace document',
      membersToRemove: keep && removedMembers.length ? removedMembers : [],
    }
  })
  const deletedWorkspaceIds = new Set(
    workspaces.filter(({ action }) => action === 'delete').map(({ id }) => id),
  )
  const deletedUserIds = new Set(users.filter(({ action }) => action === 'delete').map(({ uid }) => uid))
  for (const id of orphanUserDocs) deletedUserIds.add(id)

  const invites = state.invites.map(({ id, data }) => {
    const reasons = []
    if (deletedWorkspaceIds.has(data.workspaceId)) reasons.push('workspace deleted')
    if (deletedUserIds.has(data.createdBy)) reasons.push('creator deleted')
    if (deletedUserIds.has(data.acceptedBy)) reasons.push('acceptor deleted')
    if (!state.workspaces.some((workspace) => workspace.id === data.workspaceId)) {
      reasons.push('workspace missing')
    }
    return {
      id: id.slice(0, 8),
      fullId: id,
      workspaceId: data.workspaceId,
      status: data.status,
      action: reasons.length ? 'delete' : 'keep',
      reason: reasons.join(', ') || 'kept workspace and users',
    }
  })
  const purchases = state.purchases.map(({ id, data }) => ({
    id: id.slice(0, 8),
    fullId: id,
    userId: data.userId,
    action: keepUsers.has(data.userId) ? 'keep' : 'delete',
  }))

  // Kept users' preferences must not point at deleted workspaces.
  const userPreferenceFixes = state.userDocs
    .filter(({ id }) => keepUsers.has(id))
    .flatMap(({ id, data }) => {
      const fixes = []
      if (data?.activeWorkspaceId && deletedWorkspaceIds.has(data.activeWorkspaceId)) {
        fixes.push({ uid: id, field: 'activeWorkspaceId', workspaceId: data.activeWorkspaceId })
      }
      for (const workspaceId of Object.keys(data?.quickLinksByWorkspace || {})) {
        if (deletedWorkspaceIds.has(workspaceId)) {
          fixes.push({ uid: id, field: 'quickLinksByWorkspace', workspaceId })
        }
      }
      return fixes
    })

  const billing = {
    deletedUsersWithSubscription: users
      .filter(({ action, privateDocuments }) => action === 'delete' && privateDocuments.includes('subscription'))
      .map(({ uid }) => uid),
    deletedUsersWithTrial: users
      .filter(({ action, privateDocuments }) => action === 'delete' && privateDocuments.includes('trial'))
      .map(({ uid }) => uid),
    purchaseRecordsToDelete: purchases.filter(({ action }) => action === 'delete').length,
    deletedProWorkspaces: workspaces
      .filter(({ action, tier }) => action === 'delete' && tier === 'pro')
      .map(({ id }) => id),
    keptWorkspacesWithDeletedOwnerEntitlement: conflicts.length,
  }

  return {
    errors,
    conflicts,
    users,
    orphanUserDocs,
    workspaces,
    invites,
    purchases,
    userPreferenceFixes,
    billing,
    otherReferences: state.references || [],
    counts: {
      usersToDelete: users.filter(({ action }) => action === 'delete').length,
      usersToKeep: users.filter(({ action }) => action === 'keep').length,
      workspacesToDelete: deletedWorkspaceIds.size,
      workspacesToKeep: workspaces.filter(({ action }) => action === 'keep').length,
      invitesToDelete: invites.filter(({ action }) => action === 'delete').length,
      purchasesToDelete: billing.purchaseRecordsToDelete,
      orphanUserDocs: orphanUserDocs.length,
    },
  }
}

export function isCleanupPlanEmpty(plan) {
  const { counts } = plan
  return (
    !counts.usersToDelete &&
    !counts.workspacesToDelete &&
    !counts.invitesToDelete &&
    !counts.purchasesToDelete &&
    !counts.orphanUserDocs &&
    !plan.userPreferenceFixes.length &&
    !plan.workspaces.some(({ membersToRemove }) => membersToRemove.length)
  )
}

/** Finds occurrences of deleted UIDs inside documents of kept workspaces (keys and values). */
export function findUserReferences(documents, deletedUids) {
  const found = []
  const visit = (value, path, documentPath) => {
    if (typeof value === 'string') {
      if (deletedUids.has(value)) found.push({ document: documentPath, field: path, uid: value })
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, documentPath))
    } else if (value && typeof value === 'object') {
      for (const [key, nested] of Object.entries(value)) {
        if (deletedUids.has(key)) found.push({ document: documentPath, field: `${path}.${key}`, uid: key })
        visit(nested, path ? `${path}.${key}` : key, documentPath)
      }
    }
  }
  for (const { path, data } of documents) visit(data, '', path)
  return found
}

// ───────────────────────────── Firestore / Auth I/O ─────────────────────────────

async function readTree(collection) {
  const tree = []
  for (const reference of await collection.listDocuments()) {
    const snapshot = await reference.get()
    tree.push({ path: reference.path, exists: snapshot.exists, data: snapshot.data() })
    for (const child of await reference.listCollections()) tree.push(...(await readTree(child)))
  }
  return tree
}

async function listAuthUsers(auth) {
  const users = []
  let pageToken
  do {
    const page = await auth.listUsers(1000, pageToken)
    users.push(
      ...page.users.map((user) => ({
        uid: user.uid,
        email: user.email || null,
        displayName: user.displayName || null,
        providerIds: user.providerData.map(({ providerId }) => providerId),
        disabled: user.disabled,
        createdAt: user.metadata.creationTime,
        lastSignIn: user.metadata.lastSignInTime || null,
      })),
    )
    pageToken = page.pageToken
  } while (pageToken)
  return users
}

async function loadState(firestore, auth, options) {
  const authUsers = await listAuthUsers(auth)
  const userDocs = []
  for (const reference of await firestore.collection('users').listDocuments()) {
    const snapshot = await reference.get()
    const privateDocuments = (await reference.collection('private').listDocuments()).map(({ id }) => id)
    userDocs.push({ id: reference.id, data: snapshot.data(), privateDocuments })
  }
  const workspaces = []
  for (const reference of await firestore.collection('workspaces').listDocuments()) {
    const snapshot = await reference.get()
    workspaces.push({ id: reference.id, exists: snapshot.exists, data: snapshot.data() })
  }
  const invites = (await firestore.collection('workspaceInvites').get()).docs.map((doc) => ({
    id: doc.id,
    data: doc.data(),
  }))
  const purchases = (await firestore.collection('billingPurchases').get()).docs.map((doc) => ({
    id: doc.id,
    data: doc.data(),
  }))

  // Scan kept workspaces (except demo, which is never modified) for references to deleted users.
  const keepUsers = new Set(options.keepUsers)
  const deleted = new Set(authUsers.map(({ uid }) => uid).filter((uid) => !keepUsers.has(uid)))
  const references = []
  for (const { id, exists, data } of workspaces) {
    const keeps =
      !isDemoWorkspaceId(id) && exists && (data?.memberIds || []).some((m) => keepUsers.has(m))
    if (!keeps) continue
    const documents = []
    for (const collection of await firestore.collection('workspaces').doc(id).listCollections()) {
      documents.push(...(await readTree(collection)).filter((doc) => doc.exists))
    }
    documents.push({ path: `workspaces/${id}`, data })
    // Membership fields of the workspace document are handled by the account deletion itself.
    references.push(
      ...findUserReferences(documents, deleted).filter(
        ({ document, field }) =>
          !(document === `workspaces/${id}` && /^(memberIds\[|members\.)/.test(field)),
      ),
    )
  }
  return { ...options, authUsers, userDocs, workspaces, invites, purchases, references }
}

// ───────────────────────────── Backup ─────────────────────────────

function encode(value) {
  if (value instanceof Timestamp) {
    return { $timestamp: { seconds: value.seconds, nanoseconds: value.nanoseconds } }
  }
  if (Array.isArray(value)) return value.map(encode)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]))
  }
  return value
}

function decode(value) {
  if (Array.isArray(value)) return value.map(decode)
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === '$timestamp') {
      return new Timestamp(value.$timestamp.seconds, value.$timestamp.nanoseconds)
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]))
  }
  return value
}

async function writeBackup(directory, firestore, state, plan, projectId) {
  const documents = {}
  const deletedWorkspaces = plan.workspaces.filter(({ action }) => action === 'delete')
  for (const { id } of deletedWorkspaces) {
    const reference = firestore.collection('workspaces').doc(id)
    const snapshot = await reference.get()
    if (snapshot.exists) documents[reference.path] = encode(snapshot.data())
    for (const collection of await reference.listCollections()) {
      for (const doc of await readTree(collection)) if (doc.exists) documents[doc.path] = encode(doc.data)
    }
  }
  const affectedUsers = new Set([
    ...plan.users.filter(({ action }) => action === 'delete').map(({ uid }) => uid),
    ...plan.orphanUserDocs,
    ...plan.userPreferenceFixes.map(({ uid }) => uid),
  ])
  for (const uid of affectedUsers) {
    const reference = firestore.collection('users').doc(uid)
    const snapshot = await reference.get()
    if (snapshot.exists) documents[reference.path] = encode(snapshot.data())
    for (const collection of await reference.listCollections()) {
      for (const doc of await readTree(collection)) if (doc.exists) documents[doc.path] = encode(doc.data)
    }
  }
  for (const item of [...plan.invites, ...plan.purchases].filter(({ action }) => action === 'delete')) {
    const source = [...state.invites, ...state.purchases].find(({ id }) => id === item.fullId)
    const collection = state.invites.includes(source) ? 'workspaceInvites' : 'billingPurchases'
    documents[`${collection}/${item.fullId}`] = encode(source.data)
  }
  // Kept workspaces whose members are edited: keep the original root document.
  for (const { id, membersToRemove } of plan.workspaces) {
    if (!membersToRemove.length) continue
    const snapshot = await firestore.collection('workspaces').doc(id).get()
    documents[`workspaces/${id}`] = encode(snapshot.data())
  }
  const authRecords = state.authUsers.filter(({ uid }) =>
    plan.users.some((user) => user.uid === uid && user.action === 'delete'),
  )

  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, 'backup.json')
  await writeFile(
    file,
    JSON.stringify(
      {
        projectId,
        createdAt: new Date().toISOString(),
        note: 'Firestore documents are restorable with --restore. Authentication accounts are NOT restorable; authRecords are for reference only (no credentials).',
        authRecords,
        documents,
      },
      null,
      2,
    ),
    { mode: 0o600 },
  )
  const written = JSON.parse(await readFile(file, 'utf8'))
  if (Object.keys(written.documents).length !== Object.keys(documents).length) {
    throw new Error(`Backup verification failed for ${file}`)
  }
  return { file, documents: Object.keys(documents).length, authRecords: authRecords.length }
}

async function restoreBackup(firestore, file, projectId) {
  const backup = JSON.parse(await readFile(resolve(file), 'utf8'))
  if (backup.projectId !== projectId) throw new Error(`Backup belongs to ${backup.projectId}, not ${projectId}`)
  const writer = firestore.bulkWriter()
  for (const [path, value] of Object.entries(backup.documents)) writer.set(firestore.doc(path), decode(value))
  await writer.close()
  return Object.keys(backup.documents).length
}

// ───────────────────────────── Apply ─────────────────────────────

async function fingerprintKept(firestore, plan) {
  const hash = createHash('sha256')
  for (const { id } of plan.workspaces.filter(({ action }) => action === 'keep').sort((a, b) => a.id.localeCompare(b.id))) {
    const reference = firestore.collection('workspaces').doc(id)
    const documents = []
    for (const collection of await reference.listCollections()) {
      documents.push(...(await readTree(collection)).filter((doc) => doc.exists))
    }
    documents.sort((a, b) => a.path.localeCompare(b.path))
    hash.update(JSON.stringify(documents.map(({ path, data }) => [path, encode(data)])))
  }
  return hash.digest('hex')
}

async function apply(firestore, auth, plan, options, state) {
  if (plan.errors.length || plan.conflicts.length) {
    throw new Error(`Refusing to apply: ${[...plan.errors, ...plan.conflicts].join('; ')}`)
  }
  const { counts } = plan
  if (
    options.expectUsers !== counts.usersToDelete ||
    options.expectWorkspaces !== counts.workspacesToDelete
  ) {
    throw new Error(
      `Expected counts differ: plan deletes ${counts.usersToDelete} users and ${counts.workspacesToDelete} workspaces; ` +
        `got --expect-users ${options.expectUsers} --expect-workspaces ${options.expectWorkspaces}`,
    )
  }
  if (isCleanupPlanEmpty(plan)) return { status: 'clean' }

  const backup = await writeBackup(options.backupDir, firestore, state, plan, options.projectId)
  const keptBefore = await fingerprintKept(firestore, plan)
  const log = []

  // 1. Workspaces to delete: the production deletion service (marks pending, drops invites, recursive).
  for (const workspace of plan.workspaces.filter(({ action }) => action === 'delete')) {
    const reference = firestore.collection('workspaces').doc(workspace.id)
    if (workspace.documentExists) await deleteWorkspaceData(firestore, reference)
    else await firestore.recursiveDelete(reference)
    log.push(`workspace ${workspace.id} deleted`)
  }
  // 2. Remaining invitations / purchases that reference deleted users.
  for (const invite of plan.invites.filter(({ action }) => action === 'delete')) {
    await firestore.recursiveDelete(firestore.collection('workspaceInvites').doc(invite.fullId))
  }
  // 3. Accounts: the production account deletion (guest memberships, purchases, user doc, Auth).
  for (const user of plan.users.filter(({ action }) => action === 'delete')) {
    try {
      await deleteAccountData(firestore, { auth, userId: user.uid })
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error
      await firestore.recursiveDelete(firestore.collection('users').doc(user.uid))
    }
    log.push(`user ${user.uid} deleted`)
  }
  for (const uid of plan.orphanUserDocs) {
    await firestore.recursiveDelete(firestore.collection('users').doc(uid))
  }
  // 4. Kept users' preferences pointing at deleted workspaces.
  for (const fix of plan.userPreferenceFixes) {
    const reference = firestore.collection('users').doc(fix.uid)
    await reference.update(
      fix.field === 'activeWorkspaceId' ?
        { activeWorkspaceId: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() } :
        { [`quickLinksByWorkspace.${fix.workspaceId}`]: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() },
    )
  }

  // Verification: re-plan must be empty and kept workspaces untouched.
  const after = await loadState(firestore, auth, options)
  const afterPlan = buildCleanupPlan(after)
  const failures = []
  if (!isCleanupPlanEmpty(afterPlan)) failures.push('cleanup plan is not empty after apply')
  if (afterPlan.users.length !== options.keepUsers.length) failures.push('Authentication users differ from the keep list')
  const keptAfter = await fingerprintKept(firestore, afterPlan)
  const membershipEdited = plan.workspaces.some(({ membersToRemove }) => membersToRemove.length)
  if (!membershipEdited && keptBefore !== keptAfter) failures.push('kept workspace data changed')
  if (failures.length) throw new Error(`Post-apply verification failed: ${failures.join('; ')}`)
  return { status: 'cleaned', backup, log, kept: afterPlan.counts, verified: true }
}

// ───────────────────────────── CLI ─────────────────────────────

function parseArguments(argumentsList) {
  const parsed = {
    projectId: '',
    keepUsers: [],
    keepWorkspaces: [DEMO_WORKSPACE_ID],
    apply: false,
    backupDir: '',
    restore: '',
    report: '',
    expectUsers: null,
    expectWorkspaces: null,
  }
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]
    const value = () => {
      const next = argumentsList[++index]
      if (!next || next.startsWith('--')) throw new Error(`${argument} requires a value`)
      return next
    }
    if (argument === '--project') parsed.projectId = value()
    else if (argument === '--keep-user') parsed.keepUsers.push(value())
    else if (argument === '--keep-workspace') parsed.keepWorkspaces.push(value())
    else if (argument === '--expect-users') parsed.expectUsers = Number(value())
    else if (argument === '--expect-workspaces') parsed.expectWorkspaces = Number(value())
    else if (argument === '--backup-dir') parsed.backupDir = value()
    else if (argument === '--restore') parsed.restore = value()
    else if (argument === '--report') parsed.report = value()
    else if (argument === '--apply') parsed.apply = true
    else if (argument === '--dry-run') parsed.apply = false
    else if (argument === '--help' || argument === '-h') printHelpAndExit()
    else throw new Error(`Unknown argument: ${argument}`)
  }
  if (!parsed.projectId) throw new Error('--project is required')
  if (!parsed.restore && !parsed.keepUsers.length) throw new Error('At least one --keep-user is required')
  return parsed
}

function printHelpAndExit() {
  console.log(`Usage:
  npm --prefix functions run cleanup:users-workspaces -- --project ID --keep-user UID [--keep-user UID] [options]

Options:
  --keep-workspace ID       Extra workspace to keep (${DEMO_WORKSPACE_ID} and every workspace of a kept user are always kept)
  --apply                   Delete (default is a read-only dry-run)
  --expect-users N          Required with --apply: users the dry-run reported for deletion
  --expect-workspaces N     Required with --apply: workspaces the dry-run reported for deletion
  --backup-dir PATH         Backup folder (default: ~/worthward-backups/user-cleanup/...)
  --restore FILE            Restore Firestore documents from a backup (requires --apply); Auth is not restorable
  --report PATH             Also write the JSON report to PATH

Apply against a real project also requires ${CONFIRMATION_ENV}=PROJECT_ID.
`)
  process.exit(0)
}

function printTables(plan) {
  const pad = (value, width) => String(value ?? '').padEnd(width)
  console.log('\nUSERS')
  for (const u of plan.users) {
    console.log(`  ${pad(u.action.toUpperCase(), 7)}${pad(u.uid, 30)}${pad(u.email, 38)}${pad(u.providers.join('+') || 'anon', 14)}${u.privateDocuments.join(',')}`)
  }
  if (plan.orphanUserDocs.length) console.log(`  ORPHAN user docs without Auth account: ${plan.orphanUserDocs.join(', ')}`)
  console.log('\nWORKSPACES')
  for (const w of plan.workspaces) {
    console.log(`  ${pad(w.action.toUpperCase(), 7)}${pad(w.id, 24)}${pad(w.name, 22)}${pad(w.type, 9)}${pad(w.tier || '-', 6)}owner ${w.ownerId || '-'} | ${w.reason}`)
  }
  console.log('\nINVITES')
  for (const i of plan.invites) console.log(`  ${pad(i.action.toUpperCase(), 7)}${pad(i.id, 10)}${pad(i.status, 10)}ws ${i.workspaceId} | ${i.reason}`)
  console.log(`\nBILLING purchases to delete: ${plan.billing.purchaseRecordsToDelete}`)
  console.log(`  deleted users with subscription doc: ${plan.billing.deletedUsersWithSubscription.join(', ') || '-'}`)
  console.log(`  deleted users with trial doc: ${plan.billing.deletedUsersWithTrial.join(', ') || '-'}`)
  console.log(`  deleted Pro workspaces: ${plan.billing.deletedProWorkspaces.join(', ') || '-'}`)
  console.log(`\nKept-user preference fixes: ${plan.userPreferenceFixes.length}`)
  console.log(`Kept-workspace membership cleanups: ${plan.workspaces.filter((w) => w.membersToRemove.length).map((w) => `${w.id}:${w.membersToRemove}`).join(' ') || 'none'}`)
  console.log(`Other references to deleted users inside kept workspaces (report only): ${plan.otherReferences.length}`)
  for (const r of plan.otherReferences.slice(0, 20)) console.log(`  ${r.document} ${r.field}`)
  if (plan.errors.length || plan.conflicts.length) console.log(`\nBLOCKERS:\n  ${[...plan.errors, ...plan.conflicts].join('\n  ')}`)
  console.log(`\nCOUNTS ${JSON.stringify(plan.counts)}`)
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim()
  console.log(`Firebase project: ${options.projectId}${emulatorHost ? ` (emulator ${emulatorHost})` : ''}`)
  console.log(`Mode: ${options.restore ? 'restore' : options.apply ? 'apply' : 'dry-run'}`)
  if (options.apply && !emulatorHost && process.env[CONFIRMATION_ENV] !== options.projectId) {
    throw new Error(`Set ${CONFIRMATION_ENV}=${options.projectId} to authorize writes to this project.`)
  }
  const app = initializeApp({
    projectId: options.projectId,
    ...(emulatorHost ? {} : { credential: applicationDefault() }),
  })
  const firestore = getFirestore(app)
  const auth = getAuth(app)

  if (options.restore) {
    if (!options.apply) throw new Error('--restore requires --apply')
    console.log(`Restored ${await restoreBackup(firestore, options.restore, options.projectId)} documents.`)
    return
  }

  options.backupDir =
    options.backupDir ||
    join(homedir(), 'worthward-backups', 'user-cleanup', `${options.projectId}-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  const state = await loadState(firestore, auth, options)
  const plan = buildCleanupPlan(state)
  printTables(plan)
  let result = null
  if (options.apply) {
    result = await apply(firestore, auth, plan, options, state)
    console.log(JSON.stringify(result, null, 2))
  }
  if (options.report) {
    await writeFile(resolve(options.report), JSON.stringify({ projectId: options.projectId, plan, result }, null, 2), { mode: 0o600 })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
