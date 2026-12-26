// Migration of the saved Your Strategy scenarios (`workspaces/{id}/modelConfig/whatIfStrategies`) from
// version 2 to version 3 of their contract. The conversion of one scenario is in
// `strategy-scenario-upgrade.mjs`; planning is pure, the Firestore I/O is below it and the CLI lives in
// `migrate-strategy-scenarios.mjs`.
//
// Only `schemaVersion` and the replaced fields of each scenario change. No other field, scenario, ID,
// order, `updatedAt` or `updatedBy` is touched, and a version 3 document is left as it is.
import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs'
import { withEffectiveAsset, effectivePositionContext } from '../../../src/domain/financial/effective-positions.js'
import { normalizeStrategyScenario, STRATEGY_SCHEMA_VERSION } from '../../shared/plan/what-if.js'
import { buildAnnualPlan } from '../../shared/positions/annual-plan.js'
import { decodeValue, encodeValue, sha256 } from './history-transition.mjs'
import { upgradeSavedScenario } from './strategy-scenario-upgrade.mjs'

const BACKUP_FORMAT = 'worthward-strategy-scenarios-backup@1'
const PREVIOUS_SCHEMA_VERSION = 2
const CONFIG_PATH = (workspaceId) => `workspaces/${workspaceId}/modelConfig/whatIfStrategies`

/** What a person has to look at before applying the migration, by class. */
function reviewOf(classes) {
  return classes.flatMap((report) => [
    ...(report.negativeAppreciation ? [`${report.type}: negative-appreciation`] : []),
    ...(report.flooredEstimate ? [`${report.type}: income-above-estimate`] : []),
    ...(report.removedTaxPercent != null ? [`${report.type}: unused-tax-removed`] : []),
  ])
}

/**
 * Plans the migration of one `whatIfStrategies` document. `upgrade(scenario)` converts one scenario
 * with the Financial Model of its workspace. Returns `after: null` when nothing is to be written, and
 * `scenarios` for the dry-run report. A blocked document is never written.
 */
