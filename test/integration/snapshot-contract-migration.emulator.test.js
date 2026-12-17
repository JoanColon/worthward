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
  applyMigration,
  planMigration,
  prepareMapping,
  readWorkspace,
  renderReview,
  restoreMigration,
} from '../../functions/scripts/lib/snapshot-contract-migration.mjs'

// Real Admin SDK transactions against the Firestore emulator (see docs/TESTING.md). Skipped
// unless FIRESTORE_EMULATOR_HOST is set.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-snapshot-contract'
const root = `workspaces/${workspaceId}`
const now = new Date('2026-12-17T10:00:00Z')
const today = '2026-12-17'
const updatedAt = Timestamp.fromDate(new Date('2026-11-10T08:00:00Z'))
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'a', percentage: 60 },
    { memberId: 'b', percentage: 40 },
  ],
}

const section = (categoryId, subcategoryId, items) => ({
  categories: { [categoryId]: { subcategories: { [subcategoryId]: { items } } } },
})
const position = (value, memberValues) => ({
  itemName: 'Item',
  value,
  balance: value,
  memberValues,
})
function month(status) {
  return {
    positionStatus: status,
    assets: section('real_estate', 'primary_home', {
      home: position(400000, { a: 240000, b: 160000 }),
    }),
    liabilities: section('mortgage', 'primary', { loan: position(200000, { a: 200000 }) }),
    income: section('rental', 'long_term', {
      rent: { itemName: 'Rent', effective: 900, memberValues: { a: 900 } },
    }),
    expenses: section('housing', 'mortgage_rent', {
      payment: { itemName: 'Payment', effective: 800, estimatedMemberValues: { a: 800 } },
    }),
  }
}

