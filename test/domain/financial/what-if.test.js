import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  calculateInvestmentContributionScenario,
  calculateProjectionDelta,
  calculateSafetyCoverageScenario,
  calculateSavingsCapacityScenario,
  defaultInflationAnnualPercent,
  defaultInvestmentReturns,
  defaultStrategyScenario,
  investmentTypeDefinitions,
  normalizeStrategyScenario,
  normalizeWhatIfConfig,
  normalizeStrategyForOptions,
} from '../../../functions/shared/plan/what-if.js'

describe('What If calculations', () => {
  it('adds the selected discretionary reduction to current savings capacity', () => {
    expect(
      calculateSavingsCapacityScenario({
        availableIncome: 36_000,
        costOfLife: 28_320,
        discretionary: 7_440,
        reductionPercent: 25,
      }),
    ).toMatchObject({
      currentSavingsCapacity: 640,
      monthlyDiscretionary: 620,
      extraSavings: 155,
      simulatedSavingsCapacity: 795,
      simulatedCostOfLife: 2205,
    })
  })

  it.each([
    [500, 800, 300],
    [-200, 100, 100],
    [-500, -200, 0],
  ])('repays debt only with new savings: from %d to %d leaves %d', (current, simulated, extra) => {
    expect(
      calculateSavingsCapacityScenario({
        availableIncome: (2_000 + current) * 12,
        costOfLife: 24_000,
        discretionary: 3_600,
        reductionPercent: 100,
      }),
    ).toMatchObject({
      currentSavingsCapacity: current,
      simulatedSavingsCapacity: simulated,
      extraSavings: 300,
      extraDebtPayment: extra,
    })
  })

  it('uses that amount in the debt outcome of What If and Plan', () => {
    for (const page of ['WhatIfPage', 'PlanPage']) {
      const source = readFileSync(`src/pages/${page}.vue`, 'utf8')
      expect(source).toMatch(/simulation\.value\.extraDebtPayment/)
      expect(source).not.toMatch(/simulation\.value\.extraSavings,|DebtScenario\([^)]*extraSavings/)
    }
  })

  it('reports the discretionary reduction needed to break even', () => {
    expect(
      calculateSavingsCapacityScenario({
        availableIncome: 24_000,
        costOfLife: 25_200,
        discretionary: 3_000,
      }).breakEvenReductionPercent,
    ).toBe(40)
  })

  it('combines direct extra savings with savings from lower spending', () => {
    expect(
      calculateSavingsCapacityScenario({
        availableIncome: 36_000,
        costOfLife: 28_320,
        discretionary: 7_440,
        reductionPercent: 10,
        extraMonthlySavings: 100,
      }),
    ).toMatchObject({
      spendingReductionSavings: 62,
      directExtraSavings: 100,
      extraSavings: 162,
      simulatedSavingsCapacity: 802,
      simulatedCostOfLife: 2298,
    })
  })

  it('projects monthly investing and compares it with the current path', () => {
    const tenYears = calculateInvestmentContributionScenario({
      monthlyContribution: 795,
      currentMonthlyContribution: 640,
      annualReturnPercent: 7,
    })[0]
    expect(tenYears.projectedValue).toBeGreaterThan(tenYears.currentPathValue)
    expect(tenYears.difference).toBeGreaterThan(0)
  })

  it('keeps an existing portfolio in both paths so the reported result is a delta', () => {
    const result = calculateInvestmentContributionScenario({
      startingValue: 50_000,
      monthlyContribution: 600,
      currentMonthlyContribution: 500,
      annualReturnPercent: 7,
    }).find(({ years }) => years === 20)
    expect(result.projectedValue).toBeGreaterThan(result.currentPathValue)
    expect(result.difference).toBe(
      calculateProjectionDelta(result.projectedValue, result.currentPathValue),
    )
  })

  it('reports additional emergency-fund safety against the baseline path', () => {
    expect(
      calculateSafetyCoverageScenario({
        cash: 10_000,
        currentMonthlyCost: 2_000,
        simulatedMonthlyCost: 2_000,
        currentMonthlySavings: 500,
        simulatedMonthlySavings: 600,
      }),
    ).toMatchObject({
      baselineSafetyMonths: 7.91,
      scenarioSafetyMonths: 8.5,
      additionalSafetyMonths: 0.59,
      alreadyFunded: false,
    })
  })

  it('takes a monthly deficit out of the emergency fund, never below zero', () => {
    const input = {
      cash: 10_000,
      currentMonthlyCost: 2_500,
      simulatedMonthlyCost: 2_000,
      currentMonthlySavings: -500,
      simulatedMonthlySavings: 0,
      cashAnnualReturnPercent: 0,
      inflationAnnualPercent: 0,
    }
    expect(calculateSafetyCoverageScenario(input)).toMatchObject({
      baselineSafetyMonths: 1.6,
      scenarioSafetyMonths: 5,
      additionalSafetyMonths: 3.4,
    })
    expect(
      calculateSafetyCoverageScenario({ ...input, currentMonthlySavings: -2_000 }),
    ).toMatchObject({ baselineSafetyMonths: 0 })
  })

  it('moves allocations from unavailable options into Invest', () => {
    expect(
      normalizeStrategyForOptions({ cash: 20, invest: 60, debt: 20 }, { cash: false, debt: true }),
    ).toEqual({ cash: 0, invest: 80, debt: 20 })
  })

  it('normalizes a saved scenario configuration', () => {
    const config = normalizeWhatIfConfig({
      discretionaryReductionPercent: 25,
      activeScenarioId: 'custom',
      scenarios: [
        {
          id: 'custom',
          name: 'Custom',
          allocation: { cash: 10, invest: 70, debt: 20 },
          investmentMix: { stockMarket: { allocation: 100 } },
          assumptions: { stockMarket: { appreciationPercent: 6 } },
          selectedLiabilityId: 'mortgage-a',
        },
      ],
    })

    expect(config.scenarios[0]).not.toHaveProperty('selectedLiabilityId')
    expect(config).toMatchObject({
      activeScenarioId: 'custom',
      scenarios: [
        {
          allocation: { cash: 10, invest: 70, debt: 20 },
          investmentMix: { stockMarket: { allocation: 100 } },
          assumptions: { stockMarket: { appreciationPercent: 6 } },
        },
      ],
    })
  })

  describe('What If independence from Your Strategy returns', () => {
    const input = {
      monthlyContribution: 800,
      currentMonthlyContribution: 500,
      startingValue: 20_000,
    }

    it('keeps the central defaults and derives them from investmentTypeDefinitions', () => {
      expect(defaultInvestmentReturns).toEqual({
        stockMarket: 7,
        realEstate: 5,
        fixedIncome: 2.5,
        crypto: 8,
        businessEquity: 6,
        other: 4,
      })
      expect(Object.keys(defaultInvestmentReturns)).toEqual(
        investmentTypeDefinitions.map(({ id }) => id),
      )
    })

    it('simulates with the default Stock Market return, whatever a strategy configures', () => {
      const standard = calculateInvestmentContributionScenario(input)
      expect(standard).toEqual(
        calculateInvestmentContributionScenario({
          ...input,
          annualReturnPercent: defaultInvestmentReturns.stockMarket,
        }),
      )
      expect(
        calculateInvestmentContributionScenario({ ...input, annualReturnPercent: 9.5 }),
      ).not.toEqual(standard)
    })

    it('uses the centralized inflation default without any strategy, and keeps it unchanged', () => {
      expect(defaultInflationAnnualPercent).toBe(2)
      expect(defaultStrategyScenario.inflationAnnualPercent).toBe(defaultInflationAnnualPercent)
      expect(normalizeStrategyScenario({ id: 'new' }).inflationAnnualPercent).toBe(2)
      expect(
        normalizeStrategyScenario({ id: 'kept', inflationAnnualPercent: 3.5 })
          .inflationAnnualPercent,
      ).toBe(3.5)
      const input = {
        cash: 10_000,
        currentMonthlyCost: 2_000,
        simulatedMonthlyCost: 1_800,
        currentMonthlySavings: 500,
        simulatedMonthlySavings: 700,
        cashAnnualReturnPercent: 1,
      }
      expect(calculateSafetyCoverageScenario(input)).toEqual(
        calculateSafetyCoverageScenario({
          ...input,
          inflationAnnualPercent: defaultInflationAnnualPercent,
        }),
      )
      expect(calculateSafetyCoverageScenario({ ...input, inflationAnnualPercent: 6 })).not.toEqual(
        calculateSafetyCoverageScenario(input),
      )
    })

    it('keeps What If computations free of Your Strategy settings in both pages', () => {
      const block = (source, name) => {
        const start = source.indexOf(`const ${name} = computed(`)
        expect(start, name).toBeGreaterThan(-1)
        const end = source.indexOf('\nconst ', start + 1)
        return source.slice(start, end === -1 ? undefined : end)
      }
      const strategySettings = /activeScenario|useDynamicStrategy|inflationAnnualPercent/
      const whatIfPage = readFileSync('src/pages/WhatIfPage.vue', 'utf8')
      expect(whatIfPage).not.toMatch(/activeScenario|useDynamicStrategy/)
      const plan = readFileSync('src/pages/PlanPage.vue', 'utf8')
      for (const name of [
        'safetyImpact',
        'featuredInvestment',
        'whatIfDebtModel',
        'whatIfDebtPayoff',
      ]) {
        expect(block(plan, name)).not.toMatch(strategySettings)
      }
    })

    it('does not let the What If and Plan pages read strategy returns for the standard simulation', () => {
      for (const page of ['WhatIfPage', 'PlanPage']) {
        const source = readFileSync(`src/pages/${page}.vue`, 'utf8')
        expect(source).not.toMatch(/investmentReturns|investmentMix|annualReturnPercent:/)
      }
    })
  })

  describe('Your Strategy scenario, version 3', () => {
    const own = (extra) => normalizeStrategyScenario({ id: 's', ...extra })

    it('stores no assumption the user has not set', () => {
      const scenario = own({})
      expect(scenario.investmentMix).toEqual({ stockMarket: { allocation: 100 } })
      for (const field of ['assumptions', 'ordinaryIncomeGrowthPercent', 'realEstateValuation']) {
        expect(scenario).not.toHaveProperty(field)
      }
    })

    it('keeps the values of the user, zero included, and only the fields that apply', () => {
      expect(
        own({
          assumptions: {
            stockMarket: { appreciationPercent: 0, incomeTaxPercent: null, unknown: 1 },
            realEstate: { appreciationPercent: 2, grossYieldPercent: 5 },
            cash: { reinvestmentPercent: 40 },
            crypto: {},
          },
          ordinaryIncomeGrowthPercent: 0,
          realEstateValuation: 'scenario',
        }),
      ).toMatchObject({
        assumptions: {
          stockMarket: { appreciationPercent: 0 },
          realEstate: { appreciationPercent: 2 },
          cash: { reinvestmentPercent: 40 },
        },
        ordinaryIncomeGrowthPercent: 0,
        realEstateValuation: 'scenario',
      })
    })

    it.each([
      ['appreciationPercent', -100],
      ['grossYieldPercent', -1],
      ['incomeTaxPercent', 100],
      ['reinvestmentPercent', 101],
      ['appreciationPercent', 'x'],
    ])('identifies %s = %s instead of replacing it', (field, value) => {
      expect(() => own({ assumptions: { stockMarket: { [field]: value } } })).toThrow(
        `stockMarket.${field}`,
      )
    })

    it('identifies an income growth out of range', () => {
      expect(() => own({ ordinaryIncomeGrowthPercent: 60 })).toThrow('ordinaryIncomeGrowthPercent')
    })

    it('has none of the fields of version 2', () => {
      const scenario = own({
        investmentReturns: { stockMarket: 9 },
        returnSources: { stockMarket: 'model' },
        dividendTaxPercent: { stockMarket: 19 },
        cashAnnualReturnPercent: 2,
        cashTaxPercent: 19,
      })
      expect(Object.keys(scenario).sort()).toEqual(Object.keys(own({})).sort())
    })
  })
})
