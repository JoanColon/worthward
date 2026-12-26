import { describe, expect, it } from 'vitest'
import {
  FINANCIAL_LINK_STATES,
  FINANCIAL_LINK_TYPES,
  counterpartRole,
  snapshotLinkFields,
  dividendAutomationEffective,
  dividendIncomeLinkState,
  dividendSyncAvailability,
  linkSyncAvailability,
  mortgagePaymentSyncAvailability,
  syncSourceSupplies,
  mortgageAutomationEffective,
  linkCandidates,
  mortgagePaymentLinkState,
  resolveItemLinks,
} from '../../functions/shared/financial-links/index.js'

const portfolio = { id: 'p', categoryId: 'investment', subcategoryId: 'brokerage', valueSource: 'manual', detail: {} }
const sheetPortfolio = {
  ...portfolio,
  id: 'ps',
  valueSource: 'model',
  detail: { portfolio: { spreadsheetUrl: 'https://sheet' } },
}
const home = { id: 'h', categoryId: 'real_estate', subcategoryId: 'primary_home' }
const rentalProperty = { id: 'r', categoryId: 'real_estate', subcategoryId: 'rental_property' }
const land = { id: 'l', categoryId: 'real_estate', subcategoryId: 'land' }
const mortgage = { id: 'm', categoryId: 'mortgage', valueSource: 'manual' }
const modeled = {
  ...mortgage,
  id: 'mm',
  valueSource: 'model',
  detail: { mortgage: { schemaVersion: 2, monthlyPayment: 700 } },
}
const dividends = (extra = {}) => ({ id: 'd', categoryId: 'investments', subcategoryId: 'dividends', ...extra })
const rent = (extra = {}) => ({ id: 'rent', categoryId: 'rental', subcategoryId: 'residential_rent', ...extra })
const payment = (extra = {}) => ({ id: 'e', categoryId: 'housing', subcategoryId: 'mortgage_rent', entryMode: 'detailed', ...extra })

describe('financial link states', () => {
  it('separates relationship from automation for dividends', () => {
    expect(dividendIncomeLinkState(dividends(), sheetPortfolio)).toBe(FINANCIAL_LINK_STATES.INDEPENDENT)
    expect(dividendIncomeLinkState(dividends({ portfolioAssetId: 'p' }), portfolio)).toBe('linked')
    // Explicit opt-out keeps a compatible source manual.
    expect(
      dividendIncomeLinkState(dividends({ portfolioAssetId: 'ps', portfolioIncomeSync: false }), sheetPortfolio),
    ).toBe('linked')
    // Automation needs the explicit decision: a link alone is never automated.
    expect(dividendIncomeLinkState(dividends({ portfolioAssetId: 'ps' }), sheetPortfolio)).toBe('linked')
    expect(
      dividendIncomeLinkState(dividends({ portfolioAssetId: 'ps', portfolioIncomeSync: true }), sheetPortfolio),
    ).toBe('automated')
    expect(
      dividendIncomeLinkState(dividends({ portfolioAssetId: 'ps', portfolioIncomeSync: true }), portfolio),
    ).toBe('linked')
  })

  it('separates relationship from automation for mortgage payments', () => {
    expect(mortgagePaymentLinkState(payment({ liabilityId: 'm' }), mortgage)).toBe('linked')
    expect(mortgagePaymentLinkState(payment({ liabilityId: 'mm' }), modeled)).toBe('linked')
    expect(
      mortgagePaymentLinkState(payment({ liabilityId: 'mm', mortgagePaymentSync: true }), modeled),
    ).toBe('automated')
    expect(
      mortgagePaymentLinkState(payment({ liabilityId: 'mm', mortgagePaymentSync: false }), modeled),
    ).toBe('linked')
  })
})

