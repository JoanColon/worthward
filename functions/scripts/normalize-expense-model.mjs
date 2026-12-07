#!/usr/bin/env node
/**
 * Administrative normalization of persisted Expenses Planning data to the current model.
 *
 * It only rewrites identifiers and classification flags; it never changes amounts, calendars,
 * ownership, necessity, item IDs or any financial value:
 *   1. `modelExpenses`: a missing `entryMode` becomes `detailed` (the behaviour Planning already
 *      gives those items); the pre-Unclassified subcategory `${categoryId}_other` becomes
 *      `${categoryId}_unclassified`, and a detailed item there (or any `isRemainingEstimate`
 *      residual) gets the canonical Unclassified flags (see planItem).
 *   2. `financialYears`: the same subcategory key is renamed inside every expense month snapshot.
 *      The subtree is moved verbatim, so values (including closed periods) are untouched.
 *   3. `modelConfig/expenseTracking`: legacy ids in `enabledSubcategories` are renamed.
 * An invalid `entryMode`, an ambiguous legacy item or a snapshot that already holds the target
 * key are reported as blockers and never rewritten.
 *
 * Dry-run by default. `--apply` requires `--workspace`, a backup is written first, writes run in
 * one transaction guarded by the document update times, and the result is verified afterwards.
 * Writes touch `modelExpenses`, `financialYears` and `modelConfig/expenseTracking` only, which
 * do not trigger a projection rebuild (triggers listen to modelConfig/{assets,liabilities,income,
 * expenses}).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { FieldPath, FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { currentMonth, currentYear } from '../features/financial-years/service.js'
import { expenseCategoryIds, getExpenseSubcategory, unclassifiedSubcategoryId } from '../shared/expenses/categories.js'
import { isExpenseTrackingEligible } from '../shared/expenses/tracker-ux.js'
import { contractViolations } from '../shared/expenses/contract.js'
import { isLegacyUnclassifiedSubcategoryId } from '../shared/expenses/fixture-validation.js'

const CONFIRMATION_ENV = 'WORTHWARD_NORMALIZE_CONFIRM'
const MONTH_KEYS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))
const LEGACY_FIELDS = ['isRemainingEstimate', 'remainingEstimateLevel']
const NORMALIZED_FIELDS = ['entryMode', 'subcategoryId', 'isUnclassified', 'unclassifiedLevel', ...LEGACY_FIELDS]

// ───────────────────────────── Pure analysis (unit-testable) ─────────────────────────────

/** `food_other` → `food_unclassified`; anything else is returned unchanged. */
export function normalizedSubcategoryId(categoryId, subcategoryId) {
  return isLegacyUnclassifiedSubcategoryId(subcategoryId) && subcategoryId === `${categoryId}_other`
    ? unclassifiedSubcategoryId(categoryId)
    : subcategoryId
}

/** Legacy id → canonical id, for a legacy id found under a category (null when not legacy). */
function legacyTarget(categoryId, subcategoryId) {
  const target = normalizedSubcategoryId(categoryId, subcategoryId)
  return target === subcategoryId ? null : target
}

/**
 * Changes needed by one expense document, or blockers when it cannot be normalized safely.
 * Canonical contract (see createExpense/breakdown in the financial-model service):
 *   - a category total is `simple`, lives in `${categoryId}_unclassified` and has no flag;
 *   - a category residual is `detailed`, in `${categoryId}_unclassified`, with
 *     `isUnclassified: true` and `unclassifiedLevel: 'category'`;
 *   - a subcategory residual keeps its subcategory with `isUnclassified: true` and
 *     `unclassifiedLevel: 'subcategory'`.
 * `isRemainingEstimate`/`remainingEstimateLevel` are the pre-Unclassified spelling of the residual
 * flags and are removed once mapped.
 */
