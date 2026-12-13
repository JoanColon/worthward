import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import { FINANCIAL_YEAR_SIZE_MESSAGE } from '../../functions/features/callable-errors.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { madridToday, syncOpenMonth } from '../../functions/features/financial-years/service.js'

// Real transactions against the Firestore emulator. The year already holds 11 closed months that
// add up to more than the projected budget, so only operations that grow it must be refused.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-size'
const single = { mode: 'single', shares: [{ memberId: 'owner', percentage: 100 }] }
const cashEstimate = (currentValue) => ({
  categoryId: 'cash',
  subcategoryId: 'cash_other',
  itemName: 'Cash & savings',
  notes: '',
  currentValue,
  detail: {},
  valueSource: 'manual',
  entryMode: 'simple',
  ownership: single,
})

describe.skipIf(!hasEmulator)('financial year size budget against the Firestore emulator', () => {
  let firestore
  let estimateId
  const year = madridToday().slice(0, 4)
  const mutate = (input) =>
    mutateFinancialModel(firestore, { workspaceId, userId: 'owner', section: 'assets', ...input })

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-size-test' }, 'size'))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(firestore.doc(`workspaces/${workspaceId}`))
    await firestore.doc(`workspaces/${workspaceId}`).set({
      memberIds: ['owner'],
      members: { owner: { role: 'owner' } },
      entitlement: { tier: 'free' },
    })
    await mutate({
      operation: 'setPositionCategories',
      categories: { cash: { enabled: true } },
    })
    // Enabling the category created its Simple total; give it a value.
    const [created] = (await firestore.collection(`workspaces/${workspaceId}/modelAssets`).get())
      .docs
    estimateId = created.id
    await mutate({ operation: 'update', itemId: estimateId, item: cashEstimate(10) })
    // The 11 earlier months arrive afterwards, so the year is over budget from now on.
    const filler = Object.fromEntries(
      Array.from({ length: 11 }, (_, index) => [
        `months.${String(index + 1).padStart(2, '0')}`,
        {
          positionStatus: 'closed',
          assets: { categories: {} },
          liabilities: { categories: {} },
          income: { categories: {} },
          expenses: { categories: {} },
          filler: 'x'.repeat(85 * 1024),
        },
      ]),
    )
    await firestore.doc(`workspaces/${workspaceId}/financialYears/${year}`).update(filler)
  })

  it('refuses a change that grows an over-budget year with a clear message', async () => {
    await expect(
      mutate({
        operation: 'setPositionCategories',
        categories: { business: { enabled: true } },
      }),
    ).rejects.toMatchObject({ code: 'resource-exhausted', message: FINANCIAL_YEAR_SIZE_MESSAGE })
  })

  it('keeps allowing changes that do not grow the year and deletions', async () => {
    await expect(
      mutate({ operation: 'update', itemId: estimateId, item: cashEstimate(99) }),
    ).resolves.toBeDefined()
    await expect(mutate({ operation: 'deleteCategory', categoryId: 'cash' })).resolves.toBeDefined()
  })

  it('never blocks the ordinary projection of the open month', async () => {
    await expect(syncOpenMonth(firestore, workspaceId)).resolves.toMatchObject({ workspaceId })
  })
})
