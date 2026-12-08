// Controlled one-off data transition (Phase 7C): drops the months that were never observed and the
// legacy fields left by the annual materialization. Pure planning plus Firestore I/O; the CLI lives
// in `transition-financial-history.mjs`. Reports carry counts, paths and hashes, never amounts.
import { createHash } from 'node:crypto'
import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs'
import { FieldValue, GeoPoint, Timestamp } from 'firebase-admin/firestore'

export const LEGACY_MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09']
export const PRESERVED_MONTHS = ['10', '11', '12']
export const BACKUP_FORMAT = 'worthward-history-transition-backup@1'
const ALL_MONTHS = [...LEGACY_MONTHS, ...PRESERVED_MONTHS]
const OBSERVATION_FIELDS = ['positionStatus', 'positionAsOf', 'positionCalculatedAt', 'positionClosure']
const PORTFOLIO_LEGACY_FIELDS = ['financialProjectionDirty', 'pendingSections']
const PORTFOLIO_SYNC_PATH = ['detail', 'portfolio', 'sync']

const isReference = (value) =>
  Boolean(value && typeof value === 'object' && typeof value.path === 'string' && value.firestore)
const isPlainObject = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  !(value instanceof Timestamp) &&
  !(value instanceof GeoPoint) &&
  !Buffer.isBuffer(value) &&
  !isReference(value)

/** Lossless JSON form of a Firestore value (timestamps, references, bytes and special numbers). */
export function encodeValue(value) {
  if (value instanceof Timestamp) {
    return { __type: 'timestamp', seconds: value.seconds, nanoseconds: value.nanoseconds }
  }
  if (value instanceof GeoPoint) {
    return { __type: 'geopoint', latitude: value.latitude, longitude: value.longitude }
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return { __type: 'bytes', base64: Buffer.from(value).toString('base64') }
  }
  if (isReference(value)) return { __type: 'reference', path: value.path }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { __type: 'number', value: String(value) }
  }
  if (Array.isArray(value)) return value.map(encodeValue)
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, encodeValue(child)]))
  }
  return value
}

export function decodeValue(value, firestore) {
  if (Array.isArray(value)) return value.map((child) => decodeValue(child, firestore))
  if (value && typeof value === 'object') {
    switch (value.__type) {
      case 'timestamp':
        return new Timestamp(value.seconds, value.nanoseconds)
      case 'geopoint':
        return new GeoPoint(value.latitude, value.longitude)
      case 'bytes':
        return Buffer.from(value.base64, 'base64')
      case 'reference':
        return firestore.doc(value.path)
      case 'number':
        return Number(value.value)
      default:
        return Object.fromEntries(
          Object.entries(value).map(([key, child]) => [key, decodeValue(child, firestore)]),
        )
    }
  }
  return value
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalize(value[key])]),
    )
  }
  return value
}

export const sha256 = (value) =>
  createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex')

const readPath = (data, path) =>
  path.split('.').reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), data)

function removePath(data, path) {
  const keys = path.split('.')
  const last = keys.pop()
  const parent = keys.reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), data)
  if (parent && typeof parent === 'object') delete parent[last]
}

function expenseItems(month) {
  const items = []
  for (const category of Object.values(month?.expenses?.categories || {})) {
    for (const subcategory of Object.values(category?.subcategories || {})) {
      items.push(...Object.values(subcategory?.items || {}))
    }
  }
  return items
}

/**
 * Decides, from the current documents only, what the transition would delete and whether the data
 * still matches the D-6 audit. Returns blockers (stop, report, change nothing) instead of throwing.
 */
