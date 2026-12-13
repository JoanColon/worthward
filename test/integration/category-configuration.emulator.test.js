import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { madridToday } from '../../functions/features/financial-years/service.js'

// Real Admin SDK transactions against the Firestore emulator. Skipped without FIRESTORE_EMULATOR_HOST.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-categories'
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'owner', percentage: 50 },
    { memberId: 'partner', percentage: 50 },
  ],
}

describe.skipIf(!hasEmulator)('category configuration against the Firestore emulator', () => {
  let firestore
  const configRef = (section) => firestore.doc(`workspaces/${workspaceId}/modelConfig/${section}`)
  const yearRef = () =>
    firestore.doc(`workspaces/${workspaceId}/financialYears/${madridToday().slice(0, 4)}`)
  const mutate = (input) =>
    mutateFinancialModel(firestore, { workspaceId, userId: 'owner', section: 'assets', ...input })
  const monthCash = async () => {
    const month = (await yearRef().get()).data().months[madridToday().slice(5, 7)]
    return month.assets.categories.cash?.subcategories?.cash
  }

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-category-test' }, 'categories'))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(firestore.doc(`workspaces/${workspaceId}`))
    await firestore.doc(`workspaces/${workspaceId}`).set({
      memberIds: ['owner', 'partner'],
      members: { owner: { role: 'owner' }, partner: { role: 'member' } },
      entitlement: { tier: 'free' },
    })
  })

  it('creates the configuration and the open month in the same transaction', async () => {
    await mutate({
      operation: 'setPositionCategories',
      categories: { cash: { enabled: true, manualValue: 1000, ownership: shared } },
    })
    expect((await configRef('assets').get()).data().categories.cash.manualValue).toBe(1000)
    expect(await monthCash()).toMatchObject({
      total: 1000,
      memberValues: { owner: 500, partner: 500 },
    })
  })

  it('keeps model and open month identical after every simple-value and ownership change', async () => {
    await mutate({
      operation: 'setPositionCategories',
      categories: { cash: { enabled: true, manualValue: 1000, ownership: shared } },
    })
    await mutate({ operation: 'setSimplePositionValue', categoryId: 'cash', value: 2000 })
    expect(await monthCash()).toMatchObject({
      total: 2000,
      memberValues: { owner: 1000, partner: 1000 },
    })
    await mutate({
      operation: 'setSimplePositionOwnership',
      categoryId: 'cash',
      ownership: { mode: 'single', shares: [{ memberId: 'partner', percentage: 100 }] },
    })
    expect(await monthCash()).toMatchObject({ total: 2000, memberValues: { partner: 2000 } })
  })

  it('rejects invalid values and ownership without changing the model or the month', async () => {
    await mutate({
      operation: 'setPositionCategories',
      categories: { cash: { enabled: true, manualValue: 1000, ownership: shared } },
    })
    const before = (await configRef('assets').get()).data()
    const monthBefore = await monthCash()
    const rejected = [
      { operation: 'setSimplePositionValue', categoryId: 'cash', value: -5000 },
      { operation: 'setSimplePositionValue', categoryId: 'cash', value: 'abc' },
      { operation: 'setSimplePositionValue', categoryId: 'cash', value: Number.NaN },
      { operation: 'setSimplePositionValue', categoryId: 'cash', value: 10.005 },
      { operation: 'setSimplePositionValue', categoryId: 'business', value: 10 },
      { operation: 'setSimplePositionValue', categoryId: 'unknown', value: 10 },
      {
        operation: 'setSimplePositionOwnership',
        categoryId: 'cash',
        ownership: { mode: 'shared', shares: [{ memberId: 'owner', percentage: 30 }] },
      },
      {
        operation: 'setSimplePositionOwnership',
        categoryId: 'cash',
        ownership: { mode: 'single', shares: [{ memberId: 'ghost', percentage: 100 }] },
      },
      {
        operation: 'setPositionCategories',
        categories: { cash: { enabled: true, manualValue: -1, ownership: shared } },
      },
      {
        operation: 'setPositionCategories',
        categories: { cash: { enabled: true, manualValue: 1, ownership: shared, junk: 'x' } },
      },
      { operation: 'setPositionCategories', categories: { nonsense: { enabled: true } } },
      {
        operation: 'setPositionCategories',
        section: 'expenses',
        categories: { food: { enabled: true } },
      },
    ]
    for (const input of rejected) await expect(mutate(input)).rejects.toThrow()
    await expect(
      mutateFinancialModel(firestore, {
        workspaceId,
        userId: 'outsider',
        section: 'assets',
        operation: 'setSimplePositionValue',
        categoryId: 'cash',
        value: 5,
      }),
    ).rejects.toThrow(/membership/)
    expect((await configRef('assets').get()).data()).toEqual(before)
    expect(await monthCash()).toEqual(monthBefore)
  })

  it('stores only the enabled flag for income categories and keeps the open month in step', async () => {
    await mutate({
      section: 'income',
      operation: 'setPositionCategories',
      categories: { employment: { enabled: true } },
    })
    expect((await configRef('income').get()).data().categories).toEqual({
      employment: { enabled: true },
    })
    await expect(
      mutate({
        section: 'income',
        operation: 'setPositionCategories',
        categories: { employment: { enabled: true, manualValue: 5 } },
      }),
    ).rejects.toThrow()
    const month = (await yearRef().get()).data().months[madridToday().slice(5, 7)]
    expect(Object.keys(month.income.categories)).toEqual(['employment'])
  })

  it('removes a deleted category from the stored configuration, not only from the open month', async () => {
    const single = { mode: 'single', shares: [{ memberId: 'owner', percentage: 100 }] }
    await mutate({
      operation: 'setPositionCategories',
      categories: {
        cash: { enabled: true, manualValue: 5, ownership: single },
        business: { enabled: true, manualValue: 7, ownership: single },
      },
    })
    await mutate({ operation: 'deleteCategory', categoryId: 'business' })
    expect(Object.keys((await configRef('assets').get()).data().categories)).toEqual(['cash'])
  })

  it('refuses to configure the demo workspace', async () => {
    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'worthward_demo',
        userId: 'owner',
        section: 'assets',
        operation: 'setSimplePositionValue',
        categoryId: 'cash',
        value: 1,
      }),
    ).rejects.toThrow()
  })
})