export function planItem({ id, data }) {
  const changes = {}
  const remove = []
  const blockers = []
  const legacyId = isLegacyUnclassifiedSubcategoryId(data.subcategoryId) && data.subcategoryId === `${data.categoryId}_other`
  const residual = data.isRemainingEstimate === true
  const level = data.remainingEstimateLevel ?? 'category'
  if (LEGACY_FIELDS.some((field) => Object.hasOwn(data, field)) && !residual) {
    blockers.push(`${id}: legacy Planning fields without isRemainingEstimate=true`)
  }
  if (residual && !['category', 'subcategory'].includes(level)) blockers.push(`${id}: unsupported remainingEstimateLevel ${JSON.stringify(level)}`)
  if (data.entryMode != null && !['simple', 'detailed'].includes(data.entryMode)) {
    blockers.push(`${id}: unsupported entryMode ${JSON.stringify(data.entryMode)}`)
  }
  if (data.entryMode == null) {
    // A missing mode is detailed, except where the identifier alone cannot say whether it was a total.
    if (legacyId && !residual) blockers.push(`${id}: legacy ${data.subcategoryId} without entryMode is ambiguous`)
    else changes.entryMode = 'detailed'
  }
  if (!expenseCategoryIds.includes(data.categoryId)) blockers.push(`${id}: unknown categoryId ${data.categoryId}`)
  const effectiveMode = changes.entryMode ?? data.entryMode
  const categoryLevelResidual = (residual && level === 'category') || (legacyId && effectiveMode === 'detailed' && !data.isUnclassified)
  if (residual && effectiveMode !== 'detailed') blockers.push(`${id}: a residual must be detailed`)
  const subcategoryId = normalizedSubcategoryId(data.categoryId, data.subcategoryId)
  if (subcategoryId !== data.subcategoryId) changes.subcategoryId = subcategoryId
  if (categoryLevelResidual) {
    if (subcategoryId !== unclassifiedSubcategoryId(data.categoryId)) blockers.push(`${id}: a category residual must be in ${unclassifiedSubcategoryId(data.categoryId)}`)
    if (data.isUnclassified !== true) changes.isUnclassified = true
    if (data.unclassifiedLevel !== 'category') changes.unclassifiedLevel = 'category'
  } else if (residual) {
    if (data.isUnclassified !== true) changes.isUnclassified = true
    if (data.unclassifiedLevel !== 'subcategory') changes.unclassifiedLevel = 'subcategory'
  }
  for (const field of LEGACY_FIELDS) if (Object.hasOwn(data, field)) remove.push(field)
  if (!getExpenseSubcategory(subcategoryId)) blockers.push(`${id}: subcategory ${data.subcategoryId} is not in the catalog`)
  return { id, categoryId: data.categoryId, from: data.subcategoryId, entryMode: data.entryMode ?? null, changes, remove, blockers }
}

/** Document data after a planned item change. */
function patched(data, { changes, remove }) {
  const next = { ...data, ...changes }
  for (const field of remove) delete next[field]
  return next
}

/** Legacy subcategory keys found in the expense snapshot of every month of a financial year. */
export function planYear({ id: year, data }, currentPeriod) {
  const renames = []
  const blockers = []
  for (const month of MONTH_KEYS) {
    for (const [categoryId, category] of Object.entries(data?.months?.[month]?.expenses?.categories || {})) {
      const subcategories = category.subcategories || {}
      for (const subcategoryId of Object.keys(subcategories)) {
        const target = legacyTarget(categoryId, subcategoryId)
        if (!target) continue
        const period = `${year}-${month}`
        if (target in subcategories) blockers.push(`financialYears/${year}/${month}: ${categoryId}/${target} already exists`)
        renames.push({ year, month, period, categoryId, from: subcategoryId, to: target, closed: period < currentPeriod })
      }
    }
  }
  return { year, renames, blockers }
}

