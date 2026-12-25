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
  resolveCashAnnualReturnPercent,
  normalizeInvestmentReturns,
  usesModelReturn,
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
          investmentReturns: { stockMarket: 6 },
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
          investmentReturns: { stockMarket: 6 },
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
      const customized = normalizeStrategyScenario({
        id: 'custom',
        investmentReturns: { stockMarket: 9.5 },
      })
      expect(customized.investmentReturns.stockMarket).toBe(9.5)
      expect(calculateInvestmentContributionScenario(input)).toEqual(standard)
      expect(
        calculateInvestmentContributionScenario({ ...input, annualReturnPercent: 9.5 }),
      ).not.toEqual(standard)
    })

    it('starts new strategies from the defaults and keeps configured returns', () => {
      expect(normalizeStrategyScenario({ id: 'new' }).investmentReturns).toEqual(
        defaultInvestmentReturns,
      )
      const kept = normalizeStrategyScenario({
        id: 'kept',
        investmentReturns: { stockMarket: 9.5, crypto: 12 },
      })
      expect(kept.investmentReturns).toMatchObject({ stockMarket: 9.5, crypto: 12, realEstate: 5 })
    })

    it('follows the financial model for real estate unless the scenario chooses its own return', () => {
      const automatic = normalizeStrategyScenario({ id: 'automatic' })
      expect(automatic).not.toHaveProperty('returnSources')
      expect(usesModelReturn(automatic, 'realEstate')).toBe(true)

      const own = normalizeStrategyScenario({
        id: 'own',
        returnSources: { realEstate: 'scenario' },
      })
      expect(own.returnSources).toEqual({ realEstate: 'scenario' })
      expect(usesModelReturn(own, 'realEstate')).toBe(false)

      // Anything else is dropped: only a real choice of the scenario is stored.
      const invalid = normalizeStrategyScenario({
        id: 'invalid',
        returnSources: { realEstate: 'model', crypto: 'scenario', stockMarket: 'x' },
      })
      expect(invalid).not.toHaveProperty('returnSources')
    })

    it('lets stock market and fixed income opt into the income of the financial model', () => {
      const own = normalizeStrategyScenario({
        id: 'income',
        returnSources: { stockMarket: 'model', fixedIncome: 'scenario', realEstate: 'scenario' },
      })
      // Only the choice that differs from each type's default is stored.
      expect(own.returnSources).toEqual({ stockMarket: 'model', realEstate: 'scenario' })
      expect(usesModelReturn(own, 'stockMarket')).toBe(true)
      expect(usesModelReturn(own, 'fixedIncome')).toBe(false)
      expect(usesModelReturn(normalizeStrategyScenario({ id: 'none' }), 'stockMarket')).toBe(false)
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
      const strategySettings =
        /activeScenario|selectedLiabilityId|effectiveCashAnnualReturnPercent|selectedDebtModel|inflationAnnualPercent/
      const whatIfPage = readFileSync('src/pages/WhatIfPage.vue', 'utf8')
      expect(whatIfPage).not.toMatch(
        /activeScenario|resolveCashAnnualReturnPercent|selectedLiabilityId/,
      )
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

  describe('investmentMix and investmentReturns contract', () => {
    const scenario = (extra) => ({
      id: 's',
      allocation: { cash: 0, invest: 100, debt: 0 },
      investmentMix: { stockMarket: { allocation: 60 }, crypto: { allocation: 40 } },
      ...extra,
    })

    it('never produces returns inside investmentMix', () => {
      const fresh = normalizeStrategyScenario({ id: 'new' })
      expect(fresh.investmentMix).toEqual({ stockMarket: { allocation: 100 } })
      const normalized = normalizeStrategyScenario(
        scenario({ investmentReturns: { stockMarket: 9, crypto: 12 } }),
      )
      expect(normalized.investmentMix).toEqual({
        stockMarket: { allocation: 60 },
        crypto: { allocation: 40 },
      })
    })

    it('lets explicit investmentReturns prevail over a contradictory legacy mix value', () => {
      const normalized = normalizeStrategyScenario(
        scenario({
          investmentMix: {
            stockMarket: { allocation: 60, annualReturnPercent: 7 },
            crypto: { allocation: 40, annualReturnPercent: 8 },
          },
          investmentReturns: { stockMarket: 9.5, crypto: 15 },
        }),
      )
      expect(normalized.investmentReturns).toMatchObject({ stockMarket: 9.5, crypto: 15 })
    })

    it('keeps zero returns and falls back to the default only when absent', () => {
      expect(
        normalizeStrategyScenario(scenario({ investmentReturns: { stockMarket: 0 } }))
          .investmentReturns.stockMarket,
      ).toBe(0)
      const fallback = normalizeStrategyScenario(scenario({})).investmentReturns
      expect(fallback.stockMarket).toBe(defaultInvestmentReturns.stockMarket)
      expect(fallback.crypto).toBe(8)
    })

    it('keeps the assumptions of each scenario independent', () => {
      const config = normalizeWhatIfConfig({
        activeScenarioId: 'a',
        scenarios: [
          scenario({ id: 'a', investmentReturns: { stockMarket: 4 } }),
          scenario({ id: 'b', investmentReturns: { stockMarket: 11 } }),
        ],
      })
      expect(
        config.scenarios.map(({ investmentReturns }) => investmentReturns.stockMarket),
      ).toEqual([4, 11])
    })
  })

  it('keeps cash overrides while leaving scenarios without one in automatic mode', () => {
    const configured = normalizeWhatIfConfig({
      activeScenarioId: 'cash-return',
      scenarios: [
        {
          id: 'cash-return',
          name: 'Cash return',
          allocation: { cash: 100, invest: 0, debt: 0 },
          investmentMix: { stockMarket: { allocation: 100, annualReturnPercent: 7 } },
          cashAnnualReturnPercent: 2.5,
        },
      ],
    })
    expect(configured.scenarios[0].cashAnnualReturnPercent).toBe(2.5)
  })

  it('updates automatic Cash returns while preserving manual overrides', () => {
    expect(resolveCashAnnualReturnPercent({}, 2)).toBe(2)
    expect(resolveCashAnnualReturnPercent({}, -1.5)).toBe(-1.5)
    expect(resolveCashAnnualReturnPercent({ cashAnnualReturnPercent: 3 }, 2)).toBe(3)
    expect(resolveCashAnnualReturnPercent({ cashAnnualReturnPercent: 3 }, 4)).toBe(3)
  })

  it('keeps investment returns independent from the contribution allocation', () => {
    expect(normalizeInvestmentReturns({ crypto: 11 })).toMatchObject({
      stockMarket: defaultInvestmentReturns.stockMarket,
      crypto: 11,
      fixedIncome: 2.5,
    })
    // A return stored inside `investmentMix` is never read.
    const scenario = normalizeStrategyScenario({
      id: 's',
      investmentMix: { stockMarket: { allocation: 100, annualReturnPercent: 6 } },
    })
    expect(scenario.investmentReturns.stockMarket).toBe(defaultInvestmentReturns.stockMarket)
    expect(scenario.investmentMix).toEqual({ stockMarket: { allocation: 100 } })
  })
})
