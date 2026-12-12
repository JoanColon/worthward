import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

const stores = vi.hoisted(() => ({}))

vi.mock('@/stores/assets-store', () => ({ useAssetsStore: () => stores.assets }))
vi.mock('@/stores/liabilities-store', () => ({ useLiabilitiesStore: () => stores.liabilities }))
vi.mock('@/stores/income-store', () => ({ useIncomeStore: () => stores.income }))
vi.mock('@/stores/expenses-store', () => ({ useExpensesStore: () => stores.expenses }))

import { useFinancialLinkDraft } from '../../src/composables/useFinancialLinkDraft.js'
import { useDiscardGuard } from '../../src/composables/useDiscardGuard.js'

const property = {
  id: 'property-a',
  categoryId: 'real_estate',
  subcategoryId: 'rental_property',
  itemName: 'Flat',
}
const rentA = {
  id: 'rent-a',
  categoryId: 'rental',
  subcategoryId: 'residential_rent',
  itemName: 'Rent A',
  propertyAssetId: 'property-a',
}
const rentB = {
  id: 'rent-b',
  categoryId: 'rental',
  subcategoryId: 'residential_rent',
  itemName: 'Rent B',
}
const mortgage = { id: 'mortgage-a', categoryId: 'mortgage', itemName: 'Loan' }

function setModel({
  status = 'ready',
  assets = [property],
  liabilities = [mortgage],
  income = [rentA, rentB],
  expenses = [],
} = {}) {
  stores.assets = reactive({
    modelStatus: status,
    itemsForCategory: (id) => assets.filter((a) => a.categoryId === id),
  })
  stores.liabilities = reactive({ modelStatus: status, allItems: liabilities })
  stores.income = reactive({ modelStatus: status, allItems: income })
  stores.expenses = reactive({ modelStatus: status, allItems: expenses })
}

function draftFor(section, item, overrides = {}) {
  return useFinancialLinkDraft({
    section,
    getItem: () => item,
    getDraftItem: () => item,
    ...overrides,
  })
}

describe('financial link draft', () => {
  beforeEach(() => setModel())

  it('sends nothing when the form opens and saves without touching links', () => {
    const draft = draftFor('assets', { ...property, mortgageLiabilityId: 'mortgage-a' })
    draft.reset()
    expect(draft.changes().relations).toEqual({})
    expect(draft.changes().fields).toEqual({ mortgageLiabilityId: 'mortgage-a' })
  })

  it('links and unlinks other documents as relations of the same save', () => {
    const draft = draftFor('assets', property)
    draft.reset()
    draft.link('property_rental', 'rent-b')
    expect(draft.changes().relations).toEqual({ rentalIncomeIds: ['rent-a', 'rent-b'] })
    draft.unlink('property_rental', 'rent-a')
    draft.unlink('property_rental', 'rent-b')
    expect(draft.changes().relations).toEqual({ rentalIncomeIds: [] })
  })

  it('reports link edits as unsaved changes and discarding them restores the persisted state', () => {
    const draft = draftFor('assets', property)
    draft.reset()
    let saved = draft.state()
    draft.link('property_rental', 'rent-b')
    expect(draft.state()).not.toBe(saved)
    draft.reset()
    saved = draft.state()
    expect(draft.changes().relations).toEqual({})
  })

  it('keeps a stored reference when the other item is not in the store', () => {
    setModel({ assets: [], liabilities: [] })
    const draft = draftFor('assets', { ...property, mortgageLiabilityId: 'mortgage-a' })
    draft.reset()
    expect(draft.rows('property_mortgage')).toEqual([])
    expect(draft.changes().fields).toEqual({ mortgageLiabilityId: 'mortgage-a' })
  })

  it('saves no relation of other documents from a partially loaded model', () => {
    setModel({ status: 'loading', income: [] })
    const draft = draftFor('assets', property)
    draft.reset()
    expect(draft.ready.value).toBe(false)
    draft.link('property_rental', 'rent-b')
    expect(draft.changes().relations).toEqual({})
  })

  it('offers a single mortgage payment per mortgage and replaces on link', () => {
    const expense = {
      id: 'e',
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      entryMode: 'detailed',
    }
    setModel({ expenses: [expense, { ...expense, id: 'e2' }] })
    const draft = draftFor('liabilities', mortgage)
    draft.reset()
    draft.link('mortgage_payment', 'e')
    draft.link('mortgage_payment', 'e2')
    expect(draft.changes().relations).toEqual({ mortgageExpenseId: 'e2' })
    expect(draft.limitReached('mortgage_payment')).toBe(true)
  })
})