export function planScenarioMigration(data, upgrade) {
  const blocked = (...blockers) => ({ after: null, scenarios: [], blockers })
  if (data?.schemaVersion === STRATEGY_SCHEMA_VERSION) return blocked()
  if (data?.schemaVersion !== PREVIOUS_SCHEMA_VERSION) return blocked('unsupported-version')
  if (!Array.isArray(data.scenarios) || !data.scenarios.length) return blocked('no-scenarios')

  const blockers = []
  const upgraded = data.scenarios.map((scenario, index) => {
    try {
      const result = upgrade(scenario)
      // The app must accept the result: it rejects an assumption out of its range.
      if (!normalizeStrategyScenario(result.scenario)) throw new Error('A scenario needs an id')
      return result
    } catch (error) {
      blockers.push(`${scenario?.id ?? `#${index}`}: ${error.message}`)
      return { scenario, classes: [] }
    }
  })
  return {
    after: blockers.length ?
      null :
      {
        ...data,
        schemaVersion: STRATEGY_SCHEMA_VERSION,
        scenarios: upgraded.map(({ scenario }) => scenario),
      },
    scenarios: upgraded.map(({ scenario, classes }) => ({
      id: scenario?.id ?? null,
      assumptions: scenario?.assumptions ?? {},
      ...(scenario?.realEstateValuation && { realEstateValuation: scenario.realEstateValuation }),
      // The classes whose total was split: they earn an income or have a total of the user.
      classes: classes
        .filter(({ grossYieldPercent, appreciationPercent }) => grossYieldPercent || appreciationPercent != null)
        .map(({ type, totalReturnPercent, grossYieldPercent, appreciationPercent }) => ({
          type,
          totalReturnPercent,
          grossYieldPercent,
          appreciationPercent,
        })),
      review: reviewOf(classes),
    })),
    blockers,
  }
}

/** The Financial Model of a workspace as the app reads it today, for `upgradeSavedScenario`. */
export async function readFinancialModel(firestore, workspaceId, now = new Date()) {
  const workspaceRef = firestore.doc(`workspaces/${workspaceId}`)
  const items = async (name) =>
    (await workspaceRef.collection(name).get()).docs.map((entry) => ({ ...entry.data(), id: entry.id }))
  const config = async (name) => (await workspaceRef.collection('modelConfig').doc(name).get()).data() || {}
  const sections = ['assets', 'liabilities', 'income', 'expenses']
  const [workspace, collections, configs] = await Promise.all([
    workspaceRef.get(),
    Promise.all(['modelAssets', 'modelLiabilities', 'modelIncome', 'modelExpenses'].map(items)),
    Promise.all(sections.map(config)),
  ])
  const models = Object.fromEntries(sections.map((section, index) => [section, collections[index]]))
  const context = effectivePositionContext({ workspace: workspace.data(), workspaceId, now: now.getTime() })
  const { asOfDate } = context
  const category = (id) => models.assets.filter(({ categoryId }) => categoryId === id)
  return {
    financialYear: buildAnnualPlan({
      ...models,
      year: Number(asOfDate.slice(0, 4)),
      asOfDate,
      config: Object.fromEntries(sections.map((section, index) => [section, configs[index]])),
      workspaceEntitlement: workspace.data()?.entitlement,
    }),
    month: asOfDate.slice(5, 7),
    asOfDate,
    cashAssets: category('cash'),
    investmentAssets: category('investment'),
    realEstateAssets: category('real_estate').map((asset) => withEffectiveAsset(asset, context)),
    liabilityModels: models.liabilities,
  }
}

/** One planned document change per workspace that needs it. Reads only. */
export async function planWorkspaces(firestore, workspaceIds, { now = new Date() } = {}) {
  const plans = []
  for (const workspaceId of workspaceIds) {
    const path = CONFIG_PATH(workspaceId)
    const snapshot = await firestore.doc(path).get()
    if (!snapshot.exists) continue
    const before = snapshot.data()
    if (before.schemaVersion === STRATEGY_SCHEMA_VERSION) continue
    const model = await readFinancialModel(firestore, workspaceId, now)
    const plan = planScenarioMigration(before, (scenario) => upgradeSavedScenario({ ...model, scenario }))
    plans.push({ workspaceId, path, before, ...plan })
  }
  return plans
}

export function readBackup(file) {
  const backup = JSON.parse(readFileSync(file, 'utf8'))
  if (backup?.format !== BACKUP_FORMAT) throw new Error('Unsupported backup format')
  const { sha256: checksum, ...content } = backup
  if (checksum !== sha256(content)) throw new Error('The backup does not match its checksum')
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
 * Applies the plans after saving and verifying a backup of every document. Each document is written
 * in a transaction and only if it is unchanged since it was read.
 */
export async function applyScenarioMigration(firestore, plans, { backupFile, now = new Date() }) {
  const pending = plans.filter(({ after }) => after)
  if (plans.some(({ blockers }) => blockers.length)) {
    return { status: 'blocked', blockers: plans.flatMap(({ workspaceId, blockers }) => blockers.map((blocker) => ({ workspaceId, blocker }))) }
  }
  if (!pending.length) return { status: 'noop', written: 0 }

  const backup = {
    format: BACKUP_FORMAT,
    createdAt: now.toISOString(),
    documents: pending.map(({ path, before, after }) => ({
      path,
      before: encodeValue(before),
      afterSha256: sha256(encodeValue(after)),
    })),
  }
  backup.sha256 = sha256(backup)
  writeBackupFile(backupFile, backup)

  const results = []
  for (const [index, plan] of pending.entries()) {
    const reference = firestore.doc(plan.path)
    results.push(
      await firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(reference)
        if (!snapshot.exists || sha256(encodeValue(snapshot.data())) !== sha256(backup.documents[index].before)) {
          return { path: plan.path, status: 'conflict' }
        }
        const { schemaVersion, scenarios } = plan.after
        transaction.update(reference, { schemaVersion, scenarios })
        return { path: plan.path, status: 'written' }
      }),
    )
  }
  const conflicts = results.filter(({ status }) => status === 'conflict')
  return {
    status: conflicts.length ? 'partial' : 'applied',
    written: results.length - conflicts.length,
    documents: results,
    backupFile,
  }
}

/** Restores the documents of a backup that were not edited after the migration. */
export async function restoreScenarioMigration(firestore, { backupFile, apply = false }) {
  const backup = readBackup(backupFile)
  const results = []
  for (const document of backup.documents) {
    const reference = firestore.doc(document.path)
    results.push(
      await firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(reference)
        if (!snapshot.exists) return { path: document.path, status: 'document-missing' }
        const current = sha256(encodeValue(snapshot.data()))
        if (current === sha256(document.before)) return { path: document.path, status: 'already-restored' }
        if (current !== document.afterSha256) return { path: document.path, status: 'conflict' }
        if (apply) transaction.set(reference, decodeValue(document.before, firestore))
        return { path: document.path, status: apply ? 'restored' : 'restorable' }
      }),
    )
  }
  return { mode: apply ? 'apply' : 'dry-run', documents: results }
}