/** Plan for one workspace from already loaded state. No I/O. */
export function planWorkspace(state) {
  const items = state.modelExpenses.map(planItem)
  const years = state.financialYears.map((entry) => planYear(entry, state.currentPeriod))
  const enabled = state.trackingConfig?.enabledSubcategories
  const renamedPreferences = [...new Set(
    (enabled || []).map((id) => {
      const category = expenseCategoryIds.find((categoryId) => id === `${categoryId}_other`)
      return category ? unclassifiedSubcategoryId(category) : id
    }),
  )]
  const preferencesChanged = Array.isArray(enabled) && JSON.stringify(renamedPreferences) !== JSON.stringify(enabled)
  const trackingText = JSON.stringify(state.trackingDocuments)
  const blockers = [
    ...items.flatMap((item) => item.blockers),
    ...years.flatMap((year) => year.blockers),
    ...expenseCategoryIds
      .filter((categoryId) => categoryId !== 'other' && trackingText.includes(`"${categoryId}_other"`))
      .map((categoryId) => `expenseTracking documents reference ${categoryId}_other`),
  ]
  return {
    workspaceId: state.workspaceId,
    items: { total: items.length, changes: items.filter(isItemChanged), unchanged: items.filter((item) => !isItemChanged(item)).length },
    renames: years.flatMap((year) => year.renames),
    preferences: { before: enabled || [], after: preferencesChanged ? renamedPreferences : enabled || [], changed: preferencesChanged },
    closedPeriodRenames: years.flatMap((year) => year.renames).filter(({ closed }) => closed).map(({ period, from }) => `${period}:${from}`),
    blockers,
  }
}

const isItemChanged = ({ changes, remove }) => Object.keys(changes).length > 0 || remove.length > 0

export function isPlanEmpty(plan) {
  return !plan.items.changes.length && !plan.renames.length && !plan.preferences.changed && !plan.blockers.length
}

/** Applies the planned key renames to a year document, moving each subtree verbatim. */
export function normalizeYear(data, renames) {
  const next = structuredClone(data)
  for (const { month, categoryId, from, to } of renames) {
    const subcategories = next.months[month].expenses.categories[categoryId].subcategories
    subcategories[to] = subcategories[from]
    delete subcategories[from]
  }
  return next
}

/** Every number found under the expense snapshot, keyed by a path with legacy ids normalized. */
export function expenseSnapshotValues(yearData) {
  const values = {}
  const walk = (node, path) => {
    if (typeof node === 'number') values[path] = node
    else if (node && typeof node === 'object') {
      for (const [key, child] of Object.entries(node)) walk(child, `${path}/${key}`)
    }
  }
  for (const month of MONTH_KEYS) {
    for (const [categoryId, category] of Object.entries(yearData?.months?.[month]?.expenses?.categories || {})) {
      for (const [subcategoryId, subcategory] of Object.entries(category.subcategories || {})) {
        walk(subcategory, `${month}/${categoryId}/${normalizedSubcategoryId(categoryId, subcategoryId)}`)
      }
    }
  }
  return values
}

/** Paths whose number differs or exists on one side only; key order is irrelevant. */
function differingValues(left, right) {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].filter((path) => left[path] !== right[path])
}

function legacyIdsRemaining(state) {
  const found = new Set()
  const scan = (node) => {
    if (typeof node === 'string' && isLegacyUnclassifiedSubcategoryId(node)) found.add(node)
    else if (node && typeof node === 'object') {
      for (const [key, child] of Object.entries(node)) {
        if (isLegacyUnclassifiedSubcategoryId(key)) found.add(key)
        scan(child)
      }
    }
  }
  scan(state.modelExpenses.map(({ data }) => data.subcategoryId))
  scan(state.financialYears.map(({ data }) => data.months || {}))
  scan(state.trackingConfig?.enabledSubcategories || [])
  return [...found]
}

// ───────────────────────────── Firestore I/O ─────────────────────────────