describe('financial link resolution', () => {
  const model = {
    assets: [portfolio, home, rentalProperty, land],
    liabilities: [mortgage],
    income: [dividends({ portfolioAssetId: 'p' }), rent({ propertyAssetId: 'r' }), rent({ id: 'rent-2', propertyAssetId: 'r' })],
    expenses: [payment({ liabilityId: 'm' })],
  }

  it('resolves the same link from both ends', () => {
    const fromPortfolio = resolveItemLinks('assets', portfolio, model)
    const fromIncome = resolveItemLinks('income', model.income[0], model)
    expect(fromPortfolio.map(({ item }) => item.id)).toEqual(['d'])
    expect(fromIncome.map(({ item }) => item.id)).toEqual(['p'])
    expect(fromPortfolio[0].type).toBe(fromIncome[0].type)
  })

  it('allows several rental incomes per property and one property per rental income', () => {
    expect(resolveItemLinks('assets', rentalProperty, model).filter(({ type }) => type === FINANCIAL_LINK_TYPES.PROPERTY_RENTAL)).toHaveLength(2)
    expect(resolveItemLinks('income', model.income[1], model)).toHaveLength(1)
  })

  it('resolves mortgage links from the property, the mortgage and the payment', () => {
    const linked = { ...model, assets: [{ ...home, mortgageLiabilityId: 'm' }] }
    expect(resolveItemLinks('assets', linked.assets[0], linked).map(({ item }) => item.id)).toEqual(['m'])
    expect(resolveItemLinks('liabilities', mortgage, linked).map(({ type }) => type).sort()).toEqual([
      FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT,
      FINANCIAL_LINK_TYPES.PROPERTY_MORTGAGE,
    ])
    expect(resolveItemLinks('expenses', linked.expenses[0], linked).map(({ item }) => item.id)).toEqual(['m'])
  })
})

describe('financial link candidates', () => {
  it('offers only compatible, available items', () => {
    const model = {
      assets: [portfolio, { ...portfolio, id: 'p2' }, home, { ...rentalProperty, mortgageLiabilityId: 'm' }, land],
      liabilities: [mortgage, { ...mortgage, id: 'm2' }],
      income: [dividends({ portfolioAssetId: 'p' }), dividends({ id: 'd2' }), rent()],
      expenses: [payment({ liabilityId: 'm' }), payment({ id: 'e2' }), payment({ id: 'e3', archived: true }), payment({ id: 'e4', entryMode: 'simple' })],
    }
    const ids = (items) => items.map(({ id }) => id)
    // An investment can pay several incomes.
    expect(ids(linkCandidates('investment_income', 'income', model.income[1], model))).toEqual(['p', 'p2'])
    // A portfolio picks a dividend income not linked elsewhere.
    expect(ids(linkCandidates('investment_income', 'assets', portfolio, model))).toEqual(['d', 'd2'])
    expect(ids(linkCandidates('investment_income', 'assets', { ...portfolio, id: 'p2' }, model))).toEqual(['d2'])
    // Any real estate can have rental income; rentals are never restricted to one property.
    expect(ids(linkCandidates('property_rental', 'income', model.income[2], model))).toEqual(['h', 'r', 'l'])
    // Any real estate can carry a mortgage; a taken mortgage is hidden.
    expect(ids(linkCandidates('property_mortgage', 'assets', home, model))).toEqual(['m2'])
    expect(ids(linkCandidates('property_mortgage', 'liabilities', mortgage, model))).toEqual(['h', 'r', 'l'])
    expect(ids(linkCandidates('mortgage_payment', 'expenses', model.expenses[1], model))).toEqual(['m2'])
    expect(ids(linkCandidates('mortgage_payment', 'liabilities', mortgage, model))).toEqual(['e', 'e2'])
    expect(ids(linkCandidates('mortgage_payment', 'liabilities', { ...mortgage, id: 'm2' }, model))).toEqual(['e2'])
  })
})

