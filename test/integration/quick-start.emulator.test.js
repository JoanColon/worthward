import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import { createWorkspace } from '../../functions/features/workspaces/service.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { madridToday } from '../../functions/features/financial-years/service.js'

// Real Admin SDK transactions against the Firestore emulator. Skipped without FIRESTORE_EMULATOR_HOST.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)

describe.skipIf(!hasEmulator)('Quick start workspace against the Firestore emulator', () => {
  let firestore

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-quick-start' }, 'quick-start'))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(firestore.collection('workspaces'))
  })

  it('creates the whole model atomically and keeps it editable', async () => {
    const { id } = await createWorkspace(firestore, {
      userId: 'owner',
      name: 'Home',
      initialization: 'quick_start',
    })
    const workspace = firestore.collection('workspaces').doc(id)
    const size = async (name) => (await workspace.collection(name).get()).size
    expect(
      await Promise.all(
        ['modelAssets', 'modelLiabilities', 'modelIncome', 'modelExpenses', 'modelConfig'].map(
          size,
        ),
      ),
    ).toEqual([2, 1, 1, 30, 5])
    const today = madridToday()
    const yearRef = workspace.collection('financialYears').doc(today.slice(0, 4))
    const moduleStatus = async () =>
      (await yearRef.get()).data().months[today.slice(5, 7)].moduleStatus
    expect(await moduleStatus()).toEqual({
      assets: 'empty',
      liabilities: 'empty',
      income: 'empty',
      expenses: 'empty',
    })

    const [salary] = (await workspace.collection('modelIncome').get()).docs
    await mutateFinancialModel(firestore, {
      workspaceId: id,
      userId: 'owner',
      section: 'income',
      operation: 'update',
      itemId: salary.id,
      item: {
        ...salary.data(),
        calculation: { mode: 'annual_salary', annualAmount: 24_000, paymentsPerYear: 12 },
      },
    })
    expect((await salary.ref.get()).data()).not.toHaveProperty('valuePending')
    expect((await moduleStatus()).income).toBe('ready')
  })
})