async function loadState(firestore, workspaceId, currentPeriod) {
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const read = async (collection) => (await collection.get()).docs.map((document) => ({
    id: document.id, data: document.data(), ref: document.ref, updateTime: document.updateTime,
  }))
  const [workspace, modelExpenses, financialYears, modelConfig, trackingDocuments] = await Promise.all([
    workspaceRef.get(),
    read(workspaceRef.collection('modelExpenses')),
    read(workspaceRef.collection('financialYears')),
    read(workspaceRef.collection('modelConfig')),
    read(workspaceRef.collection('expenseTracking')),
  ])
  if (!workspace.exists) throw new Error(`Workspace ${workspaceId} does not exist`)
  const config = (id) => modelConfig.find((document) => document.id === id) || null
  return {
    workspaceId, currentPeriod, modelExpenses, financialYears,
    trackingDocuments: trackingDocuments.map(({ id, data }) => ({ id, data })),
    expensesConfig: config('expenses')?.data || null,
    trackingConfigDocument: config('expenseTracking'),
    trackingConfig: config('expenseTracking')?.data || null,
  }
}

function encode(value) {
  if (value instanceof Timestamp) return { $timestamp: { seconds: value.seconds, nanoseconds: value.nanoseconds } }
  if (Array.isArray(value)) return value.map(encode)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]))
  return value
}

function decode(value) {
  if (Array.isArray(value)) return value.map(decode)
  if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    if (keys.length === 1 && keys[0] === '$timestamp') return new Timestamp(value.$timestamp.seconds, value.$timestamp.nanoseconds)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]))
  }
  return value
}

async function writeBackup(directory, projectId, workspaceId, state, plan) {
  const root = `workspaces/${workspaceId}`
  const documents = {}
  for (const { id } of plan.items.changes) documents[`${root}/modelExpenses/${id}`] = encode(state.modelExpenses.find((item) => item.id === id).data)
  for (const year of new Set(plan.renames.map((rename) => rename.year))) {
    documents[`${root}/financialYears/${year}`] = encode(state.financialYears.find(({ id }) => id === year).data)
  }
  if (plan.preferences.changed) documents[`${root}/modelConfig/expenseTracking`] = encode(state.trackingConfig)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, `${workspaceId}.json`)
  await writeFile(file, JSON.stringify({ projectId, workspaceId, createdAt: new Date().toISOString(), documents }, null, 2), { mode: 0o600 })
  const written = JSON.parse(await readFile(file, 'utf8'))
  if (Object.keys(written.documents).length !== Object.keys(documents).length) throw new Error(`Backup verification failed for ${file}`)
  return file
}

async function restoreBackup(firestore, file, projectId) {
  const backup = JSON.parse(await readFile(resolve(file), 'utf8'))
  if (backup.projectId !== projectId) throw new Error(`Backup belongs to ${backup.projectId}, not ${projectId}`)
  const writer = firestore.bulkWriter()
  for (const [path, value] of Object.entries(backup.documents)) writer.set(firestore.doc(path), decode(value))
  await writer.close()
  return Object.keys(backup.documents).length
}

/** Invariants that must hold after (and, for the dry-run, would hold with) the normalization. */
export function verify(before, after) {
  const failures = []
  if (before.modelExpenses.length !== after.modelExpenses.length) failures.push('item count changed')
  // Only identifiers and classification flags may differ; every financial field must match.
  const strip = ({ id, data }) => [id, Object.fromEntries(Object.entries(data).filter(([key]) => !NORMALIZED_FIELDS.includes(key)))]
  const beforeItems = JSON.stringify(before.modelExpenses.map(strip).sort())
  if (beforeItems !== JSON.stringify(after.modelExpenses.map(strip).sort())) failures.push('a field other than the normalized identifiers and flags changed')
  for (const { data, id } of after.modelExpenses) {
    if (data.archived !== true && !isExpenseTrackingEligible({ id, ...data }, after.expensesConfig) && after.expensesConfig?.categories?.[data.categoryId]?.enabled) {
      failures.push(`${id} is not eligible for tracking`)
    }
    if (!getExpenseSubcategory(data.subcategoryId)) failures.push(`${id} has an unknown subcategory`)
  }
  for (const { id, data } of before.financialYears) {
    const next = after.financialYears.find((year) => year.id === id)
    const differing = differingValues(expenseSnapshotValues(data), expenseSnapshotValues(next?.data))
    if (differing.length) failures.push(`financial year ${id}: expense values changed at ${differing.slice(0, 5)}`)
  }
  if (JSON.stringify(before.expensesConfig) !== JSON.stringify(after.expensesConfig)) failures.push('modelConfig/expenses changed')
  failures.push(...contractViolations(after.modelExpenses))
  const legacy = legacyIdsRemaining(after)
  if (legacy.length) failures.push(`legacy identifiers remain: ${legacy}`)
  return failures
}

