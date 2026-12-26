/**
 * Regression tests of the `financialYears` snapshot contract, end to end: real model mutations over
 * a stateful in-memory Firestore, read back through the client's historical readers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { applyModelToOpenMonth } from '../../functions/features/financial-years/projection.js'
import { updateInvestmentPortfolio } from '../../functions/features/investment-portfolios/service.js'
import { correctHistoricalItem } from '../../functions/shared/positions/history-correction.js'
import { buildAnnualPlan } from '../../functions/shared/positions/annual-plan.js'
import { buildHistoryView } from '@/domain/financial/history-explorer'
import { buildProgressSeries } from '@/domain/financial/history'
import { availableWealthAt } from '../../functions/shared/positions/available-wealth.js'
import {
  calculateLiabilityProgress,
  calculateMilestoneProgress,
} from '@/domain/milestones/calculations'

const WORKSPACE = 'workspaces/workspace-a'
const base = { workspaceId: 'workspace-a', userId: 'alice' }
const single = { mode: 'single', shares: [{ memberId: 'alice', percentage: 100 }] }
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'alice', percentage: 75 },
    { memberId: 'bob', percentage: 25 },
  ],
}
const months = (amount) =>
  Object.fromEntries(
    [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ].map((month) => [month, amount]),
  )

const asset = (categoryId, subcategoryId, currentValue, extra = {}) => ({
  categoryId,
  subcategoryId,
  itemName: subcategoryId,
  notes: '',
  currentValue,
  valueSource: 'manual',
  detail: {},
  entryMode: 'detailed',
  ownership: single,
  ...extra,
})
const realEstateModel = {
  schemaVersion: 2,
  purchasePrice: 145_000,
  purchaseDate: '2026-12-01',
  annualAppreciationRate: 0,
}
const mortgageModel = {
  schemaVersion: 2,
  originalPrincipal: 160_000,
  annualInterestRate: 0,
  monthlyPayment: 500,
  startDate: '2020-01-01',
  termMonths: 480,
  amortizationType: 'french',
  fixedRate: true,
  balanceAnchor: { amount: 104_000, date: '2026-12-15' },
}

function initialModel() {
  return {
    modelAssets: {
      portfolio: asset('investment', 'brokerage', 200_000),
      home: asset('real_estate', 'primary_home', 145_000, { mortgageLiabilityId: 'loan' }),
      plot: asset('real_estate', 'land', 0),
    },
    modelLiabilities: {
      loan: {
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: 'Loan',
        notes: '',
        balance: 104_000,
        valueSource: 'model',
        detail: { mortgage: mortgageModel },
        entryMode: 'detailed',
        ownership: shared,
      },
    },
    modelIncome: {
      rent: {
        categoryId: 'rental',
        subcategoryId: 'residential_rent',
        itemName: 'Rent',
        notes: '',
        calculation: { mode: 'recurring', amount: 800, frequency: 'monthly' },
        disposablePercentage: 100,
        entryMode: 'detailed',
        ownership: single,
        propertyAssetId: 'home',
      },
      dividends: {
        categoryId: 'investments',
        subcategoryId: 'dividends',
        itemName: 'Dividends',
        notes: '',
        calculation: { mode: 'recurring', amount: 1200, frequency: 'yearly' },
        disposablePercentage: 100,
        entryMode: 'detailed',
        ownership: single,
        portfolioAssetId: null,
      },
    },
    modelExpenses: {
      payment: {
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Payment',
        notes: '',
        entryMode: 'detailed',
        estimate: { amount: 500, frequency: 'monthly' },
        monthlyAmounts: months(500),
        variability: 'fixed',
        recurrence: 'recurring',
        necessity: 'essential',
        ownership: shared,
        liabilityId: 'loan',
        mortgagePaymentSync: false,
      },
    },
  }
}

const enabled = (...ids) => ({
  setupCompleted: true,
  categories: Object.fromEntries(ids.map((id) => [id, { enabled: true }])),
})
const config = {
  assets: enabled('investment', 'real_estate'),
  liabilities: enabled('mortgage'),
  income: enabled('rental', 'investments'),
  expenses: enabled('housing'),
}

function withIds(collection) {
  return Object.entries(collection).map(([id, data]) => ({ id, ...data }))
}

function monthFrom(model, today) {
  return applyModelToOpenMonth(null, {
    year: Number(today.slice(0, 4)),
    month: today.slice(5, 7),
    today,
    config,
    assets: withIds(model.modelAssets),
    liabilities: withIds(model.modelLiabilities),
    income: withIds(model.modelIncome),
    expenses: withIds(model.modelExpenses),
  }).financialYear.months[today.slice(5, 7)]
}

/** A workspace with December 2025 closed and December 2026 open, both recorded from the same model. */
function createWorkspace(model = initialModel()) {
  const records = {
    [WORKSPACE]: {
      memberIds: ['alice', 'bob'],
      entitlement: { tier: 'pro', expiresAt: new Date('2099-01-01') },
    },
    [`${WORKSPACE}/financialYears/2025`]: {
      schemaVersion: 2,
      year: 2025,
      status: 'closed',
      months: { 12: { ...monthFrom(model, '2025-12-15'), positionStatus: 'closed' } },
    },
    [`${WORKSPACE}/financialYears/2026`]: {
      schemaVersion: 2,
      year: 2026,
      status: 'active',
      months: { 12: monthFrom(model, '2026-12-15') },
    },
  }
  for (const [section, value] of Object.entries(config)) {
    records[`${WORKSPACE}/modelConfig/${section}`] = structuredClone(value)
  }
  for (const [collection, items] of Object.entries(model)) {
    for (const [id, data] of Object.entries(items)) {
      records[`${WORKSPACE}/${collection}/${id}`] = structuredClone(data)
    }
  }

  let generated = 0
  const query = (path, filter = null) => ({
    path,
    query: true,
    async get() {
      const prefix = `${path}/`
      return {
        docs: Object.entries(records)
          .filter(
            ([key, data]) =>
              key.startsWith(prefix) &&
              !key.slice(prefix.length).includes('/') &&
              (!filter || data[filter.field] === filter.value),
          )
          .map(([key, data]) => ({
            id: key.slice(prefix.length),
            data: () => data,
            ref: reference(key),
          })),
      }
    },
  })
  function reference(path) {
    return {
      path,
      id: path.split('/').at(-1),
      collection: (name) => reference(`${path}/${name}`),
      doc: (id = `generated-${++generated}`) => reference(`${path}/${id}`),
      where: (field, _operator, value) => query(path, { field, value }),
      count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }),
      async get() {
        if (path.split('/').length % 2 === 1) return query(path).get()
        const data = records[path]
        return { exists: data != null, data: () => data }
      },
    }
  }
  const apply = (target, data, merge) => {
    records[target.path] = merge ? { ...records[target.path] } : {}
    for (const [field, value] of Object.entries(data)) {
      const keys = field.split('.')
      const last = keys.pop()
      let node = records[target.path]
      for (const key of keys) node = node[key] = { ...node[key] }
      node[last] = value
    }
  }
  const firestore = {
    collection: (name) => reference(name),
    async runTransaction(callback) {
      const writes = []
      const result = await callback({
        get: (target) => target.get(),
        set: (target, data) => writes.push(() => apply(target, data, false)),
        update: (target, data) => writes.push(() => apply(target, data, true)),
        delete: (target) => writes.push(() => delete records[target.path]),
      })
      writes.forEach((write) => write())
      return result
    },
  }

  const item = (year, section, id) => {
    const month = records[`${WORKSPACE}/financialYears/${year}`].months['12']
    for (const category of Object.values(month[section].categories)) {
      for (const [subcategoryId, subcategory] of Object.entries(category.subcategories)) {
        if (subcategory.items?.[id]) return { subcategoryId, ...subcategory.items[id] }
      }
    }
    return null
  }
  return {
    firestore,
    records,
    item,
    doc: (path) => records[`${WORKSPACE}/${path}`],
    years: () => [records[`${WORKSPACE}/financialYears/2025`], records[`${WORKSPACE}/financialYears/2026`]],
    mutate: (input) => mutateFinancialModel(firestore, { ...base, ...input }),
    reclassify(id, subcategoryId) {
      return this.mutate({
        section: 'assets',
        operation: 'update',
        itemId: id,
        item: { ...records[`${WORKSPACE}/modelAssets/${id}`], subcategoryId },
      })
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('snapshot contract', () => {
  it('records links on their owning side, with null where the role has none', () => {
    const { item } = createWorkspace()
    expect(item(2026, 'assets', 'home').mortgageLiabilityId).toBe('loan')
    expect(item(2026, 'assets', 'plot').mortgageLiabilityId).toBeNull()
    expect(item(2026, 'assets', 'portfolio')).not.toHaveProperty('mortgageLiabilityId')
    expect(item(2026, 'liabilities', 'loan')).not.toHaveProperty('mortgageLiabilityId')
    expect(item(2026, 'income', 'rent')).toMatchObject({ propertyAssetId: 'home' })
    expect(item(2026, 'income', 'rent')).not.toHaveProperty('portfolioAssetId')
    expect(item(2026, 'income', 'dividends')).toMatchObject({
      portfolioAssetId: null,
      portfolioIncomeSync: false,
    })
    expect(item(2026, 'expenses', 'payment')).toMatchObject({
      liabilityId: 'loan',
      mortgagePaymentSync: false,
    })
  })

  it('records the ownership that produced each split, including for a zero value', () => {
    const model = initialModel()
    model.modelAssets.plot.ownership = shared
    const { item } = createWorkspace(model)
    expect(item(2026, 'assets', 'plot')).toMatchObject({ total: 0, ownership: shared })
    expect(item(2026, 'liabilities', 'loan').ownership).toEqual(shared)
    expect(item(2026, 'income', 'rent').ownership).toEqual(single)
    expect(item(2026, 'expenses', 'payment').ownership).toEqual(shared)
  })

  it('records the original principal of a mortgage, or null when it is not known', () => {
    const model = initialModel()
    model.modelLiabilities.manual = {
      ...model.modelLiabilities.loan,
      valueSource: 'manual',
      detail: null,
    }
    const { item } = createWorkspace(model)
    expect(item(2026, 'liabilities', 'loan').originalPrincipal).toBe(160_000)
    expect(item(2026, 'liabilities', 'manual').originalPrincipal).toBeNull()
  })

  it('records the availability of each module', () => {
    const month = applyModelToOpenMonth(null, {
      year: 2026,
      month: '12',
      today: '2026-12-15',
      config: {
        assets: config.assets,
        liabilities: { setupCompleted: true, categories: {} },
        income: enabled('rental'),
      },
      assets: withIds(initialModel().modelAssets),
    }).financialYear.months['12']
    expect(month.moduleStatus).toEqual({
      assets: 'ready',
      liabilities: 'not-applicable',
      income: 'empty',
      expenses: 'not-configured',
    })
  })

  it('refreshes the availability of the rebuilt sections and keeps the others', () => {
    const previous = { schemaVersion: 2, year: 2026, months: { 12: monthFrom(initialModel(), '2026-12-15') } }
    const next = applyModelToOpenMonth(previous, {
      year: 2026,
      month: '12',
      today: '2026-12-15',
      sections: ['income'],
      config: { income: enabled('rental') },
      income: [],
    }).financialYear.months['12']
    expect(next.moduleStatus).toEqual({
      assets: 'ready',
      liabilities: 'ready',
      income: 'empty',
      expenses: 'ready',
    })
  })

  it('dates the valuation status against the position date', () => {
    const connected = (observedAt) => {
      const model = initialModel()
      model.modelAssets.portfolio.detail = {
        portfolio: { spreadsheetId: 'sheet', cache: { valuationObservedAt: Date.parse(observedAt) } },
      }
      return createWorkspace(model).item(2026, 'assets', 'portfolio').valuation.status
    }
    expect(connected('2026-12-15T08:00:00Z')).toBe('current')
    expect(connected('2026-12-01T08:00:00Z')).toBe('stale')
  })
})

describe('mortgages on any real estate', () => {
  it.each(['primary_home', 'rental_property', 'land', 'real_estate_other'])(
    'links a mortgage to %s from the property',
    async (subcategoryId) => {
      const model = initialModel()
      delete model.modelAssets.home.mortgageLiabilityId
      model.modelAssets.plot.subcategoryId = subcategoryId
      const workspace = createWorkspace(model)
      await workspace.mutate({
        section: 'assets',
        operation: 'update',
        itemId: 'plot',
        item: { ...workspace.doc('modelAssets/plot'), mortgageLiabilityId: 'loan' },
      })
      expect(workspace.doc('modelAssets/plot').mortgageLiabilityId).toBe('loan')
      expect(workspace.item(2026, 'assets', 'plot').mortgageLiabilityId).toBe('loan')
    },
  )

  it('keeps one property per mortgage', async () => {
    const workspace = createWorkspace()
    await expect(
      workspace.mutate({
        section: 'assets',
        operation: 'update',
        itemId: 'plot',
        item: { ...workspace.doc('modelAssets/plot'), mortgageLiabilityId: 'loan' },
      }),
    ).rejects.toThrow('already linked to another property')
  })

  it('still refuses a mortgage outside real estate', async () => {
    const workspace = createWorkspace()
    await expect(
      workspace.mutate({
        section: 'assets',
        operation: 'update',
        itemId: 'portfolio',
        item: { ...workspace.doc('modelAssets/portfolio'), mortgageLiabilityId: 'loan' },
      }),
    ).rejects.toThrow('This asset cannot link a loan')
  })
})

describe('asset reclassification', () => {
  it.each(['rental_property', 'land', 'real_estate_other'])(
    'moves a primary home to %s keeping ID, value, ownership, model and links',
    async (subcategoryId) => {
      const model = initialModel()
      Object.assign(model.modelAssets.home, {
        valueSource: 'model',
        detail: { realEstate: realEstateModel },
        notes: 'keep me',
      })
      const workspace = createWorkspace(model)
      await workspace.reclassify('home', subcategoryId)
      expect(workspace.doc('modelAssets/home')).toMatchObject({
        subcategoryId,
        currentValue: 145_000,
        valueSource: 'model',
        detail: { realEstate: realEstateModel },
        itemName: 'primary_home',
        notes: 'keep me',
        ownership: single,
        mortgageLiabilityId: 'loan',
      })
      expect(workspace.item(2026, 'assets', 'home')).toMatchObject({
        subcategoryId,
        total: 145_000,
        mortgageLiabilityId: 'loan',
      })
      expect(workspace.doc('modelIncome/rent').propertyAssetId).toBe('home')
    },
  )

  it('leaves the closed month with the classification it had', async () => {
    const workspace = createWorkspace()
    const before = structuredClone(workspace.years()[0])
    await workspace.reclassify('home', 'rental_property')
    expect(workspace.years()[0]).toEqual(before)
    expect(workspace.item(2025, 'assets', 'home').subcategoryId).toBe('primary_home')
  })

  it('reclassifies assets of other categories too', async () => {
    const workspace = createWorkspace()
    await workspace.reclassify('portfolio', 'pension')
    expect(workspace.item(2026, 'assets', 'portfolio').subcategoryId).toBe('pension')
  })

  it.each(['brokerage', 'invented'])('rejects %s as a real estate subcategory', async (value) => {
    const workspace = createWorkspace()
    await expect(workspace.reclassify('home', value)).rejects.toThrow(
      'A valid asset subcategory is required',
    )
  })

  it('rejects a subcategory outside the taxonomy on creation', async () => {
    const workspace = createWorkspace()
    await expect(
      workspace.mutate({
        section: 'assets',
        operation: 'create',
        item: asset('real_estate', 'crypto', 1),
      }),
    ).rejects.toThrow('A valid asset subcategory is required')
  })

  it('rejects a change of category', async () => {
    const workspace = createWorkspace()
    await expect(
      workspace.mutate({
        section: 'assets',
        operation: 'update',
        itemId: 'home',
        item: { ...workspace.doc('modelAssets/home'), categoryId: 'investment' },
      }),
    ).rejects.toThrow('An asset cannot change its category')
  })

  it.each([
    ['a Simple total', { entryMode: 'simple' }],
    ['an Unclassified estimate', { isUnclassified: true, unclassifiedLevel: 'category' }],
  ])('rejects reclassifying %s', async (_label, structure) => {
    const model = initialModel()
    model.modelAssets = {
      estimate: asset('real_estate', 'real_estate_other', 145_000, structure),
    }
    model.modelIncome.rent.propertyAssetId = null
    const workspace = createWorkspace(model)
    await expect(workspace.reclassify('estimate', 'primary_home')).rejects.toThrow(
      'Only a detailed asset can change its subcategory',
    )
  })
})

// Freedom is Available Wealth, gross: it reads the recorded assets of each month and no liability.
// The mortgage links therefore never move it; only the recorded classification of the assets does.
describe('historical Financial Freedom', () => {
  const series = (workspace, memberId = 'all') =>
    Object.fromEntries(
      buildProgressSeries(workspace.years(), { memberId }).map((point) => [
        point.period,
        point.availableWealth,
      ]),
    )

  it('keeps 200k in 2025 and reports 345k once the home is a rental', async () => {
    const workspace = createWorkspace()
    expect(series(workspace)).toEqual({ '2025-12': 200_000, '2026-12': 200_000 })
    await workspace.reclassify('home', 'rental_property')
    // 200,000 portfolio + the 145,000 home, now an investment property; the mortgage is not subtracted.
    expect(series(workspace)).toEqual({ '2025-12': 200_000, '2026-12': 345_000 })
  })

  it('does not move when the mortgage is unlinked today', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({
      section: 'assets',
      operation: 'update',
      itemId: 'home',
      item: { ...workspace.doc('modelAssets/home'), mortgageLiabilityId: null },
    })
    expect(series(workspace)).toEqual({ '2025-12': 200_000, '2026-12': 200_000 })
  })

  it('does not move when the home is deleted today', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({ section: 'assets', operation: 'delete', itemId: 'home' })
    expect(series(workspace)).toEqual({ '2025-12': 200_000, '2026-12': 200_000 })
  })

  it('does not move when the mortgage is deleted today', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({ section: 'liabilities', operation: 'delete', itemId: 'loan' })
    expect(series(workspace)).toEqual({ '2025-12': 200_000, '2026-12': 200_000 })
    expect(availableWealthAt(workspace.years()[0], '12')).toBe(200_000)
  })

  it('splits the assets by each member’s recorded share', () => {
    const model = initialModel()
    model.modelAssets.portfolio.ownership = shared
    const workspace = createWorkspace(model)
    expect(series(workspace, 'alice')['2025-12']).toBe(150_000)
    expect(series(workspace, 'bob')['2025-12']).toBe(50_000)
  })

  it('values the current situation from the model plan, whatever history recorded', () => {
    const model = initialModel()
    model.modelAssets.home.subcategoryId = 'rental_property'
    const plan = buildAnnualPlan({
      year: 2026,
      asOfDate: '2026-12-15',
      config,
      assets: withIds(model.modelAssets),
      liabilities: withIds(model.modelLiabilities),
      income: withIds(model.modelIncome),
      expenses: withIds(model.modelExpenses),
    })
    // What Your Strategy passes: the plan and no history. The recorded months say primary home.
    const freedom = (financialYear, financialHistory = []) =>
      calculateMilestoneProgress({ financialYear, financialHistory, month: '12' }).find(
        ({ family }) => family === 'freedom',
      ).currentValue
    const expected = 345_000 / 6_000
    expect(freedom(plan)).toBeCloseTo(expected)
    expect(freedom(plan, createWorkspace().years())).toBeCloseTo(expected)
  })
})