describe('financial link draft: dividend sync', () => {
  const pro = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) }
  const sheetPortfolio = {
    id: 'pf',
    categoryId: 'investment',
    subcategoryId: 'brokerage',
    itemName: 'Broker',
    valueSource: 'model',
    detail: {
      portfolio: { spreadsheetUrl: 'https://sheet', summary: { annualDividendIncome: 1200 } },
    },
  }
  const manualPortfolio = { ...sheetPortfolio, id: 'pm', valueSource: 'manual', detail: {} }
  const dividends = {
    id: 'div',
    categoryId: 'investments',
    subcategoryId: 'dividends',
    itemName: 'Divs',
  }

  function dividendDraft(item, entitlement = pro) {
    const draft = useFinancialLinkDraft({
      section: 'income',
      getItem: () => item,
      getDraftItem: () => item,
      getEntitlement: () => entitlement,
      sync: { types: ['portfolio_dividends'] },
    })
    draft.reset()
    return draft
  }

  beforeEach(() => setModel({ assets: [sheetPortfolio, manualPortfolio], income: [dividends] }))

  it('links a connected portfolio without activating the sync', () => {
    const draft = dividendDraft(dividends)
    draft.link('portfolio_dividends', 'pf')
    expect(draft.changes().fields).toEqual({ portfolioAssetId: 'pf', portfolioIncomeSync: false })
    expect(draft.syncEnabled('portfolio_dividends')).toBe(false)
  })

  it('turns the sync on and off explicitly while keeping the relation', () => {
    const draft = dividendDraft(dividends)
    draft.link('portfolio_dividends', 'pf')
    const row = draft.rows('portfolio_dividends')[0]
    draft.setSync('portfolio_dividends', row, true)
    expect(draft.changes().fields.portfolioIncomeSync).toBe(true)
    draft.setSync('portfolio_dividends', row, false)
    expect(draft.changes().fields).toEqual({ portfolioAssetId: 'pf', portfolioIncomeSync: false })
  })

  it('reports availability: no source, no Pro, available', () => {
    const draft = dividendDraft(dividends)
    expect(draft.syncAvailability('portfolio_dividends', { item: manualPortfolio }).reason).toBe(
      'no_source',
    )
    expect(draft.syncAvailability('portfolio_dividends', { item: sheetPortfolio }).available).toBe(
      true,
    )
    const free = dividendDraft(dividends, { tier: 'free', expiresAt: null })
    expect(free.syncAvailability('portfolio_dividends', { item: sheetPortfolio }).reason).toBe(
      'no_pro',
    )
  })

  it('unlinking clears the relation and the sync; the amount is untouched by the draft', () => {
    const stored = { ...dividends, portfolioAssetId: 'pf', portfolioIncomeSync: true }
    setModel({ assets: [sheetPortfolio], income: [stored] })
    const draft = dividendDraft(stored)
    expect(draft.syncEnabled('portfolio_dividends')).toBe(true)
    draft.unlink('portfolio_dividends', 'pf')
    expect(draft.changes().fields).toEqual({ portfolioAssetId: null, portfolioIncomeSync: false })
    expect(draft.syncEnabled('portfolio_dividends')).toBe(false)
  })

  it('keeps an untouched link as stored, including a legacy link without the flag', () => {
    const legacy = { ...dividends, portfolioAssetId: 'pf' }
    setModel({ assets: [sheetPortfolio], income: [legacy] })
    const draft = dividendDraft(legacy)
    expect(draft.changes().fields).toEqual({ portfolioAssetId: 'pf' })
    expect(draft.syncEnabled('portfolio_dividends')).toBe(true)
    const manual = { ...dividends, portfolioAssetId: 'pf', portfolioIncomeSync: false }
    setModel({ assets: [sheetPortfolio], income: [manual] })
    expect(dividendDraft(manual).changes().fields).toEqual({
      portfolioAssetId: 'pf',
      portfolioIncomeSync: false,
    })
  })

  it('discarding restores the persisted link and sync', () => {
    const draft = dividendDraft(dividends)
    const before = draft.state()
    draft.link('portfolio_dividends', 'pf')
    draft.setSync('portfolio_dividends', draft.rows('portfolio_dividends')[0], true)
    expect(draft.state()).not.toBe(before)
    draft.reset()
    expect(draft.state()).toBe(before)
    expect(draft.changes().fields).toEqual({ portfolioAssetId: null })
  })

  it('links a rental to a property from either end without any sync field', () => {
    setModel()
    const fromIncome = draftFor('income', rentB)
    fromIncome.reset()
    fromIncome.link('property_rental', 'property-a')
    expect(fromIncome.changes().fields).toEqual({ propertyAssetId: 'property-a' })
    const fromAssets = draftFor('assets', property)
    fromAssets.reset()
    fromAssets.link('property_rental', 'rent-b')
    expect(fromAssets.changes().relations).toEqual({ rentalIncomeIds: ['rent-a', 'rent-b'] })
    expect(fromAssets.changes().fields.portfolioIncomeSync).toBeUndefined()
  })
})