/** The state the normalization produces, computed in memory (used by the dry-run and by apply). */
export function projectedState(before, plan) {
  const changed = new Map(plan.items.changes.map((item) => [item.id, item]))
  return {
    ...before,
    modelExpenses: before.modelExpenses.map(({ id, data, ...rest }) => ({ id, ...rest, data: changed.has(id) ? patched(data, changed.get(id)) : data })),
    financialYears: before.financialYears.map(({ id, data, ...rest }) => ({
      id, ...rest, data: normalizeYear(data, plan.renames.filter((rename) => rename.year === id)),
    })),
    trackingConfig: plan.preferences.changed ? { ...before.trackingConfig, enabledSubcategories: plan.preferences.after } : before.trackingConfig,
  }
}

async function applyWorkspace(firestore, workspaceId, options, currentPeriod, backupDir) {
  const before = await loadState(firestore, workspaceId, currentPeriod)
  const plan = planWorkspace(before)
  if (plan.blockers.length) throw new Error(`Refusing to apply: ${plan.blockers.join('; ')}`)
  if (plan.closedPeriodRenames.length && !options.allowClosedPeriods) {
    throw new Error(`Closed periods hold legacy identifiers (${plan.closedPeriodRenames.join(', ')}). Review the dry-run and pass --allow-closed-periods to authorize this identifier-only rename.`)
  }
  if (isPlanEmpty(plan)) return { plan, status: 'clean', backupFile: null }
  const projected = projectedState(before, plan)
  const planned = verify(before, projected)
  if (planned.length) throw new Error(`Refusing to apply, projected state is invalid: ${planned.join('; ')}`)

  const backupFile = await writeBackup(backupDir, options.projectId, workspaceId, before, plan)
  const yearsToWrite = [...new Set(plan.renames.map(({ year }) => year))]
  const targets = [
    ...plan.items.changes.map(({ id }) => before.modelExpenses.find((item) => item.id === id)),
    ...yearsToWrite.map((year) => before.financialYears.find(({ id }) => id === year)),
    ...(plan.preferences.changed ? [before.trackingConfigDocument] : []),
  ]
  await firestore.runTransaction(async (transaction) => {
    const snapshots = await transaction.getAll(...targets.map(({ ref }) => ref))
    snapshots.forEach((snapshot, index) => {
      if (!snapshot.exists || !targets[index].updateTime.isEqual(snapshot.updateTime)) {
        throw new Error(`Concurrent change detected at ${snapshot.ref.path}; re-run the dry-run`)
      }
    })
    // Audit fields are left as they are: this is a data-contract fix, not a user edit.
    for (const { id, changes, remove } of plan.items.changes) {
      const deletions = Object.fromEntries(remove.map((field) => [field, FieldValue.delete()]))
      transaction.update(before.modelExpenses.find((item) => item.id === id).ref, { ...changes, ...deletions })
    }
    for (const year of yearsToWrite) {
      const source = before.financialYears.find(({ id }) => id === year)
      for (const { month, categoryId, from, to } of plan.renames.filter((rename) => rename.year === year)) {
        const base = ['months', month, 'expenses', 'categories', categoryId, 'subcategories']
        const value = source.data.months[month].expenses.categories[categoryId].subcategories[from]
        transaction.update(source.ref, new FieldPath(...base, to), value, new FieldPath(...base, from), FieldValue.delete())
      }
    }
    if (plan.preferences.changed) {
      transaction.update(before.trackingConfigDocument.ref, { enabledSubcategories: plan.preferences.after })
    }
  })

  const after = await loadState(firestore, workspaceId, currentPeriod)
  const failures = verify(before, after)
  if (JSON.stringify(after.trackingConfig?.enabledSubcategories) !== JSON.stringify(projected.trackingConfig?.enabledSubcategories)) failures.push('tracking preferences differ from the plan')
  if (!isPlanEmpty(planWorkspace(after))) failures.push('the normalization is not idempotent')
  if (failures.length) throw new Error(`Post-apply verification failed: ${failures.join('; ')}. Restore with --restore ${backupFile}`)
  return { plan, status: 'normalized', backupFile, verified: true }
}

