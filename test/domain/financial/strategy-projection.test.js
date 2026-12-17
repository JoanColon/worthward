import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildStrategySimulation } from '../../../src/domain/financial/strategy-projection.js'

const financialYear = {
  months: {
    '03': {
      assets: {
        categories: {
          cash: {
            subcategories: {
              savings_account: { items: { savings: { total: 20_000 } }, total: 20_000 },
            },
          },
        },
      },
      liabilities: {
        categories: {
          car_loan: {
            subcategories: { car_loan: { items: { car: { total: 9_000 } }, total: 9_000 } },
          },
        },
      },
    },
  },
}

const build = (scenario = {}, extra = {}) =>
  buildStrategySimulation({
    financialYear,
    month: '03',
    scenario: { allocation: { cash: 10, invest: 65, debt: 25 }, ...scenario },
    cashAssets: [{ id: 'savings', detail: { cash: { annualReturnPercent: 2.5 } } }],
    asOfDate: '2026-03-15',
    ...extra,
  })

describe('buildStrategySimulation', () => {
  it('uses the return of the Cash models when the scenario does not override it', () => {
    expect(build().input.scenario.cashAnnualReturnPercent).toBe(2.5)
    expect(build({ cashAnnualReturnPercent: 0 }).input.scenario.cashAnnualReturnPercent).toBe(0)
  })

  it('resolves the debt of the scenario and keeps its share', () => {
    const { debt, allocation, input } = build()
    expect(debt.id).toBe('car')
    expect(allocation).toEqual({ cash: 10, invest: 65, debt: 25 })
    expect(input.debt).toEqual({ balance: 9_000, model: null })
  })

  it('attaches the repayment model of the debt', () => {
    const { input } = build(
      {},
      {
        liabilityModels: [
          {
            id: 'car',
            categoryId: 'car_loan',
            detail: {
              mortgage: { amortizationType: 'french', annualInterestRate: 6, monthlyPayment: 300 },
            },
          },
        ],
      },
    )
    expect(input.debt).toEqual({
      balance: 9_000,
      model: { annualInterestRate: 6, monthlyPayment: 300 },
    })
  })

  it.each(['WhatIfStrategyPage', 'PlanPage', 'WorkspaceDashboardPage'])(
    '%s takes its simulation inputs from the shared builder',
    (page) => {
      const source = readFileSync(`src/pages/${page}.vue`, 'utf8')
      expect(source).toMatch(/buildStrategySimulation\(/)
      expect(source).not.toMatch(/simulateAllocationStrategy\(\{\s*startingPosition/)
    },
  )
})
