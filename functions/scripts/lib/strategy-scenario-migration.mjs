// Migration of the saved Your Strategy scenarios (`workspaces/{id}/modelConfig/whatIfStrategies`) to
// the current contract: each scenario gains `freedDebtPayments` and loses `selectedLiabilityId` and
// the manual `investmentYields` (the yield now comes only from the financial model). Planning is pure; the Firestore I/O is at the bottom and the CLI lives in
// `migrate-strategy-scenarios.mjs`.
//
// Only those fields of each scenario change. No other field, scenario, ID, `updatedAt` or
// `updatedBy` is touched, and a scenario that already has the new contract is left as it is.
import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs'
import {
  DEFAULT_FREED_DEBT_PAYMENTS,
  FREED_DEBT_PAYMENT_MODES,
} from '../../shared/plan/what-if.js'
import { decodeValue, encodeValue, sha256 } from './history-transition.mjs'

const BACKUP_FORMAT = 'worthward-strategy-scenarios-backup@1'
const CONFIG_PATH = (workspaceId) => `workspaces/${workspaceId}/modelConfig/whatIfStrategies`

/** The scenario under the new contract, or the same object when it already complies. */
export function migrateScenario(scenario) {
  if (!scenario || typeof scenario !== 'object') return scenario
  const hasMode = FREED_DEBT_PAYMENT_MODES.includes(scenario.freedDebtPayments)
  const hasLegacySelection = Object.hasOwn(scenario, 'selectedLiabilityId')
  const hasManualYields = Object.hasOwn(scenario, 'investmentYields')
  if (hasMode && !hasLegacySelection && !hasManualYields) return scenario
  const { selectedLiabilityId: _removed, investmentYields: _yields, ...rest } = scenario
  return { ...rest, freedDebtPayments: hasMode ? scenario.freedDebtPayments : DEFAULT_FREED_DEBT_PAYMENTS }
}

/**
 * Plans the migration of one `whatIfStrategies` document. Returns `after: null` when nothing
 * changes. `scenarios` lists what changes in each scenario, for the dry-run report.
 */
export function planScenarioMigration(data) {
  if (!data || !Array.isArray(data.scenarios)) return { after: null, scenarios: [], blockers: ['no-scenarios'] }
  const scenarios = []
  const migrated = data.scenarios.map((scenario) => {
    const next = migrateScenario(scenario)
    if (next !== scenario) {
      scenarios.push({
        id: scenario?.id ?? null,
        addsFreedDebtPayments: !FREED_DEBT_PAYMENT_MODES.includes(scenario.freedDebtPayments),
        removesSelectedLiabilityId: Object.hasOwn(scenario, 'selectedLiabilityId'),
        removesInvestmentYields: Object.hasOwn(scenario, 'investmentYields'),
      })
    }
    return next
  })
  return {
    after: scenarios.length ? { ...data, scenarios: migrated } : null,
    scenarios,
    blockers: [],
  }
}

/** One planned document change per workspace that needs it. Reads only. */
export async function planWorkspaces(firestore, workspaceIds) {
  const plans = []
  for (const workspaceId of workspaceIds) {
    const path = CONFIG_PATH(workspaceId)
    const snapshot = await firestore.doc(path).get()
    if (!snapshot.exists) continue
    const before = snapshot.data()
    const plan = planScenarioMigration(before)
    if (plan.after || plan.blockers.length) plans.push({ workspaceId, path, before, ...plan })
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
        transaction.update(reference, { scenarios: plan.after.scenarios })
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