describe.runIf(hasEmulator)('snapshot contract migration', () => {
  let firestore

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-migration-test' }, 'migration'))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(firestore.doc(root))
    const batch = firestore.batch()
    batch.set(firestore.doc(`${root}/financialYears/2026`), {
      schemaVersion: 2,
      months: { 10: month('closed'), 11: month('closed'), 12: month('current') },
    })
    const set = (path, data) => batch.set(firestore.doc(`${root}/${path}`), { ...data, updatedAt })
    set('modelAssets/home', {
      categoryId: 'real_estate',
      subcategoryId: 'primary_home',
      mortgageLiabilityId: 'loan',
      ownership: shared,
    })
    set('modelLiabilities/loan', {
      categoryId: 'mortgage',
      subcategoryId: 'primary',
      detail: { mortgage: { originalPrincipal: 300000 } },
    })
    set('modelIncome/rent', { categoryId: 'rental', subcategoryId: 'long_term' })
    set('modelExpenses/payment', {
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      liabilityId: 'loan',
    })
    for (const name of ['assets', 'liabilities', 'income', 'expenses']) {
      batch.set(firestore.doc(`${root}/modelConfig/${name}`), {
        setupCompleted: true,
        categories: { any: { enabled: true } },
      })
    }
    await batch.commit()
  })

  const read = async (path) => (await firestore.doc(`${root}/${path}`).get()).data()
  const prepare = async () => {
    const state = await readWorkspace(firestore, workspaceId)
    return { state, mapping: prepareMapping({ ...state, projectId: 'test' }, { today }) }
  }
  const backupFile = () => join(mkdtempSync(join(tmpdir(), 'worthward-migration-')), 'backup.json')

  it('prepares a reviewable mapping without writing anything', async () => {
    const before = await read('financialYears/2026')
    const { state, mapping } = await prepare()
    const find = (itemId, field) =>
      mapping.history.find((entry) => entry.itemId === itemId && entry.field === field)

    expect(find('home', 'mortgageLiabilityId')).toMatchObject({
      value: 'loan',
      periods: ['2026-10', '2026-11'],
    })
    expect(find('loan', 'originalPrincipal').value).toBe(300000)
    expect(find('home', 'ownership').value).toBeNull()
    expect(find('loan', 'ownership').value).toEqual({
      mode: 'single',
      shares: [{ memberId: 'a', percentage: 100 }],
    })
    expect(mapping.history.some(({ periods }) => periods.includes('2026-12'))).toBe(false)
    expect(mapping.model).toEqual([
      expect.objectContaining({ itemId: 'payment', field: 'mortgagePaymentSync', value: true }),
    ])
    expect(renderReview(state, mapping, { today })).toContain('| 2026-10 |')
    expect(await read('financialYears/2026')).toEqual(before)
  })

  it('applies the reviewed values, completes the open month and keeps updatedAt', async () => {
    const { mapping } = await prepare()
    for (const entry of mapping.history) {
      if (entry.itemId === 'home' && entry.field === 'ownership') entry.value = shared
    }

    const report = await applyMigration(firestore, mapping, { backupFile: backupFile(), now })
    expect(report.status).toBe('applied')

    const { months } = await read('financialYears/2026')
    const item = (key, name, category, subcategory, id) =>
      months[key][name].categories[category].subcategories[subcategory].items[id]
    expect(item('10', 'assets', 'real_estate', 'primary_home', 'home')).toEqual({
      ...position(400000, { a: 240000, b: 160000 }),
      mortgageLiabilityId: 'loan',
      ownership: shared,
    })
    expect(item('12', 'liabilities', 'mortgage', 'primary', 'loan')).toMatchObject({
      balance: 200000,
      originalPrincipal: 300000,
      ownership: null,
    })
    expect(item('11', 'income', 'rental', 'long_term', 'rent').propertyAssetId).toBeNull()
    expect(item('12', 'expenses', 'housing', 'mortgage_rent', 'payment')).toMatchObject({
      liabilityId: 'loan',
      mortgagePaymentSync: true,
    })
    expect(months['12'].moduleStatus).toEqual({
      assets: 'ready',
      liabilities: 'ready',
      income: 'ready',
      expenses: 'ready',
    })

    const expense = await read('modelExpenses/payment')
    expect(expense.mortgagePaymentSync).toBe(true)
    expect(expense.updatedAt.isEqual(updatedAt)).toBe(true)
    expect((await read('modelAssets/home')).updatedAt.isEqual(updatedAt)).toBe(true)

    const { state, mapping: rest } = await prepare()
    expect(rest).toMatchObject({ history: [], moduleStatus: [], model: [] })
    expect(planMigration(state, rest, { today })).toEqual({ blockers: [], changes: [] })
  })

  it('writes nothing when a reviewed link points at an item that month did not have', async () => {
    const { mapping } = await prepare()
    mapping.history.find(({ field }) => field === 'mortgageLiabilityId').value = 'ghost'
    const before = await read('financialYears/2026')

    const report = await applyMigration(firestore, mapping, { backupFile: backupFile(), now })
    expect(report.status).toBe('blocked')
    expect(report.blockers.join('\n')).toContain('ghost')
    expect(await read('financialYears/2026')).toEqual(before)
  })

  it('writes nothing when a fact was not reviewed', async () => {
    const { mapping } = await prepare()
    mapping.history = mapping.history.filter(({ field }) => field !== 'originalPrincipal')

    const report = await applyMigration(firestore, mapping, { backupFile: backupFile(), now })
    expect(report.status).toBe('blocked')
    expect((await read('modelExpenses/payment')).mortgagePaymentSync).toBeUndefined()
  })

  it('restores the exact previous documents, except those edited afterwards', async () => {
    const yearBefore = await read('financialYears/2026')
    const expenseBefore = await read('modelExpenses/payment')
    const { mapping } = await prepare()
    const file = backupFile()
    await applyMigration(firestore, mapping, { backupFile: file, now })

    const dryRun = await restoreMigration(firestore, { backupFile: file })
    expect(dryRun.documents.map(({ status }) => status)).toEqual(['restorable', 'restorable'])

    await firestore.doc(`${root}/modelExpenses/payment`).update({ notes: 'edited later' })
    const restored = await restoreMigration(firestore, { backupFile: file, apply: true })
    expect(restored.documents.map(({ status }) => status)).toEqual(['restored', 'conflict'])
    expect(await read('financialYears/2026')).toEqual(yearBefore)
    expect(await read('modelExpenses/payment')).toEqual({
      ...expenseBefore,
      mortgagePaymentSync: true,
      notes: 'edited later',
    })
  })
})