describe('open month follows links stored on other sections', () => {
  const relate = (workspace, section, path, itemId, relations) =>
    workspace.mutate({
      section,
      operation: 'update',
      itemId,
      item: workspace.doc(`${path}/${itemId}`),
      relations,
    })

  it('relinking a property from the mortgage updates Assets', async () => {
    const workspace = createWorkspace()
    const closed = structuredClone(workspace.years()[0])
    await relate(workspace, 'liabilities', 'modelLiabilities', 'loan', { mortgageAssetId: 'plot' })
    expect(workspace.item(2026, 'assets', 'home').mortgageLiabilityId).toBeNull()
    expect(workspace.item(2026, 'assets', 'plot').mortgageLiabilityId).toBe('loan')
    expect(workspace.years()[0]).toEqual(closed)
  })

  it('changing a link does not rebuild or revalue the other section', async () => {
    const workspace = createWorkspace()
    workspace.doc('modelAssets/plot').currentValue = 999
    await relate(workspace, 'liabilities', 'modelLiabilities', 'loan', { mortgageAssetId: 'plot' })
    expect(workspace.item(2026, 'assets', 'plot').total).toBe(0)
  })

  it('deleting a mortgage clears it from Assets and Expenses', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({ section: 'liabilities', operation: 'delete', itemId: 'loan' })
    expect(workspace.item(2026, 'assets', 'home').mortgageLiabilityId).toBeNull()
    expect(workspace.item(2026, 'expenses', 'payment')).toMatchObject({
      liabilityId: null,
      mortgagePaymentSync: false,
    })
    expect(workspace.item(2025, 'assets', 'home').mortgageLiabilityId).toBe('loan')
  })

  it('deleting the mortgage category clears it from Assets', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({
      section: 'liabilities',
      operation: 'deleteCategory',
      categoryId: 'mortgage',
    })
    expect(workspace.item(2026, 'assets', 'home').mortgageLiabilityId).toBeNull()
  })

  it('linking and unlinking dividends from the portfolio updates Income', async () => {
    const workspace = createWorkspace()
    await relate(workspace, 'assets', 'modelAssets', 'portfolio', { investmentIncomeIds: ['dividends'] })
    expect(workspace.item(2026, 'income', 'dividends').portfolioAssetId).toBe('portfolio')
    await relate(workspace, 'assets', 'modelAssets', 'portfolio', { investmentIncomeIds: [] })
    expect(workspace.item(2026, 'income', 'dividends').portfolioAssetId).toBeNull()
  })

  it('unlinking rental income from the property updates Income', async () => {
    const workspace = createWorkspace()
    await relate(workspace, 'assets', 'modelAssets', 'home', { rentalIncomeIds: [] })
    expect(workspace.item(2026, 'income', 'rent').propertyAssetId).toBeNull()
    expect(workspace.item(2025, 'income', 'rent').propertyAssetId).toBe('home')
  })

  it('deleting a property clears its rental links in Income', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({ section: 'assets', operation: 'delete', itemId: 'home' })
    expect(workspace.item(2026, 'income', 'rent').propertyAssetId).toBeNull()
  })

  it('deleting an asset category clears its rental links in Income', async () => {
    const workspace = createWorkspace()
    await workspace.mutate({
      section: 'assets',
      operation: 'deleteCategory',
      categoryId: 'real_estate',
    })
    expect(workspace.item(2026, 'income', 'rent').propertyAssetId).toBeNull()
  })

  it('leaves a month the calendar close already froze untouched', async () => {
    const workspace = createWorkspace()
    workspace.years()[1].months['12'].positionStatus = 'closed'
    const frozen = structuredClone(workspace.years()[1])
    await workspace.mutate({ section: 'liabilities', operation: 'delete', itemId: 'loan' })
    expect(workspace.years()[1]).toEqual(frozen)
  })

  it('disconnecting a Sheet removes its provenance from Assets and the sync from Income', async () => {
    const model = initialModel()
    model.modelAssets.portfolio.valueSource = 'model'
    model.modelAssets.portfolio.detail = {
      portfolio: {
        spreadsheetId: 'sheet',
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet/edit',
        cache: { valuationObservedAt: Date.now() },
      },
    }
    Object.assign(model.modelIncome.dividends, {
      portfolioAssetId: 'portfolio',
      portfolioIncomeSync: true,
    })
    const workspace = createWorkspace(model)
    expect(workspace.item(2026, 'assets', 'portfolio').valuation).toBeDefined()
    await updateInvestmentPortfolio(workspace.firestore, {
      ...base,
      assetId: 'portfolio',
      spreadsheetUrl: null,
    })
    expect(workspace.item(2026, 'assets', 'portfolio')).not.toHaveProperty('valuation')
    expect(workspace.item(2026, 'assets', 'portfolio').total).toBe(200_000)
    expect(workspace.item(2026, 'income', 'dividends')).toMatchObject({
      portfolioAssetId: 'portfolio',
      portfolioIncomeSync: false,
    })
    expect(workspace.item(2025, 'income', 'dividends').portfolioIncomeSync).toBe(true)
  })
})

