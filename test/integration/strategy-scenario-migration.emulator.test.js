import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import {
  getFirestore,
  Timestamp,
} from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import {
  applyScenarioMigration,
  planWorkspaces,
  restoreScenarioMigration,
} from '../../functions/scripts/lib/strategy-scenario-migration.mjs'

// Real Admin SDK transactions against the Firestore emulator (see docs/TESTING.md). Skipped
// unless FIRESTORE_EMULATOR_HOST is set.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-strategy-scenarios'
const path = `workspaces/${workspaceId}/modelConfig/whatIfStrategies`
const updatedAt = Timestamp.fromDate(new Date('2026-11-10T08:00:00Z'))
const original = {
  schemaVersion: 2,
  activeScenarioId: 'balanced',
  updatedAt,
  updatedBy: 'user-a',
  scenarios: [
    {
      id: 'balanced',
      name: 'Balanced',
      horizonYears: 20,
      selectedLiabilityId: 'mortgage',
      investmentReturns: { stockMarket: 7 },
    },
    { id: 'growth', name: 'Growth', horizonYears: 25, investmentReturns: { stockMarket: 9 } },
  ],
}
const now = new Date('2026-12-10T12:00:00Z')
const ownership = { mode: 'single', shares: [{ memberId: 'user-a', percentage: 100 }] }
/** A fund of 100,000 paying 2,250 net a year: 3% gross with the 25% estimate. */
const model = {
  'modelAssets/fund': {
    categoryId: 'investment',
    subcategoryId: 'brokerage',
    itemName: 'Fund',
    currentValue: 100_000,
    ownership,
  },
  'modelIncome/dividend': {
    categoryId: 'investments',
    subcategoryId: 'dividends',
    itemName: 'Dividend',
    portfolioAssetId: 'fund',
    disposablePercentage: 100,
    calculation: { mode: 'recurring', amount: 2_250, frequency: 'yearly' },
    ownership,
  },
  'modelConfig/assets': { categories: { investment: { enabled: true } } },
  'modelConfig/income': { categories: { investments: { enabled: true } } },
}
const plan = (firestore) => planWorkspaces(firestore, [workspaceId], { now })

describe.runIf(hasEmulator)('strategy scenario migration', () => {
  let firestore
  let backupFile

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-migration-test' }, 'scenarios'))
  })

  beforeEach(async () => {
    await firestore.doc(path).set(original)
    await firestore.doc(`workspaces/${workspaceId}`).set({ memberIds: ['user-a'] })
    for (const [name, data] of Object.entries(model)) {
      await firestore.doc(`workspaces/${workspaceId}/${name}`).set(data)
    }
    backupFile = join(mkdtempSync(join(tmpdir(), 'strategy-scenarios-')), 'backup.json')
  })

  it('reports the changes without writing them', async () => {
    const plans = await plan(firestore)
    expect(plans).toHaveLength(1)
    expect(plans[0].scenarios.map(({ id }) => id)).toEqual(['balanced', 'growth'])
    expect((await firestore.doc(path).get()).data()).toEqual(original)
  })

  it('migrates the scenarios, keeps everything else and is idempotent', async () => {
    const report = await applyScenarioMigration(firestore, await plan(firestore), {
      backupFile,
    })
    expect(report).toMatchObject({ status: 'applied', written: 1 })

    const data = (await firestore.doc(path).get()).data()
    expect(data.scenarios).toEqual([
      // The estimate was never a decision of the user: it follows the model.
      { id: 'balanced', name: 'Balanced', horizonYears: 20 },
      {
        id: 'growth',
        name: 'Growth',
        horizonYears: 25,
        assumptions: { stockMarket: { appreciationPercent: 6 } },
      },
    ])
    expect(data.schemaVersion).toBe(3)
    expect(data.updatedAt).toEqual(updatedAt)
    expect(data.updatedBy).toBe('user-a')
    expect(data.activeScenarioId).toBe('balanced')
    expect(await plan(firestore)).toEqual([])
  })

  it('does not write a document edited after it was read', async () => {
    const plans = await plan(firestore)
    await firestore.doc(path).update({ activeScenarioId: 'growth' })
    const report = await applyScenarioMigration(firestore, plans, { backupFile })
    expect(report.status).toBe('partial')
    expect((await firestore.doc(path).get()).data().scenarios).toEqual(original.scenarios)
  })

  it('restores the backup, but not a document edited after the migration', async () => {
    await applyScenarioMigration(firestore, await plan(firestore), {
      backupFile,
    })
    expect(await restoreScenarioMigration(firestore, { backupFile })).toMatchObject({
      documents: [{ status: 'restorable' }],
    })
    await restoreScenarioMigration(firestore, { backupFile, apply: true })
    expect((await firestore.doc(path).get()).data()).toEqual(original)

    await applyScenarioMigration(firestore, await plan(firestore), {
      backupFile: join(mkdtempSync(join(tmpdir(), 'strategy-scenarios-')), 'second.json'),
    })
    await firestore.doc(path).update({ activeScenarioId: 'growth' })
    const result = await restoreScenarioMigration(firestore, { backupFile, apply: true })
    expect(result.documents[0].status).toBe('conflict')
  })
})
