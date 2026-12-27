import { describe, expect, it } from 'vitest'
import {
  retirementIssues,
  strategyIssues,
} from '../../../src/domain/financial/simulation-issues.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import { projectStrategy } from '../../../functions/shared/plan/strategy-engine.js'

const strategy = ({ notices, ...changes } = {}) => ({
  opening: { costOfLife: 2_000 },
  debts: [],
  ...changes,
  notices: {
    unlinkedIncome: { items: [] },
    unlinkedRents: [],
    unlinkedDebtIds: [],
    unmodeledDebts: [],
    models: [],
    ...notices,
  },
})
const viable = { viability: { firstDeficitMonth: null, deficit: 0 } }
const issuesOf = (value, projection = viable, deficitDate) =>
  strategyIssues({ strategy: value, projection, deficitDate })
const summary = (issues) => issues.map(({ id, level }) => [id, level])
const income = (id, changes) => ({
  id,
  name: id,
  subcategoryId: 'dividends',
  annualAmount: 3_000,
  disposablePercent: 100,
  portfolioAssetId: null,
  ...changes,
})
const withIncome = (...items) => strategy({ notices: { unlinkedIncome: { items } } })

describe('issues of Your Strategy', () => {
  it('has none when the model is complete, and they go once it is corrected', () => {
    expect(issuesOf(withIncome(income('etf')))).toHaveLength(1)
    expect(issuesOf(strategy())).toEqual([])
  })

  it('warns about a mortgage without an expense and opens it, without changing the figures', () => {
    const scenario = { horizonYears: 1, inflationAnnualPercent: 0 }
    const debt = { id: 'home', balance: 100_000, annualInterestRate: 0, monthlyPayment: 600 }
    const projection = projectStrategy({
      opening: { ordinaryIncome: 3_000, costOfLife: 2_000, debts: [{ ...debt, linkedPayment: 0 }] },
      scenario,
      assumptions: resolveStrategyAssumptions({ scenario }),
    })
    expect(projection.monthlyPoints[1].flow.savingsCapacity).toBe(1_000)
    const [issue, ...rest] = issuesOf(
      strategy({
        debts: [{ id: 'home', categoryId: 'mortgage', name: 'Home' }],
        notices: { unlinkedDebtIds: ['home'] },
      }),
      projection,
    )
    expect(rest).toEqual([])
    expect(issue).toMatchObject({
      id: 'unlinkedMortgage',
      level: 'warning',
      items: [{ section: 'liabilities', categoryId: 'mortgage', id: 'home', name: 'Home' }],
    })
  })

  it('names other debts as debts', () => {
    const debts = [
      { id: 'home', categoryId: 'mortgage' },
      { id: 'car', categoryId: 'car_loan' },
    ]
    const issues = issuesOf(strategy({ debts, notices: { unlinkedDebtIds: ['home', 'car'] } }))
    expect(issues[0].id).toBe('unlinkedDebt')
    expect(issues[0].items).toHaveLength(2)
  })

  it('tells income without an asset from income of an asset that has no value', () => {
    const issues = issuesOf(
      withIncome(
        income('etf', { disposablePercent: 60 }),
        income('old', { portfolioAssetId: 'closed' }),
      ),
    )
    expect(summary(issues)).toEqual([
      ['unlinkedDividends', 'warning'],
      ['incomeWithoutBalance', 'warning'],
    ])
    expect(issues[0].items[0]).toMatchObject({ section: 'income', categoryId: 'investments' })
    expect(issues[0].note).toEqual({ id: 'reinvestedNotCounted', params: { amount: 1_200 } })
    expect(issues[1].note).toBeNull()
    expect(issuesOf(withIncome(income('bond', { subcategoryId: 'bonds' })))[0].id).toBe(
      'unlinkedIncome',
    )
  })

  it('warns about rents, debts without a model, property models and an empty Cost of Life', () => {
    const issues = issuesOf(
      strategy({
        opening: { costOfLife: 0 },
        notices: {
          unlinkedRents: [income('rent')],
          unmodeledDebts: [{ id: 'loan', categoryId: 'personal_loan' }],
          models: [{ id: 'flat', name: 'Flat' }],
        },
      }),
    )
    expect(summary(issues).map(([id]) => id)).toEqual([
      'unmodeledDebt',
      'unlinkedRent',
      'propertyModel',
      'costOfLifeZero',
    ])
  })

  it('puts the deficit first, as an error', () => {
    const at = (firstDeficitMonth) =>
      issuesOf(withIncome(income('etf')), { viability: { firstDeficitMonth, deficit: 50 } }, 'date')
    expect(at(1).map(({ id }) => id)).toEqual(['deficitNow', 'unlinkedDividends'])
    expect(at(20)[0]).toMatchObject({
      id: 'deficitLater',
      level: 'error',
      params: { amount: 50, date: 'date' },
      action: 'assumptions',
    })
  })
})

describe('issues of Retirement', () => {
  const ready = (warnings = {}, annualCost = true) => ({
    status: 'ready',
    linked: { annualCost },
    warnings,
  })

  it('shares the ones of the model and adds its own', () => {
    const issues = retirementIssues({
      strategy: withIncome(income('etf')),
      plan: ready({ zeroWealth: true, yieldAboveReturn: false }),
    })
    expect(summary(issues)).toEqual([
      ['noWealth', 'warning'],
      ['unlinkedDividends', 'warning'],
    ])
  })

  it('reports as errors what leaves no projection', () => {
    const unavailable = (plan) =>
      retirementIssues({ strategy: strategy(), plan: { status: 'unavailable', ...plan } })
    expect(
      unavailable({ reason: 'notViable', accumulation: { deficitYear: 2030, deficit: 80 } })[0],
    ).toMatchObject({ id: 'retirementDeficit', level: 'error', params: { year: 2030, amount: 80 } })
    expect(
      unavailable({ reason: 'costBelowDebtPayments', minimumAnnualCost: 12_000 })[0],
    ).toMatchObject({ id: 'costBelowDebtPayments', level: 'error', params: { amount: 12_000 } })
    // The year field explains itself.
    expect(unavailable({ reason: 'yearTooEarly' })).toEqual([])
  })

  it('does not ask for expenses when the user sets the Cost of Life', () => {
    const empty = strategy({ opening: { costOfLife: 0 } })
    const ids = (plan) => retirementIssues({ strategy: empty, plan }).map(({ id }) => id)
    expect(ids(ready())).toEqual(['costOfLifeZero'])
    expect(ids(ready({}, false))).toEqual([])
  })
})