describe('historical original principal', () => {
  const progress = (workspace, memberId = 'all') => {
    const [closed, open] = workspace.years()
    return calculateLiabilityProgress({
      categoryIds: ['mortgage'],
      financialYear: open,
      history: [closed, open],
      memberId,
      month: '12',
    })
  }

  it('survives the deletion of the mortgage', async () => {
    const workspace = createWorkspace()
    expect(progress(workspace).startingValue).toBe(160_000)
    await workspace.mutate({ section: 'liabilities', operation: 'delete', itemId: 'loan' })
    expect(progress(workspace)).toMatchObject({ startingValue: 160_000, currentValue: 0 })
  })

  it('survives the removal of the model', () => {
    const workspace = createWorkspace()
    const open = workspace.years()[1]
    open.months['12'].liabilities.categories.mortgage.subcategories.mortgage.items.loan.originalPrincipal =
      null
    expect(progress(workspace).startingValue).toBe(160_000)
  })

  it('is split with the recorded ownership', () => {
    const workspace = createWorkspace()
    expect(progress(workspace, 'alice').startingValue).toBe(120_000)
    expect(progress(workspace, 'bob').startingValue).toBe(40_000)
  })
})

describe('historical corrections with recorded ownership', () => {
  const month = (ownership) => ({
    assets: {
      categories: {
        cash: {
          subcategories: {
            current_account: {
              total: 0,
              memberValues: { alice: 0, bob: 0 },
              items: {
                account: { total: 0, memberValues: { alice: 0, bob: 0 }, ownership },
              },
            },
          },
        },
      },
    },
  })
  const correct = (ownership) =>
    correctHistoricalItem(month(ownership), { section: 'assets', itemId: 'account', value: 1000 })
      .assets.categories.cash.subcategories.current_account.items.account

  it('splits an item recorded at zero among several members', () => {
    expect(correct(shared).memberValues).toEqual({ alice: 750, bob: 250 })
  })

  it('still refuses when the ownership is unknown and the amounts say nothing', () => {
    expect(() => correct(null)).toThrow('The historical ownership of this item cannot be determined')
  })

  it('splits an expense with the ownership of the budgeted item', () => {
    const corrected = correctHistoricalItem(
      {
        expenses: {
          categories: {
            housing: {
              subcategories: {
                mortgage_rent: {
                  items: {
                    payment: {
                      estimated: 0,
                      effective: 0,
                      actual: null,
                      source: 'model',
                      memberValues: {},
                      estimatedMemberValues: {},
                      ownership: shared,
                    },
                  },
                },
              },
            },
          },
        },
      },
      { section: 'expenses', itemId: 'payment', value: 400 },
    )
    expect(
      corrected.expenses.categories.housing.subcategories.mortgage_rent.items.payment.memberValues,
    ).toEqual({ alice: 300, bob: 100 })
  })
})

