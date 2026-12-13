import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import {
  legacyPositionResponse,
  translateLegacyPositionInput,
} from '../../functions/features/financial-model/position-compat.js'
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
  // The cash category of the open month, summed over its subcategories.
  const monthCash = async () => {
    const month = (await yearRef().get()).data().months[madridToday().slice(5, 7)]
    const subcategories = Object.values(month.assets.categories.cash?.subcategories || {})
    if (!subcategories.length) return undefined
    const memberValues = {}
    for (const subcategory of subcategories) {
      for (const [member, value] of Object.entries(subcategory.memberValues)) {
        memberValues[member] = (memberValues[member] || 0) + value
      }
    }
    return { total: subcategories.reduce((sum, { total }) => sum + total, 0), memberValues }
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

  const simpleCash = (value, ownership = shared) => ({
    categoryId: 'cash',
    subcategoryId: 'cash_other',
    itemName: 'Cash & savings',
    notes: '',
    currentValue: value,
    detail: {},
    valueSource: 'manual',
    entryMode: 'simple',
    ownership,
  })
  const enableCash = () =>
    mutate({ operation: 'setPositionCategories', categories: { cash: { enabled: true } } })

  it('stores only the enabled flag and shows the category empty until it has an item', async () => {
    await enableCash()
    expect((await configRef('assets').get()).data().categories.cash).toEqual({ enabled: true })
    expect(await monthCash()).toBeUndefined()
  })

  it('keeps model and open month identical after every simple-value and ownership change', async () => {
    await enableCash()
    const created = await mutate({ operation: 'create', item: simpleCash(1000) })
    expect(await monthCash()).toMatchObject({
      total: 1000,
      memberValues: { owner: 500, partner: 500 },
    })
    const id = created.asset.id
    await mutate({ operation: 'update', itemId: id, item: { ...simpleCash(2000) } })
    expect(await monthCash()).toMatchObject({
      total: 2000,
      memberValues: { owner: 1000, partner: 1000 },
    })
    await mutate({
      operation: 'update',
      itemId: id,
      item: {
        ...simpleCash(2000),
        ownership: { mode: 'single', shares: [{ memberId: 'partner', percentage: 100 }] },
      },
    })
    expect(await monthCash()).toMatchObject({ total: 2000, memberValues: { partner: 2000 } })
  })

  it('rejects invalid configuration, estimates and legacy operations without changing anything', async () => {
    await enableCash()
    await mutate({ operation: 'create', item: simpleCash(1000) })
    const before = (await configRef('assets').get()).data()
    const monthBefore = await monthCash()
    const rejected = [
      { operation: 'setSimplePositionValue', categoryId: 'cash', value: 5 },
      { operation: 'setSimplePositionOwnership', categoryId: 'cash', ownership: shared },
      { operation: 'setPositionCategories', categories: { cash: { enabled: true, junk: 'x' } } },
      { operation: 'setPositionCategories', categories: { nonsense: { enabled: true } } },
      {
        operation: 'setPositionCategories',
        section: 'expenses',
        categories: { food: { enabled: true } },
      },
      { operation: 'create', item: simpleCash(-5) },
      { operation: 'create', item: simpleCash(10.005) },
      // A category with a simple estimate takes no other item until it is broken down.
      { operation: 'create', item: { ...simpleCash(5), entryMode: 'detailed' } },
      {
        operation: 'create',
        item: {
          ...simpleCash(5),
          ownership: { mode: 'single', shares: [{ memberId: 'ghost', percentage: 100 }] },
        },
      },
    ]
    for (const input of rejected) await expect(mutate(input)).rejects.toThrow()
    await expect(
      mutateFinancialModel(firestore, {
        workspaceId,
        userId: 'outsider',
        section: 'assets',
        operation: 'create',
        item: simpleCash(5),
      }),
    ).rejects.toThrow(/membership/)
    expect((await configRef('assets').get()).data()).toEqual(before)
    expect(await monthCash()).toEqual(monthBefore)
  })

  describe('explicit breakdown of a position', () => {
    const known = (itemName, currentValue) => ({
      categoryId: 'cash',
      subcategoryId: 'cash_other',
      itemName,
      notes: '',
      currentValue,
      detail: {},
      valueSource: 'manual',
      ownership: shared,
    })
    const cashState = async () => {
      const snapshot = await firestore.collection(`workspaces/${workspaceId}/modelAssets`).get()
      const items = snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
      return categoryPreviewState(items, (await configRef('assets').get()).data())
    }
    const breakdown = async (sourceId, items, expected) =>
      mutate({
        operation: 'breakdownItem',
        itemId: sourceId,
        breakdown: { expected: expected ?? (await cashState()), items },
      })

    async function simple(value) {
      await enableCash()
      return (await mutate({ operation: 'create', item: simpleCash(value) })).asset.id
    }

    it('turns the estimate into Unclassified and keeps the total and the month in step', async () => {
      const sourceId = await simple(1000)
      const result = await breakdown(sourceId, [known('Savings account', 300)])
      expect(result.items).toHaveLength(2)
      const stored = (
        await firestore.doc(`workspaces/${workspaceId}/modelAssets/${sourceId}`).get()
      ).data()
      expect(stored).toMatchObject({
        currentValue: 700,
        entryMode: 'detailed',
        isUnclassified: true,
        unclassifiedLevel: 'category',
      })
      expect(await monthCash()).toMatchObject({
        total: 1000,
        memberValues: { owner: 500, partner: 500 },
      })
    })

    it('keeps the old estimate when nothing is assigned and never recovers it after deletion', async () => {
      const sourceId = await simple(1000)
      const first = await breakdown(sourceId, [known('Savings', 300)])
      const addedId = first.items.find(({ id }) => id !== sourceId).id
      await mutate({ operation: 'delete', itemId: addedId })
      expect(await monthCash()).toMatchObject({ total: 700 })
    })

    it('raises the total when more is assigned than the original estimate', async () => {
      const sourceId = await simple(1000)
      await breakdown(sourceId, [known('Savings', 1500)])
      const stored = (
        await firestore.doc(`workspaces/${workspaceId}/modelAssets/${sourceId}`).get()
      ).data()
      expect(stored.currentValue).toBe(0)
      expect(await monthCash()).toMatchObject({ total: 1500 })
    })

    it('rejects a stale review and a repeated breakdown of the same state', async () => {
      const sourceId = await simple(1000)
      const reviewed = await cashState()
      await mutate({ operation: 'update', itemId: sourceId, item: simpleCash(1200) })
      await expect(breakdown(sourceId, [known('Savings', 300)], reviewed)).rejects.toThrow(
        'stale-preview',
      )
    })

    it('refuses specialized and linked items and links on new items', async () => {
      await firestore
        .doc(`workspaces/${workspaceId}`)
        .update({ entitlement: { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' } })
      await enableCash()
      const modeled = (
        await mutate({
          operation: 'create',
          item: {
            ...simpleCash(100),
            entryMode: 'detailed',
            detail: { cash: { schemaVersion: 1, annualReturnPercent: 2 } },
          },
        })
      ).asset.id
      await expect(breakdown(modeled, [known('Savings', 30)])).rejects.toThrow('own model')
      const sourceId = (
        await mutate({ operation: 'create', item: { ...simpleCash(100), entryMode: 'detailed' } })
      ).asset.id
      await expect(
        breakdown(sourceId, [
          {
            ...known('Savings', 30),
            detail: { cash: { schemaVersion: 1, annualReturnPercent: 1 } },
          },
        ]),
      ).rejects.toThrow('Model new items')
    })

    it('refuses an asset that an income is linked to', async () => {
      await mutate({
        operation: 'setPositionCategories',
        categories: { investment: { enabled: true } },
      })
      const portfolio = (
        await mutate({
          operation: 'create',
          item: {
            categoryId: 'investment',
            subcategoryId: 'investment_other',
            itemName: 'Fund',
            notes: '',
            currentValue: 100,
            detail: {},
            valueSource: 'manual',
            entryMode: 'simple',
            ownership: shared,
          },
        })
      ).asset.id
      await firestore.collection(`workspaces/${workspaceId}/modelIncome`).add({
        categoryId: 'investments',
        subcategoryId: 'dividends',
        itemName: 'Dividends',
        portfolioAssetId: portfolio,
      })
      await expect(
        mutate({
          operation: 'breakdownItem',
          itemId: portfolio,
          breakdown: {
            expected: { categories: {}, items: [] },
            items: [
              {
                ...known('Fund A', 10),
                categoryId: 'investment',
                subcategoryId: 'investment_other',
              },
            ],
          },
        }),
      ).rejects.toThrow('Unlink this item')
    })
  })

  describe('legacy compatibility (installed Android builds)', () => {
    const legacyConfig = () =>
      configRef('assets').set({
        setupCompleted: true,
        categories: { cash: { enabled: true }, business: { enabled: true } },
      })
    // What the callable does for an old client: translate, then run the ordinary operation.
    const legacyMutate = async (input) => {
      const request = { workspaceId, userId: 'owner', section: 'assets', ...input }
      const translated = await translateLegacyPositionInput(firestore, request)
      return legacyPositionResponse(request, await mutateFinancialModel(firestore, translated))
    }
    const categories = async () => (await configRef('assets').get()).data().categories

    it('translates the old value operation into the simple item', async () => {
      await legacyConfig()
      const result = await legacyMutate({
        operation: 'setSimplePositionValue',
        categoryId: 'cash',
        value: 2000,
      })
      expect(result.categories.cash.manualValue).toBe(2000)
      const items = (await firestore.collection(`workspaces/${workspaceId}/modelAssets`).get()).docs
      expect(items.map((document) => document.data())).toEqual([
        expect.objectContaining({
          categoryId: 'cash',
          entryMode: 'simple',
          currentValue: 2000,
          ownership: shared,
        }),
      ])
      expect((await categories()).cash).toEqual({ enabled: true })
      expect(await monthCash()).toMatchObject({ total: 2000 })
      // A second call updates the same document.
      await legacyMutate({ operation: 'setSimplePositionValue', categoryId: 'cash', value: 2500 })
      expect((await firestore.collection(`workspaces/${workspaceId}/modelAssets`).get()).size).toBe(
        1,
      )
      expect(await monthCash()).toMatchObject({ total: 2500 })
    })

    it('refuses legacy edits of a category that already has detailed items', async () => {
      await legacyConfig()
      await mutate({ operation: 'create', item: { ...simpleCash(5), entryMode: 'detailed' } })
      await expect(
        legacyMutate({ operation: 'setSimplePositionValue', categoryId: 'cash', value: 9 }),
      ).rejects.toThrow('Edit the items')
    })

    it('never persists retired keys sent by a client', async () => {
      await legacyConfig()
      await mutate({
        operation: 'setPositionCategories',
        categories: {
          cash: { enabled: true, manualValue: 999999, ownership: shared },
          investment: { enabled: true, manualValue: 5 },
        },
      })
      expect((await categories()).cash).toEqual({ enabled: true })
      expect((await categories()).investment).toEqual({ enabled: true })
    })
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
    await mutate({
      operation: 'setPositionCategories',
      categories: { cash: { enabled: true }, business: { enabled: true } },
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
        operation: 'setPositionCategories',
        categories: { cash: { enabled: true } },
      }),
    ).rejects.toThrow()
  })
})