describe('financial link draft: mortgage payment sync', () => {
  const pro = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) }
  const modeledMortgage = {
    id: 'mortgage-m',
    categoryId: 'mortgage',
    itemName: 'Loan',
    valueSource: 'model',
    detail: { mortgage: { schemaVersion: 2, monthlyPayment: 700 } },
  }
  const payment = {
    id: 'pay',
    categoryId: 'housing',
    subcategoryId: 'mortgage_rent',
    entryMode: 'detailed',
    itemName: 'Payment',
  }

  function paymentDraft(item, entitlement = pro) {
    const draft = useFinancialLinkDraft({
      section: 'expenses',
      getItem: () => item,
      getDraftItem: () => item,
      getEntitlement: () => entitlement,
      sync: { types: ['mortgage_payment'] },
    })
    draft.reset()
    return draft
  }

  beforeEach(() => setModel({ liabilities: [modeledMortgage, mortgage], expenses: [payment] }))

  it('links a mortgage without Mortgage Model or sync and saves sync false', () => {
    const draft = paymentDraft(payment, { tier: 'free', expiresAt: null })
    draft.link('mortgage_payment', 'mortgage-a')
    expect(draft.changes().fields).toEqual({
      liabilityId: 'mortgage-a',
      mortgagePaymentSync: false,
    })
    const row = draft.rows('mortgage_payment')[0]
    expect(draft.syncAvailability('mortgage_payment', row).reason).toBe('no_source')
  })

  it('offers sync with a model and Pro, and a free workspace is told it needs Pro', () => {
    const draft = paymentDraft(payment)
    draft.link('mortgage_payment', 'mortgage-m')
    const row = draft.rows('mortgage_payment')[0]
    expect(draft.syncAvailability('mortgage_payment', row).available).toBe(true)
    draft.setSync('mortgage_payment', row, true)
    expect(draft.rows('mortgage_payment')[0].state).toBe('automated')
    expect(draft.changes().fields.mortgagePaymentSync).toBe(true)
    draft.setSync('mortgage_payment', row, false)
    expect(draft.changes().fields).toEqual({
      liabilityId: 'mortgage-m',
      mortgagePaymentSync: false,
    })
    const free = paymentDraft(payment, { tier: 'free', expiresAt: null })
    free.link('mortgage_payment', 'mortgage-m')
    expect(free.syncAvailability('mortgage_payment', free.rows('mortgage_payment')[0]).reason).toBe(
      'no_pro',
    )
  })

  it('keeps a stored sync untouched and a legacy link without the flag as it was', () => {
    const synced = { ...payment, liabilityId: 'mortgage-m', mortgagePaymentSync: true }
    setModel({ liabilities: [modeledMortgage], expenses: [synced] })
    expect(paymentDraft(synced).changes().fields).toEqual({
      liabilityId: 'mortgage-m',
      mortgagePaymentSync: true,
    })
    const legacy = { ...payment, liabilityId: 'mortgage-m' }
    setModel({ liabilities: [modeledMortgage], expenses: [legacy] })
    const draft = paymentDraft(legacy)
    expect(draft.syncEnabled('mortgage_payment')).toBe(true)
    expect(draft.changes().fields).toEqual({ liabilityId: 'mortgage-m' })
  })

  it('keeps the sync choice while a lapsed plan pauses it, without showing it as automated', () => {
    const synced = { ...payment, liabilityId: 'mortgage-m', mortgagePaymentSync: true }
    setModel({ liabilities: [modeledMortgage], expenses: [synced] })
    const lapsed = paymentDraft(synced, {
      tier: 'free',
      expiresAt: null,
      lastProEndedAt: new Date('2026-01-01'),
    })
    expect(lapsed.syncEnabled('mortgage_payment')).toBe(true)
    expect(lapsed.syncPaused('mortgage_payment', modeledMortgage)).toBe(true)
    expect(lapsed.rows('mortgage_payment')[0].state).toBe('linked')
    expect(lapsed.changes().fields.mortgagePaymentSync).toBe(true)
    expect(paymentDraft(synced).rows('mortgage_payment')[0].state).toBe('automated')
  })

  it('shows the state, never a sync editor, from the mortgage side', () => {
    const synced = { ...payment, liabilityId: 'mortgage-m', mortgagePaymentSync: true }
    setModel({ liabilities: [modeledMortgage], expenses: [synced] })
    const draft = draftFor('liabilities', modeledMortgage)
    draft.reset()
    expect(draft.syncTypes).toEqual([])
    expect(draft.rows('mortgage_payment')[0].state).toBe('automated')
  })

  it('links a property and a payment to a mortgage in one draft without touching sync', () => {
    setModel({ assets: [property], liabilities: [mortgage], expenses: [payment] })
    const draft = draftFor('liabilities', mortgage)
    draft.reset()
    draft.link('property_mortgage', 'property-a')
    draft.link('mortgage_payment', 'pay')
    expect(draft.changes().relations).toEqual({
      mortgageAssetId: 'property-a',
      mortgageExpenseId: 'pay',
    })
  })
})