describe('History follows an item by ID across a reclassification', () => {
  it('reads and offers to correct the record under either subcategory', async () => {
    const workspace = createWorkspace()
    const year = workspace.years()[1]
    year.months['03'] = {
      ...structuredClone(year.months['12']),
      positionStatus: 'closed',
    }
    await workspace.reclassify('home', 'rental_property')
    const reclassified = workspace.years()[1]
    reclassified.months['09'] = { ...structuredClone(reclassified.months['12']), positionStatus: 'closed' }

    for (const month of ['03', '09']) {
      const view = buildHistoryView([reclassified], {
        year: 2026,
        section: 'assets',
        path: ['real_estate', 'primary_home', 'home'],
        month,
        currentPeriod: '2026-12',
      })
      expect(view.record).toMatchObject({ value: 145_000, editValue: 145_000, correctable: true })
    }
  })
})

describe('loans other than a mortgage, end to end', () => {
  const carWorkspace = () => {
    const model = initialModel()
    model.modelAssets.car = asset('vehicle_valuable', 'vehicle', 18_000)
    model.modelLiabilities.carLoan = {
      ...model.modelLiabilities.loan,
      categoryId: 'car_loan',
      subcategoryId: 'car_loan',
      itemName: 'Car loan',
      balance: 12_000,
      valueSource: 'manual',
      detail: null,
    }
    model.modelExpenses.carPayment = {
      ...model.modelExpenses.payment,
      categoryId: 'transportation',
      subcategoryId: 'vehicle_payment',
      itemName: 'Car payment',
      estimate: { amount: 180, frequency: 'monthly' },
      monthlyAmounts: months(180),
      liabilityId: null,
    }
    const workspace = createWorkspace(model)
    for (const [section, id] of [
      ['assets', 'vehicle_valuable'],
      ['liabilities', 'car_loan'],
      ['expenses', 'transportation'],
    ]) {
      workspace.doc(`modelConfig/${section}`).categories[id] = { enabled: true }
    }
    return workspace
  }
  const saveModel = (workspace, relations) =>
    workspace.mutate({
      section: 'liabilities',
      operation: 'update',
      itemId: 'carLoan',
      item: {
        ...workspace.doc('modelLiabilities/carLoan'),
        valueSource: 'model',
        detail: {
          mortgage: {
            ...mortgageModel,
            originalPrincipal: 20_000,
            monthlyPayment: 300,
            termMonths: 72,
            balanceAnchor: { amount: 12_000, date: '2026-12-15' },
          },
        },
      },
      relations,
    })

  it('saves the model and links its vehicle and its installment in one mutation', async () => {
    const workspace = carWorkspace()
    await saveModel(workspace, { mortgageAssetId: 'car', mortgageExpenseId: 'carPayment' })
    expect(workspace.doc('modelLiabilities/carLoan').valueSource).toBe('model')
    expect(workspace.doc('modelAssets/car').mortgageLiabilityId).toBe('carLoan')
    expect(workspace.doc('modelExpenses/carPayment')).toMatchObject({
      liabilityId: 'carLoan',
      mortgagePaymentSync: false,
      estimate: { amount: 180, frequency: 'monthly' },
    })
  })

  it('imposes the model payment once the installment turns the sync on', async () => {
    const workspace = carWorkspace()
    await saveModel(workspace, { mortgageExpenseId: 'carPayment' })
    await workspace.mutate({
      section: 'expenses',
      operation: 'update',
      itemId: 'carPayment',
      item: { ...workspace.doc('modelExpenses/carPayment'), mortgagePaymentSync: true },
    })
    expect(workspace.doc('modelExpenses/carPayment').estimate).toEqual({
      amount: 300,
      frequency: 'monthly',
    })
  })

  it('refuses the home as the asset of a car loan', async () => {
    const workspace = carWorkspace()
    await expect(saveModel(workspace, { mortgageAssetId: 'plot' })).rejects.toThrow(
      'cannot be linked to this type of loan',
    )
  })

  it('unlinks the vehicle and the installment when the loan is deleted', async () => {
    const workspace = carWorkspace()
    await saveModel(workspace, { mortgageAssetId: 'car', mortgageExpenseId: 'carPayment' })
    await workspace.mutate({ section: 'liabilities', operation: 'delete', itemId: 'carLoan' })
    expect(workspace.doc('modelAssets/car').mortgageLiabilityId).toBeNull()
    expect(workspace.doc('modelExpenses/carPayment')).toMatchObject({
      liabilityId: null,
      mortgagePaymentSync: false,
    })
  })

  it('switches a modeled loan to manual', async () => {
    const workspace = carWorkspace()
    await saveModel(workspace)
    await workspace.mutate({
      section: 'liabilities',
      operation: 'setValueSource',
      itemId: 'carLoan',
      valueSource: 'manual',
    })
    expect(workspace.doc('modelLiabilities/carLoan')).toMatchObject({
      valueSource: 'manual',
      valueAsOfKind: 'model_snapshot',
    })
  })

  it('leaves the closed month untouched', async () => {
    const workspace = carWorkspace()
    const closed = structuredClone(workspace.years()[0])
    await saveModel(workspace, { mortgageAssetId: 'car', mortgageExpenseId: 'carPayment' })
    expect(workspace.years()[0]).toEqual(closed)
  })
})
