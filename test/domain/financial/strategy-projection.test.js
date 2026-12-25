import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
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

  describe('investment properties with a valuation model', () => {
    const model = (price) => ({
      schemaVersion: 2,
      purchasePrice: price,
      purchaseDate: '2024-01-01',
      annualAppreciationRate: 3,
    })
    const year = {
      months: {
        '03': {
          ...financialYear.months['03'],
          assets: {
            categories: {
              real_estate: {
                subcategories: {
                  rental_property: {
                    items: { flat: { total: 200_000 }, land: { total: 50_000 } },
                    total: 250_000,
                  },
                  primary_home: { items: { home: { total: 400_000 } }, total: 400_000 },
                },
              },
            },
          },
        },
      },
    }
    const realEstateAssets = [
      { id: 'flat', subcategoryId: 'rental_property', detail: { realEstate: model(200_000) } },
      { id: 'home', subcategoryId: 'primary_home', detail: { realEstate: model(400_000) } },
      { id: 'land', subcategoryId: 'rental_property', detail: {} },
    ]
    const withSource = (scenario = {}) =>
      build(scenario, { financialYear: year, realEstateAssets, asOfDate: '2026-03-15' })

    it('hands the simulation only the investment properties that have a model', () => {
      const { input } = withSource()
      expect(input.startingPosition.modeledRealEstate.map(({ id }) => id)).toEqual(['flat'])
      expect(input.startingPosition.modeledRealEstate[0].currentValue).toBe(200_000)
      expect(input.startingPosition.investmentBalances.realEstate).toBe(250_000)
      expect(input.asOfDate).toBe('2026-03-15')
    })

    it('reports the value-weighted return of the model, even when the scenario uses its own', () => {
      const twoModels = [
        { id: 'flat', subcategoryId: 'rental_property', detail: { realEstate: model(200_000) } },
        {
          id: 'land',
          subcategoryId: 'rental_property',
          detail: { realEstate: { ...model(50_000), annualAppreciationRate: 8 } },
        },
      ]
      const report = (scenario = {}) =>
        build(scenario, {
          financialYear: year,
          realEstateAssets: twoModels,
          asOfDate: '2026-03-15',
        })
      // (200k * 3% + 50k * 8%) / 250k = 4%.
      expect(report().realEstateModelReturnPercent).toBeCloseTo(4, 6)
      expect(
        report({ returnSources: { realEstate: 'scenario' } }).realEstateModelReturnPercent,
      ).toBeCloseTo(4, 6)
    })

    it('has no model return without a modeled investment property', () => {
      expect(
        build({}, { financialYear: year, realEstateAssets: [], asOfDate: '2026-03-15' })
          .realEstateModelReturnPercent,
      ).toBeNull()
    })

    it('follows the scenario for every property when the scenario chooses its own return', () => {
      const { input } = withSource({ returnSources: { realEstate: 'scenario' } })
      expect(input.startingPosition.modeledRealEstate).toEqual([])
      expect(input.startingPosition.investmentBalances.realEstate).toBe(250_000)
    })
  })

  describe('negative savings capacity', () => {
    const yearWith = (income, expenses) => ({
      months: {
        '03': {
          ...financialYear.months['03'],
          income: {
            categories: {
              salary: {
                subcategories: { salary: { items: { pay: { total: income } }, total: income } },
              },
            },
          },
          expenses: {
            categories: {
              living: {
                subcategories: {
                  living: {
                    items: { rent: { total: expenses } },
                    total: expenses,
                    effective: expenses,
                  },
                },
              },
            },
          },
        },
      },
    })
    const withYear = (year) => build({}, { financialYear: year })

    it('keeps the simulation at zero savings and reports the monthly shortfall', () => {
      const result = withYear(yearWith(12_000, 15_600))
      expect(result.monthlySavings).toBe(0)
      expect(result.input.simulatedMonthlySavings).toBe(0)
      expect(result.input.simulatedSavingsCapacity).toBe(-300)
      expect(result.monthlySavingsDeficit).toBe(300)
    })

    it('reports no shortfall with zero or positive capacity', () => {
      expect(withYear(yearWith(12_000, 12_000)).monthlySavingsDeficit).toBe(0)
      const positive = withYear(yearWith(15_600, 12_000))
      expect(positive.monthlySavingsDeficit).toBe(0)
      expect(positive.monthlySavings).toBe(300)
    })
  })

  it('reports the Cash model return only when an account has a return model', () => {
    expect(build().cashModelReturnPercent).toBe(2.5)
    const without = build({}, { cashAssets: [{ id: 'savings', detail: {} }] })
    expect(without.cashModelReturnPercent).toBeNull()
    expect(without.suggestedCashAnnualReturnPercent).toBe(0)
    // A model that returns 0% is a model, not a missing one.
    const zero = build(
      {},
      { cashAssets: [{ id: 'savings', detail: { cash: { annualReturnPercent: 0 } } }] },
    )
    expect(zero.cashModelReturnPercent).toBe(0)
  })

  const carModel = {
    id: 'car',
    categoryId: 'car_loan',
    detail: {
      mortgage: { amortizationType: 'french', annualInterestRate: 6, monthlyPayment: 300 },
    },
  }

  it('offers for repayment exactly the debts the engine repays', () => {
    const covered = { ...carModel, balance: 9_000 }
    // An installment below the monthly interest never reduces the principal, so it is not repayable.
    const uncovered = {
      id: 'uncovered',
      categoryId: 'car_loan',
      balance: 9_000,
      detail: {
        mortgage: { amortizationType: 'french', annualInterestRate: 12, monthlyPayment: 50 },
      },
    }
    const year = JSON.parse(JSON.stringify(financialYear))
    year.months['03'].liabilities.categories.car_loan.subcategories.uncovered = {
      items: { uncovered: { total: 9_000 } },
      total: 9_000,
    }
    const result = build({}, { financialYear: year, liabilityModels: [covered, uncovered] })
    const plan = buildDebtPayoffPlan({ debts: result.input.debts, months: 12 })
    expect(result.debts.map(({ id }) => id)).toEqual(['car'])
    expect(plan.order).toEqual(['car'])
    expect(plan.failed).toEqual([])

    const onlyUncovered = build({}, { financialYear: year, liabilityModels: [uncovered] })
    expect(onlyUncovered.debts).toEqual([])
    expect(onlyUncovered.allocation.debt).toBe(0)
  })

  it('repays the modeled debts of the workspace and keeps the share of the scenario', () => {
    const { debts, allocation, input } = build({}, { liabilityModels: [carModel] })
    expect(debts.map(({ id }) => id)).toEqual(['car'])
    expect(allocation).toEqual({ cash: 10, invest: 65, debt: 25 })
    expect(input.debts).toEqual([
      { id: 'car', balance: 9_000, annualInterestRate: 6, monthlyPayment: 300 },
    ])
  })

  it('does not offer the debt share when no debt can be repaid', () => {
    const { debts, allocation, input } = build()
    expect(debts).toEqual([])
    expect(allocation).toEqual({ cash: 13.33, invest: 86.67, debt: 0 })
    expect(input.debts).toEqual([])
  })

  it.each([
    'composables/useStrategyProjection.js',
    'pages/PlanPage.vue',
    'pages/WorkspaceDashboardPage.vue',
  ])('%s takes its simulation inputs from the shared builder', (file) => {
    const source = readFileSync(`src/${file}`, 'utf8')
    expect(source).toMatch(/buildStrategySimulation\(/)
    expect(source).not.toMatch(/simulateAllocationStrategy\(\{\s*startingPosition/)
  })
})
