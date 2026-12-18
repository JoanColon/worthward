import { describe, expect, it } from 'vitest'
import { buildDemoFixture, ALEX, SAM, FIRST_YEAR, LAST_YEAR, REFERENCE_PERIOD, TRACKING_START } from '../../functions/scripts/lib/demo-fixture.mjs'
import { validateExpenseFixture, validateFinancialYearFixture } from '../../functions/shared/expenses/fixture-validation.js'
import { validateModelFixture } from '../../functions/shared/positions/fixture-validation.js'
import { projectedFinancialYearBytes } from '../../functions/shared/positions/year-size.js'
import { applyModelToOpenMonth } from '../../functions/features/financial-years/projection.js'
import { calculatePositionsAt } from '../../functions/shared/positions/position-calculations.js'
import { milestoneDefinitions } from '../../functions/shared/milestones/definitions.js'
import { DEMO_REFERENCE_DATE, DEMO_WORKSPACE_ID } from '../../functions/shared/workspaces/demo.js'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import { investmentPortfolioCache } from '@/services/firebase/investment-portfolios.service'

const { documents, series } = buildDemoFixture()
const root = `workspaces/${DEMO_WORKSPACE_ID}`
const collect = (collection) =>
  Object.entries(documents)
    .filter(([path]) => path.startsWith(`${root}/${collection}/`))
    .map(([path, data]) => ({ id: path.split('/').pop(), ...data }))
const years = () => collect('financialYears')