export function planTransition({ workspaceId, year, financialYear, portfolioAssets = [], trackingIds = [] }) {
  const blockers = []
  const documents = []
  const counts = { legacyMonths: 0, projectionState: 0, portfolioFlags: 0, preservedMonths: 0 }
  const block = (code, detail) => blockers.push(detail ? { code, detail } : { code })

  if (!financialYear?.exists) {
    block('financial-year-missing')
  } else {
    const data = financialYear.data
    const months = data.months || {}
    if (data.schemaVersion !== 2) block('schema-version-unexpected')
    if (Number(data.year) !== Number(year)) block('year-mismatch')
    for (const key of Object.keys(months)) {
      if (!ALL_MONTHS.includes(key)) block('unexpected-month-key', key)
    }

    const deletions = []
    for (const id of LEGACY_MONTHS) {
      const month = months[id]
      if (!month) continue
      const observed = OBSERVATION_FIELDS.filter((field) => month[field] != null)
      if (observed.length) block('legacy-month-observed', `${id}:${observed.join(',')}`)
      const reconciled = expenseItems(month).filter((item) => item?.source !== 'model' || item?.actual != null)
      if (reconciled.length) block('legacy-month-reconciled', `${id}:${reconciled.length}`)
      if (trackingIds.includes(`${year}-${id}`)) block('legacy-month-tracking', id)
      deletions.push(`months.${id}`)
      counts.legacyMonths += 1
    }
    for (const id of PRESERVED_MONTHS) {
      const month = months[id]
      if (!month) {
        block('preserved-month-missing', id)
        continue
      }
      const allowed = id === '12' ? ['current', 'closed'] : ['closed']
      if (!allowed.includes(month.positionStatus)) block('preserved-month-status-unexpected', id)
      counts.preservedMonths += 1
    }
    if (data.projectionState !== undefined) {
      deletions.push('projectionState')
      counts.projectionState += 1
    }
    if (deletions.length) {
      if (!roundTripIsStable(data)) block('backup-roundtrip-unstable', financialYear.path)
      documents.push(buildDocumentPlan(financialYear, deletions))
    }
  }

  for (const asset of portfolioAssets) {
    const sync = readPath(asset.data, PORTFOLIO_SYNC_PATH.join('.'))
    if (!sync || typeof sync !== 'object') continue
    const deletions = PORTFOLIO_LEGACY_FIELDS.filter((field) => sync[field] !== undefined).map(
      (field) => `${PORTFOLIO_SYNC_PATH.join('.')}.${field}`,
    )
    if (!deletions.length) continue
    counts.portfolioFlags += deletions.length
    if (!roundTripIsStable(asset.data)) block('backup-roundtrip-unstable', asset.path)
    documents.push(buildDocumentPlan(asset, deletions))
  }

  return { workspaceId, year, ok: blockers.length === 0, blockers, documents, counts }
}

// The backup must restore exactly what it holds: encoding, decoding and encoding again is stable.
function roundTripIsStable(data) {
  const reference = (path) => ({ path, firestore: {} })
  const encoded = encodeValue(data)
  return sha256(encodeValue(decodeValue(encoded, { doc: reference }))) === sha256(encoded)
}

function buildDocumentPlan(snapshot, deletions) {
  const values = Object.fromEntries(deletions.map((path) => [path, encodeValue(readPath(snapshot.data, path))]))
  return {
    path: snapshot.path,
    updateTime: snapshot.updateTime,
    deletions,
    deletionHash: sha256(values),
    documentHash: sha256(encodeValue(snapshot.data)),
  }
}

const toSnapshot = (doc) => ({
  exists: doc.exists,
  path: doc.ref.path,
  updateTime: doc.exists ? doc.updateTime.toDate().toISOString() : null,
  data: doc.exists ? doc.data() : null,
})

/** Reads the documents the transition can touch. Read-only. */
export async function readTargets(firestore, { workspaceId, year }) {
  const workspace = firestore.doc(`workspaces/${workspaceId}`)
  const [yearDoc, assets, trackingRefs] = await Promise.all([
    workspace.collection('financialYears').doc(String(year)).get(),
    workspace.collection('modelAssets').get(),
    workspace.collection('expenseTracking').listDocuments(),
  ])
  return {
    financialYear: toSnapshot(yearDoc),
    portfolioAssets: assets.docs.map(toSnapshot),
    trackingIds: trackingRefs.map((reference) => reference.id),
  }
}

/** Dry-run: plan only. */
export async function inspectTransition(firestore, options) {
  return planTransition({ ...options, ...(await readTargets(firestore, options)) })
}

function backupDocument(snapshot, plan) {
  const encoded = encodeValue(snapshot.data)
  return {
    path: plan.path,
    updateTime: plan.updateTime,
    sha256: sha256(encoded),
    deletions: plan.deletions,
    deletionHash: plan.deletionHash,
    data: encoded,
  }
}

/** Verifies a backup file against its own hashes. Throws on any inconsistency. */
export function verifyBackup(backup) {
  if (backup?.format !== BACKUP_FORMAT) throw new Error('Unsupported backup format')
  const body = { ...backup }
  delete body.sha256
  if (sha256(body) !== backup.sha256) throw new Error('Backup file hash mismatch')
  for (const document of backup.documents) {
    if (sha256(document.data) !== document.sha256) throw new Error('Backup document hash mismatch')
    const values = Object.fromEntries(
      document.deletions.map((path) => [path, readPath(document.data, path)]),
    )
    if (sha256(values) !== document.deletionHash) throw new Error('Backup deletion hash mismatch')
  }
  return true
}

export function readBackup(file) {
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  verifyBackup(backup)
  return backup
}

