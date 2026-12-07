#!/usr/bin/env node
/**
 * One-off administrative reset of Expenses Tracker data (development only).
 *
 * Removes every Tracker record, preference and reconciliation decision, and resets the derived
 * tracker values inside `financialYears` through the canonical projection function
 * (`applyTrackingMonth` with an empty tracking month). Planning, positions, income and every other
 * module are left untouched. Dry-run by default; `--apply` is required to write.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { FieldPath, FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { applyTrackingMonth } from '../features/financial-years/projection.js'
import { currentMonth, currentYear } from '../features/financial-years/service.js'
import { isLegacyUnclassifiedSubcategoryId } from '../shared/expenses/fixture-validation.js'
import { emptyExpenseTrackingMonth } from '../shared/expenses/tracking.js'
import { DEMO_WORKSPACE_ID } from '../shared/workspaces/demo.js'

const CONFIRMATION_ENV = 'WORTHWARD_TRACKER_RESET_CONFIRM'
const PAGE_SIZE = 200
const MONTH_KEYS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
const KNOWN_COLLECTIONS = new Set([
  'achievements',
  'expenseTracking',
  'financialYears',
  'modelAssets',
  'modelConfig',
  'modelExpenses',
  'modelIncome',
  'modelLiabilities',
])
// Workspace-level collections that only ever held Tracker summaries (named in the reset brief).
const TRACKER_ONLY_COLLECTIONS = new Set(['expensesSummary'])
const LEGACY_PLANNING_FIELDS = ['isRemainingEstimate', 'remainingEstimateLevel']
const TRACKING_KEY_PATTERN = /track|reconcil|expensesSummary/i
const ALLOWED_TRACKING_KEYS = new Set(['milestoneTracking', 'expenseTracking'])

// ───────────────────────────── Pure analysis (unit-tested) ─────────────────────────────

/** Items of a month snapshot that still carry values derived from Tracker data. */
function trackerDerivedItemIds(month) {
  const ids = []
  const issues = []
  for (const [categoryId, category] of Object.entries(month?.expenses?.categories || {})) {
    for (const [subcategoryId, subcategory] of Object.entries(category.subcategories || {})) {
      const items = Object.entries(subcategory.items || {})
      const dirtyItems = items.filter(([, item]) => isTrackerDerived(item))
      const subcategoryDirty =
        subcategory.actual != null || Object.keys(subcategory.actualMemberValues || {}).length > 0
      if (!dirtyItems.length && !subcategoryDirty) continue
      // A dirty aggregate is recomputed from all of its items, so every item is affected.
      const affected = subcategoryDirty ? items : dirtyItems
      for (const [itemId, item] of affected) {
        ids.push(itemId)
        if (isTrackerDerived(item) && !item.estimatedMemberValues) {
          issues.push(`${categoryId}/${subcategoryId}/${itemId}: missing estimatedMemberValues`)
        }
      }
    }
  }
  return { ids, issues }
}

function isTrackerDerived(item) {
  return (
    item?.actual != null ||
    (item?.source != null && item.source !== 'model') ||
    Object.keys(item?.actualMemberValues || {}).length > 0
  )
}

function summarizeTrackingDocument(data) {
  const entries = Array.isArray(data?.entries) ? data.entries : []
  const reconciliation =
    data?.reconciliation && typeof data.reconciliation === 'object' ? data.reconciliation : {}
  const decisions = Object.entries(reconciliation)
  const entryItemIds = new Set(entries.map(({ itemId }) => itemId))
  return {
    entries: entries.length,
    decisions: decisions.length,
    explicitZeros: decisions.filter(
      ([itemId, state]) => state?.decision === 'tracked' && !entryItemIds.has(itemId),
    ).length,
    legacyShape:
      data?.schemaVersion !== 2 ||
      ['year', 'month', 'categories', 'total'].some((key) => Object.hasOwn(data || {}, key)) ||
      decisions.some(([, state]) => Object.keys(state || {}).join() !== 'decision'),
  }
}