describe('financial link draft: unlink, loading and effective state', () => {
  const pro = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) }
  const lapsed = { tier: 'free', expiresAt: null, lastProEndedAt: new Date('2026-01-01') }
  const sheet = {
    id: 'pf',
    categoryId: 'investment',
    subcategoryId: 'brokerage',
    itemName: 'Broker',
    valueSource: 'model',
    detail: { portfolio: { spreadsheetUrl: 'https://sheet' } },
  }
  const modeled = {
    id: 'mortgage-m',
    categoryId: 'mortgage',
    itemName: 'Loan',
    valueSource: 'model',
    detail: { mortgage: { schemaVersion: 2, monthlyPayment: 700 } },
  }

  it('sends an explicit false sync when a synced dividend or payment is unlinked', () => {
    const dividends = {
      id: 'div',
      categoryId: 'investments',
      subcategoryId: 'dividends',
      itemName: 'Divs',
      portfolioAssetId: 'pf',
      portfolioIncomeSync: true,
    }
    setModel({ assets: [sheet], income: [dividends] })
    const income = useFinancialLinkDraft({
      section: 'income',
      getItem: () => dividends,
      getEntitlement: () => pro,
      sync: { types: ['portfolio_dividends'] },
    })
    income.reset()
    income.unlink('portfolio_dividends', 'pf')
    expect(income.changes().fields).toEqual({ portfolioAssetId: null, portfolioIncomeSync: false })

    const payment = {
      id: 'pay',
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      entryMode: 'detailed',
      liabilityId: 'mortgage-m',
      mortgagePaymentSync: true,
    }
    setModel({ liabilities: [modeled], expenses: [payment] })
    const expense = useFinancialLinkDraft({
      section: 'expenses',
      getItem: () => payment,
      getEntitlement: () => pro,
      sync: { types: ['mortgage_payment'] },
    })
    expense.reset()
    expense.unlink('mortgage_payment', 'mortgage-m')
    expect(expense.changes().fields).toEqual({ liabilityId: null, mortgagePaymentSync: false })
  })

  it('adds a rental after the model finished loading without dropping the existing ones', () => {
    setModel({ status: 'loading', income: [] })
    const draft = draftFor('assets', property)
    draft.reset()
    expect(draft.rows('property_rental')).toEqual([])
    // The model arrives after the form opened.
    stores.assets.modelStatus = 'ready'
    stores.liabilities.modelStatus = 'ready'
    stores.income.allItems = [rentA, rentB]
    stores.income.modelStatus = 'ready'
    stores.expenses.modelStatus = 'ready'
    expect(draft.rows('property_rental').map(({ item }) => item.id)).toEqual(['rent-a'])
    draft.link('property_rental', 'rent-b')
    expect(draft.changes().relations).toEqual({ rentalIncomeIds: ['rent-a', 'rent-b'] })
  })

  it('shows the effective state from the source end: paused without Pro, manual without a model', () => {
    const synced = {
      id: 'pay',
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      entryMode: 'detailed',
      liabilityId: 'mortgage-m',
      mortgagePaymentSync: true,
    }
    setModel({ liabilities: [modeled], expenses: [synced] })
    const state = (entitlement, item = modeled) => {
      const draft = useFinancialLinkDraft({
        section: 'liabilities',
        getItem: () => item,
        getEntitlement: () => entitlement,
      })
      draft.reset()
      return draft.rows('mortgage_payment')[0].state
    }
    expect(state(pro)).toBe('automated')
    expect(state(lapsed)).toBe('linked')
    expect(state(null)).toBe('automated')
    setModel({ liabilities: [{ ...modeled, valueSource: 'manual' }], expenses: [synced] })
    expect(state(pro, { ...modeled, valueSource: 'manual' })).toBe('linked')
  })

  it('explains why an enabled sync cannot act', () => {
    const draft = useFinancialLinkDraft({
      section: 'income',
      getItem: () => ({ id: 'x', categoryId: 'investments', subcategoryId: 'dividends' }),
      getEntitlement: () => lapsed,
      sync: { types: ['portfolio_dividends'] },
    })
    expect(draft.syncReason('portfolio_dividends', sheet)).toBe('no_pro')
    expect(draft.syncReason('portfolio_dividends', { ...sheet, valueSource: 'manual' })).toBe(
      'no_source',
    )
  })
})

describe('discard guard with links', () => {
  it('runs a pending navigation only after the draft is discarded', () => {
    let state = 'a'
    const left = vi.fn()
    const guard = useDiscardGuard({
      getState: () => state,
      isLocked: () => false,
      onCancel: vi.fn(),
    })
    guard.snapshot()
    guard.requestLeave(left)
    expect(left).toHaveBeenCalledTimes(1)
    state = 'b'
    guard.requestLeave(left)
    expect(left).toHaveBeenCalledTimes(1)
    expect(guard.discardDialog.value).toBe(true)
    guard.confirmDiscard()
    expect(left).toHaveBeenCalledTimes(2)
  })
})