function writeBackupFile(file, backup) {
  const descriptor = openSync(file, 'wx', 0o600)
  try {
    writeSync(descriptor, JSON.stringify(backup))
    fsyncSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
  return readBackup(file)
}

/**
 * Applies the transition. The backup is written, re-read and verified before any write; each
 * document is then changed in its own transaction only if the data about to be deleted is exactly
 * what the backup holds. Returns a report without values.
 */
export async function applyTransition(firestore, { workspaceId, year, backupFile, now = new Date() }) {
  const targets = await readTargets(firestore, { workspaceId, year })
  const plan = planTransition({ workspaceId, year, ...targets })
  if (!plan.ok) return { status: 'blocked', blockers: plan.blockers, counts: plan.counts }
  if (!plan.documents.length) return { status: 'noop', counts: plan.counts, written: 0 }

  const snapshots = new Map(
    [targets.financialYear, ...targets.portfolioAssets].map((snapshot) => [snapshot.path, snapshot]),
  )
  const backup = {
    format: BACKUP_FORMAT,
    createdAt: now.toISOString(),
    projectId: firestore.projectId || null,
    workspaceId,
    year,
    documents: plan.documents.map((document) => backupDocument(snapshots.get(document.path), document)),
  }
  backup.sha256 = sha256(backup)
  const verified = writeBackupFile(backupFile, backup)

  const results = []
  for (const document of verified.documents) {
    results.push(await deleteInTransaction(firestore, document))
  }
  const conflicts = results.filter((result) => result.status === 'conflict')
  const postValidation = await postValidate(firestore, verified.documents)
  return {
    status: conflicts.length || !postValidation.ok ? 'failed' : 'applied',
    counts: plan.counts,
    written: results.filter((result) => result.status === 'written').length,
    documents: results,
    postValidation,
    backup: { file: backupFile, sha256: verified.sha256, documents: verified.documents.length },
  }
}

export async function deleteInTransaction(firestore, document) {
  const reference = firestore.doc(document.path)
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference)
    if (!snapshot.exists) return { path: document.path, status: 'conflict', reason: 'document-missing' }
    const encoded = encodeValue(snapshot.data())
    const present = document.deletions.filter((path) => readPath(encoded, path) !== undefined)
    if (!present.length) return { path: document.path, status: 'unchanged' }
    const values = Object.fromEntries(document.deletions.map((path) => [path, readPath(encoded, path)]))
    // Only data that the backup holds, byte for byte, may be destroyed.
    if (sha256(values) !== document.deletionHash) {
      return { path: document.path, status: 'conflict', reason: 'data-differs-from-backup' }
    }
    transaction.update(
      reference,
      Object.fromEntries(present.map((path) => [path, FieldValue.delete()])),
      { lastUpdateTime: snapshot.updateTime },
    )
    return { path: document.path, status: 'written', deleted: present.length }
  })
}

/** Every deleted path is gone and every other top-level field is unchanged since the backup. */
async function postValidate(firestore, documents) {
  const problems = []
  for (const document of documents) {
    const snapshot = await firestore.doc(document.path).get()
    if (!snapshot.exists) {
      problems.push({ path: document.path, problem: 'document-missing' })
      continue
    }
    const current = encodeValue(snapshot.data())
    const expected = structuredClone(document.data)
    for (const path of document.deletions) removePath(expected, path)
    for (const path of document.deletions) {
      if (readPath(current, path) !== undefined) problems.push({ path: document.path, problem: `still-present:${path}` })
    }
    if (sha256(current) !== sha256(expected)) {
      // Report where it differs (paths only) so a legitimate concurrent change can be told apart.
      for (const key of new Set([...Object.keys(current), ...Object.keys(expected)])) {
        if (sha256(current[key] ?? null) !== sha256(expected[key] ?? null)) {
          problems.push({ path: document.path, problem: `differs:${key}` })
        }
      }
    }
  }
  return { ok: problems.length === 0, problems }
}

/**
 * Restores only the deleted paths, one document at a time. A path that is absent is recreated from
 * the backup; a path that already holds the backed-up value is skipped; a path that now holds
 * anything else is a legitimate later change and is never overwritten.
 */
export async function restoreTransition(firestore, { backupFile, apply = false }) {
  const backup = readBackup(backupFile)
  const results = []
  for (const document of backup.documents) {
    const reference = firestore.doc(document.path)
    const outcome = await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(reference)
      if (!snapshot.exists) return { path: document.path, status: 'document-missing', restored: 0 }
      const current = encodeValue(snapshot.data())
      const updates = {}
      const conflicts = []
      let skipped = 0
      for (const path of document.deletions) {
        const wanted = readPath(document.data, path)
        const found = readPath(current, path)
        if (found === undefined) updates[path] = decodeValue(wanted, firestore)
        else if (sha256(found) === sha256(wanted)) skipped += 1
        else conflicts.push(path)
      }
      const restored = Object.keys(updates).length
      if (apply && restored) {
        transaction.update(reference, updates, { lastUpdateTime: snapshot.updateTime })
      }
      const status = conflicts.length
        ? 'partial-conflict'
        : restored
          ? apply
            ? 'restored'
            : 'restorable'
          : 'already-restored'
      return { path: document.path, status, restored, skipped, conflicts }
    })
    results.push(outcome)
  }
  return { mode: apply ? 'apply' : 'dry-run', documents: results }
}