function findTrackingKeys(value, path, found = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return found
  for (const [key, nested] of Object.entries(value)) {
    if (TRACKING_KEY_PATTERN.test(key) && !ALLOWED_TRACKING_KEYS.has(key)) {
      found.push(`${path}.${key}`)
    }
    findTrackingKeys(nested, `${path}.${key}`, found)
  }
  return found
}

/**
 * Builds the cleanup plan for one workspace from already loaded state. No I/O.
 * `state`: { workspaceId, workspace, trackingTree: [{ path, exists, data }], trackingConfig,
 * financialYears: [{ id, data }], modelExpenses: [{ id, data }], expensesConfig, modelConfigDocs,
 * collections: string[], currentPeriod }.
 */
export function planWorkspace(state) {
  const { workspaceId, currentPeriod } = state
  const plan = {
    workspaceId,
    isDemo: workspaceId === DEMO_WORKSPACE_ID,
    workspaceDocumentExists: Boolean(state.workspace),
    tracker: {
      monthDocuments: [],
      entries: 0,
      decisions: 0,
      explicitZeroConfirmations: 0,
      legacyShapeDocuments: [],
      configPresent: Boolean(state.trackingConfig),
      enabledSubcategories: state.trackingConfig?.enabledSubcategories?.length || 0,
      legacyEnabledSubcategories: (state.trackingConfig?.enabledSubcategories || []).filter(
        isLegacyUnclassifiedSubcategoryId,
      ),
    },
    orphans: { missingParentDocuments: [], nestedDocuments: [], unexpectedIds: [], collections: [] },
    financialYearUpdates: [],
    closedPeriodModifications: [],
    planningLegacy: { modelExpenses: [], financialYearSubcategories: [] },
    residualTrackingKeys: [],
    unknownCollections: [],
    errors: [],
  }

  for (const document of state.trackingTree) {
    const segments = document.path.split('/')
    const relative = segments.slice(3) // workspaces/{id}/expenseTracking/...
    if (relative.length > 1) plan.orphans.nestedDocuments.push(document.path)
    else if (!document.exists) plan.orphans.missingParentDocuments.push(document.path)
    if (relative.length === 1 && !/^\d{4}-(0[1-9]|1[0-2])$/.test(relative[0])) {
      plan.orphans.unexpectedIds.push(document.path)
    }
    if (!document.exists || relative.length > 1) continue
    const summary = summarizeTrackingDocument(document.data)
    plan.tracker.monthDocuments.push(document.path)
    plan.tracker.entries += summary.entries
    plan.tracker.decisions += summary.decisions
    plan.tracker.explicitZeroConfirmations += summary.explicitZeros
    if (summary.legacyShape) plan.tracker.legacyShapeDocuments.push(document.path)
  }

  for (const name of state.collections) {
    if (TRACKER_ONLY_COLLECTIONS.has(name)) plan.orphans.collections.push(name)
    else if (!KNOWN_COLLECTIONS.has(name)) plan.unknownCollections.push(name)
  }

  for (const { id: year, data } of state.financialYears) {
    for (const monthKey of MONTH_KEYS) {
      const month = data?.months?.[monthKey]
      if (!month) continue
      const { ids, issues } = trackerDerivedItemIds(month)
      for (const issue of issues) plan.errors.push(`financialYears/${year}/${monthKey}: ${issue}`)
      for (const category of Object.values(month.expenses?.categories || {})) {
        for (const subcategoryId of Object.keys(category.subcategories || {})) {
          if (isLegacyUnclassifiedSubcategoryId(subcategoryId)) {
            plan.planningLegacy.financialYearSubcategories.push(
              `financialYears/${year}/${monthKey}:${subcategoryId}`,
            )
          }
        }
      }
      if (!ids.length) continue
      const period = `${year}-${monthKey}`
      const update = plan.financialYearUpdates.find((candidate) => candidate.year === year)
      const entry = { month: monthKey, period, items: new Set(ids).size, closed: period < currentPeriod }
      if (update) update.months.push(entry)
      else plan.financialYearUpdates.push({ year, months: [entry] })
      if (entry.closed) plan.closedPeriodModifications.push(period)
    }
  }

  for (const { id, data } of state.modelExpenses) {
    const fields = LEGACY_PLANNING_FIELDS.filter((field) => Object.hasOwn(data, field))
    const legacyId = isLegacyUnclassifiedSubcategoryId(data.subcategoryId)
    if (fields.length || legacyId) {
      plan.planningLegacy.modelExpenses.push({
        id,
        fields,
        subcategoryId: legacyId ? data.subcategoryId : undefined,
      })
    }
  }

  const keySources = [
    ['workspace', state.workspace],
    ...state.modelConfigDocs.map(({ id, data }) => [`modelConfig/${id}`, data]),
    ...state.modelExpenses.map(({ id, data }) => [`modelExpenses/${id}`, data]),
  ]
  for (const [path, data] of keySources) findTrackingKeys(data, path, plan.residualTrackingKeys)

  return plan
}