describe('generated demo fixture', () => {
  it('passes every canonical fixture validator the seeder runs', () => {
    expect(() => validateModelFixture(documents)).not.toThrow()
    expect(() => validateExpenseFixture(documents)).not.toThrow()
    expect(() => validateFinancialYearFixture(documents)).not.toThrow()
    for (const path of Object.keys(documents)) {
      expect(path === root || path.startsWith(`${root}/`)).toBe(true)
    }
  })

  it('is deterministic', () => {
    expect(JSON.stringify(buildDemoFixture().documents)).toBe(JSON.stringify(documents))
  })

  it('shares one workspace between a couple, owner and member', () => {
    const workspace = documents[root]
    expect(workspace.type).toBe('shared')
    expect(workspace.memberIds).toEqual([ALEX, SAM])
    expect(workspace.members[ALEX].role).toBe('owner')
    expect(workspace.members[SAM].role).toBe('member')
    expect(workspace.createdBy).toBe(ALEX)
  })

  it('references only workspace members, with ownership that adds up to 100 %', () => {
    const owned = [
      ...collect('modelAssets'), ...collect('modelLiabilities'), ...collect('modelIncome'), ...collect('modelExpenses'),
    ]
    expect(owned.length).toBeGreaterThan(50)
    for (const item of owned) {
      const total = item.ownership.shares.reduce((sum, share) => sum + share.percentage, 0)
      expect(Math.abs(total - 100)).toBeLessThan(0.001)
      for (const share of item.ownership.shares) expect([ALEX, SAM]).toContain(share.memberId)
    }
    const shared = owned.filter(({ ownership }) => ownership.mode === 'shared')
    const single = owned.filter(({ ownership }) => ownership.mode === 'single')
    expect(shared.length).toBeGreaterThan(0)
    expect(single.length).toBeGreaterThan(0)
  })

  it('covers five complete years, closed except the open month of the reference date', () => {
    const list = years()
    expect(list.map(({ id }) => id).sort()).toEqual(['2022', '2023', '2024', '2025', '2026'])
    expect(FIRST_YEAR).toBe(2022)
    expect(LAST_YEAR).toBe(2026)
    for (const financialYear of list) {
      expect(Object.keys(financialYear.months).sort()).toEqual(
        Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')),
      )
      expect(financialYear.schemaVersion).toBe(2)
      expect(financialYear.status).toBe(financialYear.id === '2026' ? 'active' : 'closed')
      for (const [month, data] of Object.entries(financialYear.months)) {
        const isOpen = `${financialYear.id}-${month}` === REFERENCE_PERIOD
        expect(data.positionStatus).toBe(isOpen ? 'current' : 'closed')
        expect(data.positionClosure).toBe(isOpen ? undefined : 'scheduled')
      }
    }
    expect(REFERENCE_PERIOD).toBe(DEMO_REFERENCE_DATE.slice(0, 7))
  })

  it('keeps each financial year well below the document size limit', () => {
    for (const financialYear of years()) {
      expect(projectedFinancialYearBytes(financialYear, '12')).toBeLessThan(900 * 1024)
    }
  })

  it('tracks expenses from the tracking start through the open month, with every decision intact', () => {
    const trackingPeriods = collect('expenseTracking').map(({ id }) => id).sort()
    expect(trackingPeriods[0]).toBe(TRACKING_START)
    expect(trackingPeriods.at(-1)).toBe(REFERENCE_PERIOD)
    const decisions = new Set()
    for (const tracking of collect('expenseTracking')) {
      for (const { decision } of Object.values(tracking.reconciliation)) decisions.add(decision)
    }
    expect([...decisions].sort()).toEqual(['combined', 'model', 'tracked'])
  })

  it('reproduces the open month from the stored model, as the backend would write it', () => {
    const config = Object.fromEntries(
      ['assets', 'liabilities', 'income', 'expenses'].map((section) => [section, documents[`${root}/modelConfig/${section}`]]),
    )
    const trackingDocument = documents[`${root}/expenseTracking/${REFERENCE_PERIOD}`]
    const positions = calculatePositionsAt({
      assets: collect('modelAssets'),
      liabilities: collect('modelLiabilities'),
      asOfDate: DEMO_REFERENCE_DATE,
      workspaceEntitlement: { tier: 'pro', expiresAt: new Date('2099-01-01T00:00:00.000Z'), lastProEndedAt: null },
    })
    const stored = documents[`${root}/financialYears/2026`]
    const rebuilt = applyModelToOpenMonth(
      { ...stored, months: Object.fromEntries(Object.entries(stored.months).filter(([month]) => month !== '12')) },
      {
        year: 2026,
        month: '12',
        today: DEMO_REFERENCE_DATE,
        config,
        assets: positions.assets,
        liabilities: positions.liabilities,
        income: collect('modelIncome'),
        expenses: collect('modelExpenses'),
        trackingMonth: {
          ...trackingDocument,
          entries: trackingDocument.entries.map((entry) => ({ ...entry, date: entry.date.$timestamp })),
        },
        workspaceEntitlement: { tier: 'pro', expiresAt: new Date('2099-01-01T00:00:00.000Z'), lastProEndedAt: null },
      },
    ).financialYear.months['12']
    const open = stored.months['12']
    for (const section of ['income', 'expenses', 'liabilities']) {
      expect(rebuilt[section]).toEqual(open[section])
    }
    // Only the portfolio's historical valuation timestamp differs between the model and the month.
    const strip = (section) => JSON.parse(JSON.stringify(section, (key, value) => (key === 'valuation' ? undefined : value)))
    expect(strip(rebuilt.assets)).toEqual(strip(open.assets))
  })

  it('exposes the model features of the product: links, mortgage, Cash model, portfolio and unclassified', () => {
    const assets = collect('modelAssets')
    expect(assets.find(({ id }) => id === 'demo-home')).toMatchObject({
      valueSource: 'model', mortgageLiabilityId: 'demo-mortgage', detail: { realEstate: { schemaVersion: 2 } },
    })
    expect(assets.find(({ detail }) => detail.cash)?.detail.cash.schemaVersion).toBe(1)
    const portfolio = assets.find(({ id }) => id === 'demo-portfolio')
    expect(portfolio.detail.portfolio.cache.holdings.length).toBeGreaterThan(5)
    expect(portfolio.detail.portfolio.cache.dividends.length).toBeGreaterThan(20)
    expect(portfolio.currentValue).toBe(portfolio.detail.portfolio.summary.totalPortfolioValue)
    const income = collect('modelIncome')
    expect(income.find(({ portfolioAssetId }) => portfolioAssetId)).toMatchObject({ portfolioAssetId: 'demo-portfolio', portfolioIncomeSync: true })
    expect(income.find(({ propertyAssetId }) => propertyAssetId)).toMatchObject({ propertyAssetId: 'demo-rental-flat' })
    const expenses = collect('modelExpenses')
    expect(expenses.find(({ liabilityId }) => liabilityId)).toMatchObject({ liabilityId: 'demo-mortgage', mortgagePaymentSync: true })
    expect(expenses.some(({ isUnclassified }) => isUnclassified)).toBe(true)
    expect(expenses.some(({ entryMode }) => entryMode === 'simple')).toBe(true)
    expect(expenses.some(({ archived }) => archived)).toBe(true)
    expect(documents[`${root}/modelConfig/whatIfStrategies`].scenarios.length).toBeGreaterThan(1)
  })

  it('has net worth, cash and cost of life that tell a coherent story', () => {
    const first = series['2022-01']
    const last = series[REFERENCE_PERIOD]
    expect(first.netWorth).toBeGreaterThan(0)
    expect(last.netWorth).toBeGreaterThan(first.netWorth * 1.5)
    for (const entry of Object.values(series)) {
      expect(entry.assets).toBeGreaterThan(0)
      expect(entry.cash).toBeGreaterThan(5000)
      expect(entry.income).toBeGreaterThan(entry.expenses * 0.9)
    }
  })

  it('stores achievements that the client calculation agrees with at the reference month', () => {
    const list = years()
    const referenceYear = list.find(({ id }) => id === '2026')
    const achievements = collect('achievements')
    const progress = calculateMilestoneProgress({
      financialYear: { ...referenceYear, year: 2026 },
      financialHistory: list.filter(({ id }) => id !== '2026'),
      achievements: achievements.map((achievement) => ({ ...achievement, qualifiedAt: null })),
      month: '12',
    })
    const reached = progress.filter(({ reached }) => reached).map(({ id }) => id).sort()
    const stored = achievements.map(({ milestoneId }) => milestoneId).sort()
    expect(stored).toEqual(reached)
    expect(stored.length).toBeGreaterThan(5)
    expect(milestoneDefinitions.length).toBeGreaterThan(stored.length)
  })

  it('stores a portfolio cache the client reads without a spreadsheet connection', () => {
    const portfolio = collect('modelAssets').find((asset) => asset.id === 'demo-portfolio').detail.portfolio
    const cache = investmentPortfolioCache(portfolio)
    expect(cache).not.toBeNull()
    expect(cache.holdings.length).toBeGreaterThan(0)
  })
})