describe('investment income links', () => {
  const account = { id: 'cash', categoryId: 'cash', subcategoryId: 'savings_account' }
  const bonds = { ...portfolio, id: 'bonds', subcategoryId: 'bonds' }
  const interest = dividends({ id: 'i', subcategoryId: 'interest' })
  const coupon = dividends({ id: 'c', subcategoryId: 'bond_income' })
  const ids = (items) => items.map(({ id }) => id)

  it('pairs any investment income with an investment and only interest with a Cash account', () => {
    const model = {
      assets: [bonds, account, home],
      income: [interest, coupon, dividends(), rent(), dividends({ id: 's', subcategoryId: 'other_investment', entryMode: 'simple' })],
    }
    expect(ids(linkCandidates('investment_income', 'income', interest, model))).toEqual(['bonds', 'cash'])
    expect(ids(linkCandidates('investment_income', 'income', coupon, model))).toEqual(['bonds'])
    // The Simple total of the category is never offered.
    expect(ids(linkCandidates('investment_income', 'assets', bonds, model))).toEqual(['i', 'c', 'd'])
    expect(ids(linkCandidates('investment_income', 'assets', account, model))).toEqual(['i'])
  })

  it('never offers a second dividend income for a portfolio with synced dividends', () => {
    const synced = dividends({ portfolioAssetId: 'ps', portfolioIncomeSync: true })
    const other = dividends({ id: 'd2' })
    const model = { assets: [sheetPortfolio], income: [synced, other, coupon] }
    expect(linkCandidates('investment_income', 'income', other, model)).toEqual([])
    expect(ids(linkCandidates('investment_income', 'income', coupon, model))).toEqual(['ps'])
    expect(ids(linkCandidates('investment_income', 'assets', sheetPortfolio, model))).toEqual(['d', 'c'])
  })

  it('names the counterpart for each side', () => {
    expect(counterpartRole('investment_income', 'income', dividends())).toBe('portfolio')
    expect(counterpartRole('investment_income', 'income', interest)).toBe('incomeAsset')
    expect(counterpartRole('investment_income', 'assets', bonds)).toBe('investmentIncome')
    expect(counterpartRole('investment_income', 'assets', account)).toBe('interest')
  })

  it('records the reference in a snapshot without requiring it in months saved before', () => {
    expect(snapshotLinkFields('income', dividends())).toEqual({ portfolioAssetId: null, portfolioIncomeSync: false })
    expect(snapshotLinkFields('income', coupon)).toEqual({})
    expect(snapshotLinkFields('income', { ...coupon, portfolioAssetId: 'bonds' })).toEqual({
      portfolioAssetId: 'bonds', portfolioIncomeSync: false,
    })
  })
})

describe('effective automation', () => {
  const pro = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) }
  const lapsed = { tier: 'free', expiresAt: null, lastProEndedAt: new Date('2026-01-01T00:00:00Z') }

  it('keeps relationship and configured sync while a lapsed entitlement pauses the automation', () => {
    const expense = payment({ liabilityId: 'mm', mortgagePaymentSync: true })
    expect(mortgagePaymentLinkState(expense, modeled)).toBe('automated')
    expect(mortgageAutomationEffective(expense, modeled, pro)).toBe(true)
    expect(mortgageAutomationEffective(expense, modeled, lapsed)).toBe(false)
    expect(mortgageAutomationEffective(expense, modeled, null)).toBe(true)
    expect(mortgageAutomationEffective(payment({ liabilityId: 'mm', mortgagePaymentSync: false }), modeled, pro)).toBe(false)
    const income = dividends({ portfolioAssetId: 'ps', portfolioIncomeSync: true })
    expect(dividendAutomationEffective(income, sheetPortfolio, pro)).toBe(true)
    expect(dividendAutomationEffective(income, sheetPortfolio, lapsed)).toBe(false)
  })
})

describe('dividend sync availability', () => {
  const pro = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) }
  const free = { tier: 'free', expiresAt: null }

  it('offers sync only with a Sheet-fed portfolio and Pro', () => {
    expect(dividendSyncAvailability(sheetPortfolio, pro)).toEqual({ available: true, reason: null })
    expect(dividendSyncAvailability(portfolio, pro)).toEqual({ available: false, reason: 'no_source' })
    expect(dividendSyncAvailability(sheetPortfolio, free)).toEqual({ available: false, reason: 'no_pro' })
  })

  it('reports a missing source before a missing plan', () => {
    expect(dividendSyncAvailability(portfolio, free).reason).toBe('no_source')
  })
})

describe('mortgage payment sync availability', () => {
  const pro = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) }
  const free = { tier: 'free', expiresAt: null }

  it('offers sync only with an active mortgage model and Pro', () => {
    expect(mortgagePaymentSyncAvailability(modeled, pro)).toEqual({ available: true, reason: null })
    expect(mortgagePaymentSyncAvailability(mortgage, pro).reason).toBe('no_source')
    expect(mortgagePaymentSyncAvailability(modeled, free).reason).toBe('no_pro')
  })

  it('dispatches by link type', () => {
    expect(syncSourceSupplies(FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT, modeled)).toBe(true)
    expect(syncSourceSupplies(FINANCIAL_LINK_TYPES.INVESTMENT_INCOME, modeled)).toBe(false)
    expect(linkSyncAvailability(FINANCIAL_LINK_TYPES.INVESTMENT_INCOME, sheetPortfolio, pro).available).toBe(true)
    expect(linkSyncAvailability(FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT, sheetPortfolio, pro).available).toBe(false)
  })
})