/** Whether a plan has nothing left to change (the post-apply invariant and idempotency check). */
export function isPlanEmpty(plan) {
  return (
    !plan.tracker.monthDocuments.length &&
    !plan.tracker.configPresent &&
    !plan.financialYearUpdates.length &&
    !plan.orphans.missingParentDocuments.length &&
    !plan.orphans.nestedDocuments.length &&
    !plan.orphans.unexpectedIds.length &&
    !plan.orphans.collections.length
  )
}

/** Resets Tracker-derived values of the planned months with the canonical projection. */
export function cleanFinancialYear(yearData, update) {
  let cleaned = yearData
  for (const { month } of update.months) {
    const { ids } = trackerDerivedItemIds(cleaned.months[month])
    cleaned = applyTrackingMonth(cleaned, month, emptyExpenseTrackingMonth(), new Set(ids))
  }
  const remaining = update.months.filter(
    ({ month }) => trackerDerivedItemIds(cleaned.months[month]).ids.length,
  )
  if (remaining.length) {
    throw new Error(`Tracker values remain after cleanup in ${remaining.map((m) => m.period)}`)
  }
  return cleaned
}

// ───────────────────────────── Firestore I/O ─────────────────────────────

async function readCollection(collection) {
  const documents = []
  let cursor = null
  for (;;) {
    let query = collection.orderBy(FieldPath.documentId()).limit(PAGE_SIZE)
    if (cursor) query = query.startAfter(cursor)
    const snapshot = await query.get()
    for (const document of snapshot.docs) {
      documents.push({ id: document.id, data: document.data(), ref: document.ref, updateTime: document.updateTime })
    }
    if (snapshot.size < PAGE_SIZE) return documents
    cursor = snapshot.docs.at(-1)
  }
}

/** Lists every document (including missing parents of subcollections) under a collection. */
async function readTree(collection, firestore) {
  const tree = []
  for (const reference of await collection.listDocuments()) {
    const snapshot = await reference.get()
    tree.push({
      path: reference.path,
      exists: snapshot.exists,
      data: snapshot.data(),
      updateTime: snapshot.updateTime,
    })
    for (const child of await reference.listCollections()) {
      tree.push(...(await readTree(child, firestore)))
    }
  }
  return tree
}