// ───────────────────────────── CLI ─────────────────────────────

function parseArguments(argumentsList) {
  const parsed = { projectId: '', workspaceId: '', apply: false, allowClosedPeriods: false, backupDir: '', restore: '', report: '' }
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
  npm --prefix functions run normalize:expense-model -- --project PROJECT_ID --workspace ID [options]

Options:
  --project PROJECT_ID      Firebase project ID (required, always printed)
  --workspace ID            Workspace to process (required with --apply; default dry-run: all)
  --apply                   Write the normalization (default is a read-only dry-run)
  --allow-closed-periods    Authorize renaming identifiers inside months before the current one
  --backup-dir PATH         Backup folder (default: ~/worthward-backups/expense-model-normalization/...)
  --restore FILE            Restore one workspace backup (requires --apply)
  --report PATH             Also write the JSON report to PATH

Apply against a real project also requires ${CONFIRMATION_ENV}=PROJECT_ID.
`)
  process.exit(0)
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim()
  const mode = options.restore ? 'restore' : options.apply ? 'apply' : 'dry-run'
  console.log(`Firebase project: ${options.projectId}${emulatorHost ? ` (emulator ${emulatorHost})` : ''}`)
  console.log(`Mode: ${mode}`)
  if ((options.apply || options.restore) && !options.workspaceId && !options.restore) throw new Error('--apply requires --workspace')
  if (options.apply && !emulatorHost && process.env[CONFIRMATION_ENV] !== options.projectId) {
    throw new Error(`Set ${CONFIRMATION_ENV}=${options.projectId} to authorize writes to this project.`)
  }
  const firestore = getFirestore(initializeApp({
    projectId: options.projectId,
    ...(emulatorHost ? {} : { credential: applicationDefault() }),
  }))
  if (options.restore) {
    if (!options.apply) throw new Error('--restore requires --apply')
    console.log(`Restored ${await restoreBackup(firestore, options.restore, options.projectId)} documents.`)
    return
  }
  const currentPeriod = `${currentYear()}-${currentMonth()}`
  const workspaceIds = options.workspaceId ? [options.workspaceId] : (await firestore.collection('workspaces').listDocuments()).map(({ id }) => id).sort()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir = options.backupDir || join(homedir(), 'worthward-backups', 'expense-model-normalization', `${options.projectId}-${stamp}`)
  const results = []
  for (const workspaceId of workspaceIds) {
    try {
      if (options.apply) {
        const result = await applyWorkspace(firestore, workspaceId, options, currentPeriod, backupDir)
        results.push({ workspaceId, status: result.status, backupFile: result.backupFile, plan: result.plan })
      } else {
        const before = await loadState(firestore, workspaceId, currentPeriod)
        const plan = planWorkspace(before)
        const projected = plan.blockers.length ? [] : verify(before, projectedState(before, plan))
        results.push({ workspaceId, status: plan.blockers.length ? 'blocked' : isPlanEmpty(plan) ? 'clean' : 'pending', plan, projectedInvariantFailures: projected })
      }
    } catch (error) {
      results.push({ workspaceId, status: 'error', error: error.message })
    }
  }
  const report = { projectId: options.projectId, emulatorHost: emulatorHost || null, mode, currentPeriod, backupDir: options.apply ? backupDir : null, results }
  const output = JSON.stringify(report, null, 2)
  console.log(output)
  if (options.report) await writeFile(resolve(options.report), output, { mode: 0o600 })
  if (results.some(({ status }) => ['error', 'blocked'].includes(status))) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