async function loadState(firestore, workspaceId, currentPeriod) {
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const [workspaceSnapshot, collections, trackingTree] = await Promise.all([
    workspaceRef.get(),
    workspaceRef.listCollections(),
    readTree(workspaceRef.collection('expenseTracking'), firestore),
  ])
  const [financialYears, modelExpenses, modelConfigDocs] = await Promise.all([
    readCollection(workspaceRef.collection('financialYears')),
    readCollection(workspaceRef.collection('modelExpenses')),
    readCollection(workspaceRef.collection('modelConfig')),
  ])
  const trackerOnlyTrees = []
  for (const collection of collections) {
    if (TRACKER_ONLY_COLLECTIONS.has(collection.id)) trackerOnlyTrees.push(...(await readTree(collection, firestore)))
  }
  const configById = Object.fromEntries(modelConfigDocs.map(({ id, data }) => [id, data]))
  return {
    workspaceId,
    workspace: workspaceSnapshot.data() || null,
    collections: collections.map(({ id }) => id),
    trackingTree,
    trackerOnlyTrees,
    trackingConfig: configById.expenseTracking || null,
    expensesConfig: configById.expenses || null,
    modelConfigDocs,
    financialYears,
    modelExpenses,
    currentPeriod,
  }
}

function planningFingerprint(state) {
  const stable = (value) => JSON.stringify(encode(value))
  return createHash('sha256')
    .update(
      stable({
        modelExpenses: state.modelExpenses.map(({ id, data }) => [id, data]),
        expensesConfig: state.expensesConfig,
      }),
    )
    .digest('hex')
}

/** Planned (estimated) totals per financial-year month; must be identical before/after. */
function estimatedTotals(state) {
  return Object.fromEntries(
    state.financialYears.map(({ id, data }) => [
      id,
      Object.fromEntries(
        MONTH_KEYS.filter((key) => data.months?.[key]?.expenses).map((key) => [
          key,
          sumEstimated(data.months[key]),
        ]),
      ),
    ]),
  )
}

function sumEstimated(month) {
  let total = 0
  for (const category of Object.values(month.expenses?.categories || {})) {
    for (const subcategory of Object.values(category.subcategories || {})) {
      for (const item of Object.values(subcategory.items || {})) total += Number(item.estimated) || 0
    }
  }
  return Math.round(total * 100) / 100
}

function effectiveEqualsEstimated(state) {
  const mismatches = []
  for (const { id, data } of state.financialYears) {
    for (const [monthKey, month] of Object.entries(data.months || {})) {
      for (const category of Object.values(month.expenses?.categories || {})) {
        for (const [subId, subcategory] of Object.entries(category.subcategories || {})) {
          for (const [itemId, item] of Object.entries(subcategory.items || {})) {
            if (item.effective !== item.estimated) mismatches.push(`${id}/${monthKey}/${subId}/${itemId}`)
          }
        }
      }
    }
  }
  return mismatches
}

async function applyWorkspace(firestore, workspaceId, options, currentPeriod, backupDir) {
  const before = await loadState(firestore, workspaceId, currentPeriod)
  const plan = planWorkspace(before)
  if (plan.errors.length) throw new Error(`Refusing to apply: ${plan.errors.join('; ')}`)
  if (plan.closedPeriodModifications.length && !options.allowClosedPeriods) {
    throw new Error(
      `Closed periods would be modified (${plan.closedPeriodModifications.join(', ')}). ` +
        'Review the dry-run and pass --allow-closed-periods to authorize this explicitly.',
    )
  }
  if (isPlanEmpty(plan)) return { plan, status: 'clean', backupFile: null }

  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const updates = plan.financialYearUpdates.map((update) => {
    const source = before.financialYears.find(({ id }) => id === update.year)
    return { update, source, cleaned: cleanFinancialYear(source.data, update) }
  })

  const backupFile = await writeBackup(backupDir, workspaceId, before, updates, options.projectId)
  const configRef = workspaceRef.collection('modelConfig').doc('expenseTracking')
  const configDocument = before.modelConfigDocs.find(({ id }) => id === 'expenseTracking')
  // Every document read for the plan must be unchanged when the transaction commits.
  const expected = new Map([
    ...updates.map(({ source }) => [source.ref.path, source.updateTime]),
    ...before.trackingTree
      .filter(({ exists, path }) => exists && path.split('/').length === 4)
      .map(({ path, updateTime }) => [path, updateTime]),
    [configRef.path, configDocument?.updateTime ?? null],
  ])

  await firestore.runTransaction(async (transaction) => {
    const snapshots = await transaction.getAll(...[...expected.keys()].map((path) => firestore.doc(path)))
    for (const snapshot of snapshots) {
      const previous = expected.get(snapshot.ref.path)
      const unchanged = previous ? previous.isEqual(snapshot.updateTime) : !snapshot.exists
      if (!unchanged) throw new Error(`Concurrent change detected at ${snapshot.ref.path}; re-run the dry-run`)
    }
    for (const { source, cleaned } of updates) {
      transaction.set(source.ref, { ...cleaned, updatedAt: FieldValue.serverTimestamp() })
    }
    if (configDocument) transaction.delete(configRef)
  })

  // Tracking tree (including subcollections and missing parents) and tracker-only collections.
  await firestore.recursiveDelete(workspaceRef.collection('expenseTracking'))
  for (const name of plan.orphans.collections) {
    await firestore.recursiveDelete(workspaceRef.collection(name))
  }

  const after = await loadState(firestore, workspaceId, currentPeriod)
  const afterPlan = planWorkspace(after)
  const failures = []
  if (!isPlanEmpty(afterPlan)) failures.push('tracker data remains after cleanup')
  if (planningFingerprint(before) !== planningFingerprint(after)) failures.push('Planning documents changed')
  if (JSON.stringify(estimatedTotals(before)) !== JSON.stringify(estimatedTotals(after))) {
    failures.push('planned totals changed')
  }
  const mismatches = effectiveEqualsEstimated(after)
  if (mismatches.length) failures.push(`effective != estimated at ${mismatches.slice(0, 5)}`)
  if (failures.length) throw new Error(`Post-apply verification failed: ${failures.join('; ')}`)
  return { plan, status: 'cleaned', backupFile, verified: true }
}

// ───────────────────────────── Backup / restore ─────────────────────────────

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

async function writeBackup(directory, workspaceId, state, updates, projectId) {
  const workspaceRef = `workspaces/${workspaceId}`
  const documents = {}
  for (const document of [...state.trackingTree, ...state.trackerOnlyTrees]) if (document.exists) documents[document.path] = encode(document.data)
  if (state.trackingConfig) documents[`${workspaceRef}/modelConfig/expenseTracking`] = encode(state.trackingConfig)
  for (const { source } of updates) documents[`${workspaceRef}/financialYears/${source.id}`] = encode(source.data)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, `${workspaceId}.json`)
  await writeFile(
    file,
    JSON.stringify({ projectId, workspaceId, createdAt: new Date().toISOString(), documents }, null, 2),
    { mode: 0o600 },
  )
  const written = JSON.parse(await readFile(file, 'utf8'))
  if (Object.keys(written.documents).length !== Object.keys(documents).length) {
    throw new Error(`Backup verification failed for ${file}`)
  }
  return file
}

async function restoreBackup(firestore, file, projectId) {
  const backup = JSON.parse(await readFile(resolve(file), 'utf8'))
  if (backup.projectId !== projectId) {
    throw new Error(`Backup belongs to ${backup.projectId}, not ${projectId}`)
  }
  const writer = firestore.bulkWriter()
  for (const [path, value] of Object.entries(backup.documents)) writer.set(firestore.doc(path), decode(value))
  await writer.close()
  return Object.keys(backup.documents).length
}

// ───────────────────────────── CLI ─────────────────────────────

function parseArguments(argumentsList) {
  const parsed = {
    projectId: '',
    workspaceId: '',
    apply: false,
    allowClosedPeriods: false,
    backupDir: '',
    restore: '',
    report: '',
  }
  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]
    const value = () => {
      const next = argumentsList[++index]
      if (!next || next.startsWith('--')) throw new Error(`${argument} requires a value`)
      return next
    }
    if (argument === '--project') parsed.projectId = value()
    else if (argument === '--workspace') parsed.workspaceId = value()
    else if (argument === '--backup-dir') parsed.backupDir = value()
    else if (argument === '--restore') parsed.restore = value()
    else if (argument === '--report') parsed.report = value()
    else if (argument === '--apply') parsed.apply = true
    else if (argument === '--dry-run') parsed.apply = false
    else if (argument === '--allow-closed-periods') parsed.allowClosedPeriods = true
    else if (argument === '--help' || argument === '-h') printHelpAndExit()
    else throw new Error(`Unknown argument: ${argument}`)
  }
  if (!parsed.projectId) throw new Error('--project is required')
  return parsed
}

function printHelpAndExit() {
  console.log(`Usage:
  npm --prefix functions run reset:expense-tracker -- --project PROJECT_ID [options]

Options:
  --project PROJECT_ID      Firebase project ID (required, always printed)
  --workspace ID            Process one workspace (default: every workspace, including demo)
  --apply                   Delete Tracker data (default is a read-only dry-run)
  --allow-closed-periods    Authorize resetting tracker values in months before the current one
  --backup-dir PATH         Backup folder (default: ~/worthward-backups/expense-tracker-reset/...)
  --restore FILE            Restore one workspace backup (requires --apply)
  --report PATH             Also write the JSON report to PATH

Apply against a real project also requires ${CONFIRMATION_ENV}=PROJECT_ID.
`)
  process.exit(0)
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim()
  const target = { projectId: options.projectId, emulatorHost: emulatorHost || null }
  const mode = options.restore ? 'restore' : options.apply ? 'apply' : 'dry-run'
  console.log(`Firebase project: ${options.projectId}${emulatorHost ? ` (emulator ${emulatorHost})` : ''}`)
  console.log(`Mode: ${mode}`)
  if (options.apply && !emulatorHost && process.env[CONFIRMATION_ENV] !== options.projectId) {
    throw new Error(`Set ${CONFIRMATION_ENV}=${options.projectId} to authorize writes to this project.`)
  }

  const firestore = getFirestore(
    initializeApp({
      projectId: options.projectId,
      ...(emulatorHost ? {} : { credential: applicationDefault() }),
    }),
  )

  if (options.restore) {
    if (!options.apply) throw new Error('--restore requires --apply')
    console.log(`Restored ${await restoreBackup(firestore, options.restore, options.projectId)} documents.`)
    return
  }

  const currentPeriod = `${currentYear()}-${currentMonth()}`
  const workspaceIds = options.workspaceId ?
    [options.workspaceId] :
    (await firestore.collection('workspaces').listDocuments()).map(({ id }) => id).sort()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir =
    options.backupDir ||
    join(homedir(), 'worthward-backups', 'expense-tracker-reset', `${options.projectId}-${stamp}`)

  const results = []
  for (const workspaceId of workspaceIds) {
    try {
      if (options.apply) {
        const result = await applyWorkspace(firestore, workspaceId, options, currentPeriod, backupDir)
        results.push({ workspaceId, status: result.status, backupFile: result.backupFile, plan: result.plan })
      } else {
        const plan = planWorkspace(await loadState(firestore, workspaceId, currentPeriod))
        results.push({ workspaceId, status: isPlanEmpty(plan) ? 'clean' : 'pending', plan })
      }
    } catch (error) {
      results.push({ workspaceId, status: 'error', error: error.message })
    }
  }

  const report = {
    ...target,
    mode,
    currentPeriod,
    backupDir: options.apply ? backupDir : null,
    workspaces: results.length,
    results,
  }
  const output = JSON.stringify(report, null, 2)
  console.log(output)
  if (options.report) await writeFile(resolve(options.report), output, { mode: 0o600 })
  if (results.some(({ status }) => status === 'error')) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
