import { describe, expect, it } from 'vitest'
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
import {
  calculateInflationAdjustedCoverage,
  calculateProjectedNetInvestableWealth,
  findCoverageTargetMonth,
  findLatestObservedPositionMonth,
  projectFreedomLiabilityReductions,
  projectStrategyAssetPath,
  resolveStrategyPathInputs,
  simulateAllocationStrategy,
  walkStrategyAssetPath,
  calculateStrategyNetWorthProjection,
  buildStrategyStartingPosition,
  modeledRealEstateSeries,
} from '../../../functions/shared/plan/strategy-simulation.js'

describe('strategy simulation', () => {
  describe('Freedom liabilities', () => {
    const debt = (id, balance, monthlyPayment) => ({
      id,
      balance,
      annualInterestRate: 0,
      monthlyPayment,
    })
    const plan = (debts, monthlyExtraPayment = 0) =>
      buildDebtPayoffPlan({ debts, monthlyExtraPayment, months: 24 })
    const project = (debtPlan, options) =>
      projectFreedomLiabilityReductions({ debtPlan, months: 24, ...options })

    it('keeps a projection without counted liabilities exactly as before', () => {
      const reductions = project(plan([]))
      expect(reductions).toHaveLength(25)
      expect(reductions.every((value) => value === 0)).toBe(true)
      expect(project(null).every((value) => value === 0)).toBe(true)
    })

    it('reduces a debt by its own schedule', () => {
      const reductions = project(plan([debt('loan', 12_000, 1_000)]))
      expect(reductions[0]).toBe(0)
      expect(reductions[6]).toBe(6_000)
      expect(reductions[12]).toBe(12_000)
      expect(reductions[24]).toBe(12_000)
    })

    it('adds the extra payment to the debt the plan repays first', () => {
      const reductions = project(plan([debt('loan', 12_000, 1_000)], 1_000))
      expect(reductions[6]).toBe(12_000)
    })

    it('adds up every debt of the plan, as the extra payment moves from one to the next', () => {
      const reductions = project(plan([debt('a', 1_000, 100), debt('b', 3_000, 100)], 400))
      expect(reductions[1]).toBe(600)
      expect(reductions[2]).toBe(1_200)
      expect(reductions[24]).toBe(4_000)
    })

    it('leaves out the debts that Freedom does not count', () => {
      const debtPlan = plan([debt('home', 12_000, 1_000), debt('car', 6_000, 500)], 1_000)
      const counted = project(debtPlan, { include: (id) => id !== 'home' })
      expect(counted[24]).toBe(6_000)
      expect(project(debtPlan)[24]).toBe(18_000)
    })

    it('adds the repaid principal to projected net investable wealth', () => {
      expect(
        calculateProjectedNetInvestableWealth({
          currentNetInvestableWealth: 10_000,
          currentGrossInvestableWealth: 30_000,
          projectedGrossInvestableWealth: 30_000,
          liabilityReduction: 4_000,
        }),
      ).toBe(14_000)
    })

    it('moves the Freedom month earlier when counted liabilities are repaid', () => {
      const input = {
        currentNetInvestableWealth: 20_000,
        currentGrossInvestableWealth: 30_000,
        currentPeriodCost: 12_000,
        annualInflationPercent: 0,
        target: 3,
        monthlyPoints: [0, 6, 12].map((month) => ({ month, cash: 30_000, investableValue: 0 })),
      }
      expect(findCoverageTargetMonth(input)).toBeNull()
      // 2.000 repaid per month: 32.000 at month 6 (2,7 years), 44.000 at month 12 (3,7 years).
      const reductions = Array.from({ length: 13 }, (_, month) => month * 2_000)
      expect(findCoverageTargetMonth({ ...input, liabilityReductions: reductions })).toBe(12)
    })
  })

  it('anchors projected Freedom wealth to the canonical current net investable wealth', () => {
    expect(
      calculateProjectedNetInvestableWealth({
        currentNetInvestableWealth: 260_000,
        currentGrossInvestableWealth: 300_000,
        projectedGrossInvestableWealth: 300_000,
      }),
    ).toBe(260_000)

    expect(
      calculateProjectedNetInvestableWealth({
        currentNetInvestableWealth: 260_000,
        currentGrossInvestableWealth: 300_000,
        projectedGrossInvestableWealth: 350_000,
      }),
    ).toBe(310_000)
  })

  it('finds Freedom at month zero, at an exact threshold, later, or not within the horizon', () => {
    const input = {
      currentNetInvestableWealth: 60_000,
      currentGrossInvestableWealth: 60_000,
      currentPeriodCost: 12_000,
      annualInflationPercent: 0,
      target: 5,
    }
    expect(
      findCoverageTargetMonth({
        ...input,
        monthlyPoints: [{ month: 0, cash: 10_000, investableValue: 50_000 }],
      }),
    ).toBe(0)
    expect(
      findCoverageTargetMonth({
        ...input,
        currentNetInvestableWealth: 48_000,
        currentGrossInvestableWealth: 48_000,
        monthlyPoints: [
          { month: 0, cash: 8_000, investableValue: 40_000 },
          { month: 12, cash: 8_000, investableValue: 52_000 },
        ],
      }),
    ).toBe(12)
    expect(
      findCoverageTargetMonth({
        ...input,
        currentNetInvestableWealth: 12_000,
        monthlyPoints: [{ month: 0, cash: 2_000, investableValue: 10_000 }],
      }),
    ).toBeNull()
  })

  it('does not project Freedom without Cost of Life and clamps negative investable wealth', () => {
    expect(
      findCoverageTargetMonth({
        monthlyPoints: [{ month: 0, cash: 100_000, investableValue: 100_000 }],
        currentNetInvestableWealth: 200_000,
        currentGrossInvestableWealth: 200_000,
        currentPeriodCost: 0,
        target: 5,
      }),
    ).toBeNull()
    expect(
      calculateProjectedNetInvestableWealth({
        currentNetInvestableWealth: -10_000,
        currentGrossInvestableWealth: 10_000,
        projectedGrossInvestableWealth: 5_000,
      }),
    ).toBe(0)
  })

  it('uses the same inflation-adjusted coverage calculation for months and years', () => {
    expect(
      calculateInflationAdjustedCoverage({
        projectedValue: 24_000,
        currentPeriodCost: 1_000,
        annualInflationPercent: 2,
        month: 120,
      }),
    ).toBe(19.69)

    expect(
      calculateInflationAdjustedCoverage({
        projectedValue: 240_000,
        currentPeriodCost: 12_000,
        annualInflationPercent: 2,
        month: 120,
      }),
    ).toBe(16.41)
  })
  it('uses the current month or latest available financial position', () => {
    const financialYear = { months: { '01': {}, '03': {} } }
    expect(findLatestObservedPositionMonth(financialYear, '03')).toBe('03')
    expect(findLatestObservedPositionMonth(financialYear, '05')).toBe('03')
  })

  it('maps current assets into investment types without treating the primary home as an investment', () => {
    const financialYear = {
      months: {
        '03': {
          assets: {
            categories: {
              cash: { subcategories: { savings_account: { total: 5_000 } } },
              investment: {
                subcategories: {
                  brokerage: { total: 10_000 },
                  bonds: { total: 2_000 },
                },
              },
              real_estate: {
                subcategories: {
                  primary_home: { total: 300_000 },
                  rental_property: { total: 80_000 },
                },
              },
            },
          },
        },
      },
    }

    expect(buildStrategyStartingPosition(financialYear, '03')).toMatchObject({
      cash: 5_000,
      investmentTotal: 92_000,
      investmentBalances: { stockMarket: 10_000, fixedIncome: 2_000, realEstate: 80_000 },
    })
  })

  it('scopes the starting position to one workspace member', () => {
    const financialYear = {
      months: {
        '03': {
          assets: {
            categories: {
              cash: {
                subcategories: {
                  savings_account: {
                    total: 5_000,
                    memberValues: { 'member-a': 2_000, 'member-b': 3_000 },
                  },
                },
              },
              investment: {
                subcategories: {
                  brokerage: {
                    total: 10_000,
                    memberValues: { 'member-a': 4_000, 'member-b': 6_000 },
                  },
                },
              },
            },
          },
        },
      },
    }

    expect(buildStrategyStartingPosition(financialYear, '03', 'member-a')).toMatchObject({
      cash: 2_000,
      investmentTotal: 4_000,
      investmentBalances: { stockMarket: 4_000 },
    })
  })

  it('projects Your Strategy with the personalized 9.5% instead of the 7% default', () => {
    const run = (stockMarket) =>
      simulateAllocationStrategy({
        startingPosition: { cash: 0, investmentBalances: { stockMarket: 10_000 } },
        scenario: {
          allocation: { cash: 0, invest: 100, debt: 0 },
          investmentMix: { stockMarket: { allocation: 100 } },
          investmentReturns: { stockMarket },
          horizonYears: 10,
        },
        simulatedMonthlySavings: 500,
        simulatedMonthlyCost: 2_000,
      }).strategy.finalValue
    expect(run(9.5)).toBeGreaterThan(run(7))
    expect(run(7)).toBe(run(7))
  })

  it('grows each held asset at its investmentReturns value, ignoring any return inside the mix', () => {
    const run = (investmentMix, investmentReturns) =>
      projectStrategyAssetPath({
        startingPosition: { cash: 0, investmentBalances: { stockMarket: 10_000 } },
        allocation: { cash: 0, invest: 100, debt: 0 },
        investmentMix,
        investmentReturns,
        horizonYears: 1,
      }).points.at(-1).investmentValue
    const plain = run({ stockMarket: { allocation: 100 } }, { stockMarket: 12 })
    const contradictory = run(
      { stockMarket: { allocation: 100, annualReturnPercent: 1 } },
      { stockMarket: 12 },
    )
    expect(contradictory).toBe(plain)
    expect(plain).toBeGreaterThan(run({ stockMarket: { allocation: 100 } }, { stockMarket: 0 }))
  })

  it('keeps the configured monthly cash contribution after reaching the emergency fund target', () => {
    const result = projectStrategyAssetPath({
      startingPosition: { cash: 1_000, investmentBalances: {} },
      allocation: { cash: 50, invest: 50, debt: 0 },
      investmentMix: { stockMarket: { allocation: 100 } },
      investmentReturns: { stockMarket: 0 },
      horizonYears: 1,
      cashTargetMonths: 3,
      monthlySavings: 1_000,
      monthlyCost: 500,
    })

    expect(result.cash).toBe(7_000)
    expect(result.cashTargetMonth).toBe(1)
    expect(result.cashContributions).toBe(6_000)
    expect(result.investmentContributions).toBe(6_000)
  })

  it('inflates the future safety target while retaining today’s target', () => {
    const result = projectStrategyAssetPath({
      startingPosition: { cash: 0, investmentBalances: {} },
      allocation: { cash: 100, invest: 0, debt: 0 },
      horizonYears: 10,
      cashTargetMonths: 12,
      monthlySavings: 100,
      monthlyCost: 1_000,
      inflationAnnualPercent: 2,
    })

    expect(result.cashContributions).toBe(12_000)
    expect(result.initialCashTarget).toBe(12_000)
    expect(result.cashTarget).toBe(14_627.93)
    expect(result.points.at(-1)).toMatchObject({
      annualCost: 12_000,
      inflationAdjustedAnnualCost: 14_627.93,
      cashTarget: 14_627.93,
      realCash: 9_844.18,
    })
    expect(result.monthlyPoints).toHaveLength(121)
    expect(result.monthlyPoints[1].month).toBe(1)
  })

  it('compounds the configured cash return on the balance and new contributions', () => {
    const result = projectStrategyAssetPath({
      startingPosition: { cash: 1_000, investmentBalances: {} },
      allocation: { cash: 100, invest: 0, debt: 0 },
      cashAnnualReturnPercent: 12,
      horizonYears: 1,
      monthlySavings: 100,
      monthlyCost: 0,
    })

    expect(result.cash).toBe(2_384.65)
    expect(result.cashContributions).toBe(1_200)
    expect(result.cashGrowth).toBe(184.65)
    expect(result.points.at(-1).cash).toBe(2_384.65)
  })

  it('separates Cash growth from Investment growth so each side reconciles', () => {
    const result = projectStrategyAssetPath({
      startingPosition: { cash: 5_000, investmentBalances: { stockMarket: 10_000 } },
      allocation: { cash: 40, invest: 60, debt: 0 },
      investmentMix: { stockMarket: { allocation: 100 } },
      investmentReturns: { stockMarket: 8 },
      cashAnnualReturnPercent: 3,
      horizonYears: 5,
      monthlySavings: 500,
      monthlyCost: 1_000,
    })

    expect(result.cashGrowth).toBeGreaterThan(0)
    expect(result.investmentGrowth).toBeGreaterThan(0)
    expect(result.cash).toBeCloseTo(5_000 + result.cashContributions + result.cashGrowth, 1)
    expect(result.investmentValue).toBeCloseTo(
      10_000 + result.investmentContributions + result.investmentGrowth,
      1,
    )
  })

  it('reports no investment growth when only Cash earns interest', () => {
    const result = projectStrategyAssetPath({
      startingPosition: { cash: 5_000, investmentBalances: { stockMarket: 10_000 } },
      allocation: { cash: 100, invest: 0, debt: 0 },
      investmentMix: { stockMarket: { allocation: 100 } },
      investmentReturns: { stockMarket: 0 },
      cashAnnualReturnPercent: 10,
      horizonYears: 2,
      monthlySavings: 300,
      monthlyCost: 1_000,
    })

    expect(result.cashGrowth).toBeGreaterThan(0)
    expect(result.investmentGrowth).toBe(0)
  })

  it('measures projected safety coverage against the same cost as the Cash target', () => {
    const debts = [{ id: 'loan', balance: 3_000, annualInterestRate: 0, monthlyPayment: 500 }]
    const result = simulateAllocationStrategy({
      startingPosition: { cash: 0, investmentBalances: {} },
      scenario: {
        allocation: { cash: 100, invest: 0, debt: 0 },
        freedDebtPayments: 'save',
        cashTargetMonths: 6,
        inflationAnnualPercent: 2,
        horizonYears: 5,
      },
      simulatedMonthlySavings: 400,
      simulatedSavingsCapacity: 400,
      simulatedMonthlyCost: 2_000,
      debts,
    })
    const last = result.monthlyCosts.at(-1)
    // Once the loan is repaid, its installment stops being Cost of Life.
    expect(last).toBe(1_500)
    // Cash equal to the target covers exactly the target months at that projected cost, and not
    // at today's higher cost.
    const coverage = (currentPeriodCost) =>
      calculateInflationAdjustedCoverage({
        projectedValue: result.strategy.cashTarget,
        currentPeriodCost,
        annualInflationPercent: 2,
        month: 60,
      })
    expect(coverage(last)).toBeCloseTo(6, 1)
    expect(coverage(2_000)).toBeLessThan(6)
  })

  describe('investment properties with a valuation model', () => {
    const property = (
      id,
      currentValue,
      annualAppreciationRate,
      subcategoryId = 'rental_property',
    ) => ({
      id,
      subcategoryId,
      currentValue,
      model: {
        schemaVersion: 2,
        purchasePrice: currentValue,
        purchaseDate: '2026-01-01',
        annualAppreciationRate,
      },
    })
    const run = ({ modeled = [], realEstate = 300_000, scenarioReturn = 8, years = 10 } = {}) =>
      simulateAllocationStrategy({
        startingPosition: {
          cash: 0,
          investmentBalances: { realEstate },
          modeledRealEstate: modeled,
        },
        asOfDate: '2026-01-01',
        scenario: {
          allocation: { cash: 0, invest: 100, debt: 0 },
          investmentMix: { realEstate: { allocation: 100 } },
          investmentReturns: { realEstate: scenarioReturn },
          horizonYears: years,
        },
        simulatedMonthlySavings: 0,
        simulatedMonthlyCost: 2_000,
      })
    const atHorizon = (result) => result.strategy.points.at(-1).investmentBalances.realEstate

    it('grows the modeled property by its own model and the rest by the scenario return', () => {
      const result = run({ modeled: [property('flat', 200_000, 3)] })
      expect(atHorizon(result)).toBeCloseTo(
        200_000 * Math.pow(1.03, 10) + 100_000 * Math.pow(1.08, 10),
        0,
      )
    })

    it('grows all Real estate by the scenario when the property has no model to follow', () => {
      expect(atHorizon(run())).toBeCloseTo(300_000 * Math.pow(1.08, 10), 0)
    })

    it('adds the exact value of every modeled property, not a blended rate', () => {
      const modeled = [property('a', 200_000, 2), property('b', 200_000, 6)]
      const result = run({ modeled, realEstate: 400_000, years: 20 })
      const exact = 200_000 * Math.pow(1.02, 20) + 200_000 * Math.pow(1.06, 20)
      expect(atHorizon(result)).toBeCloseTo(exact, 0)
      // A single blended 4% rate would be several percent lower.
      expect(exact / (400_000 * Math.pow(1.04, 20))).toBeGreaterThan(1.05)
    })

    it('shows the same value of the property in Investments, Freedom and Net Worth', () => {
      const modeled = [property('flat', 200_000, 3)]
      const result = run({ modeled })
      const point = result.strategy.points.at(-1)
      const { points } = calculateStrategyNetWorthProjection({
        currentNetWorth: 300_000,
        currentAssets: 300_000,
        currentLiabilities: 0,
        currentRealEstate: 300_000,
        strategy: result.strategy,
        realEstateAssets: modeled.map((asset) => ({ ...asset })),
        asOfDate: '2026-01-01',
      })
      const final = points.at(-1)
      expect(final.breakdown.realEstate).toBeCloseTo(point.investmentBalances.realEstate, 1)
      expect(point.investableValue).toBeCloseTo(point.investmentBalances.realEstate, 1)
      expect(final.value).toBeCloseTo(point.investmentValue, 1)
    })

    it('keeps modeling the properties that are not investments through Net Worth only', () => {
      const home = property('home', 400_000, 2, 'primary_home')
      const result = run({ realEstate: 0 })
      const { points } = calculateStrategyNetWorthProjection({
        currentNetWorth: 400_000,
        currentAssets: 400_000,
        currentLiabilities: 0,
        currentRealEstate: 400_000,
        strategy: result.strategy,
        realEstateAssets: [home],
        asOfDate: '2026-01-01',
      })
      expect(points.at(-1).breakdown.realEstate).toBeCloseTo(400_000 * Math.pow(1.02, 10), 0)
    })

    it('has no series without modeled properties and starts at the observed value', () => {
      expect(modeledRealEstateSeries({ assets: [], asOfDate: '2026-01-01', months: 3 })).toBeNull()
      const series = modeledRealEstateSeries({
        assets: [property('flat', 200_000, 3)],
        asOfDate: '2026-01-01',
        months: 12,
      })
      expect(series).toHaveLength(13)
      expect(series[0]).toBe(200_000)
      expect(series[12]).toBeCloseTo(206_000, 0)
    })
  })

  it('conserves the money: everything saved is allocated, and Cash reconciles, in every scenario', () => {
    const loans = [
      { id: 'a', balance: 12_000, annualInterestRate: 5, monthlyPayment: 400 },
      { id: 'b', balance: 3_000, annualInterestRate: 9, monthlyPayment: 150 },
    ]
    const allocations = [
      { cash: 100, invest: 0, debt: 0 },
      { cash: 20, invest: 60, debt: 20 },
      { cash: 0, invest: 0, debt: 100 },
      { cash: 33.3, invest: 33.3, debt: 33.4 },
    ]
    let scenarios = 0
    for (const debts of [[], loans.slice(0, 1), loans]) {
      for (const savings of [0, 250, 3_400]) {
        for (const allocation of allocations) {
          for (const freedDebtPayments of ['spend', 'save']) {
            for (const horizonYears of [3, 20]) {
              const inputs = resolveStrategyPathInputs({
                startingPosition: {
                  cash: 5_000,
                  investmentBalances: { stockMarket: 10_000, realEstate: 20_000 },
                },
                scenario: {
                  allocation,
                  freedDebtPayments,
                  investmentMix: {
                    stockMarket: { allocation: 70 },
                    realEstate: { allocation: 30 },
                  },
                  investmentReturns: { stockMarket: 7, realEstate: 5 },
                  cashAnnualReturnPercent: 2,
                  horizonYears,
                },
                simulatedMonthlySavings: savings,
                simulatedSavingsCapacity: savings,
                simulatedMonthlyCost: 2_500,
                debts,
              })
              const path = walkStrategyAssetPath(inputs)
              const freed = inputs.freedInstallments
              const released = freed
                ? (path.months - freed.fromMonth + 1) * freed.monthlySavings
                : 0
              const allocated =
                path.cashContributions + path.investmentContributions + path.debtContributions
              const label = JSON.stringify({
                debts: debts.length,
                savings,
                allocation,
                freedDebtPayments,
              })
              expect(allocated, label).toBeCloseTo(savings * path.months + Math.max(0, released), 4)
              expect(path.cash, label).toBeCloseTo(
                path.startingCash + path.cashContributions + path.cashGrowth,
                4,
              )
              expect(path.cash).toBeGreaterThanOrEqual(0)
              expect(Object.values(path.balances).every((value) => value >= 0)).toBe(true)
              scenarios += 1
            }
          }
        }
      }
    }
    expect(scenarios).toBe(144)
  })

  it('reduces the debts of the plan up to their balance', () => {
    const points = calculateStrategyNetWorthProjection({
      currentNetWorth: 5_000,
      strategy: {
        startingValue: 10_000,
        points: [
          { month: 0, value: 10_000 },
          { month: 12, value: 23_000 },
          { month: 24, value: 38_000 },
        ],
      },
      debtPlan: buildDebtPayoffPlan({
        debts: [{ id: 'car', balance: 8_000, annualInterestRate: 0, monthlyPayment: 500 }],
        months: 24,
      }),
    }).points

    expect(points).toEqual([
      { month: 0, value: 5_000 },
      { month: 12, value: 24_000 },
      { month: 24, value: 41_000 },
    ])
  })

  it('projects net worth from modeled property appreciation and mortgage amortization', () => {
    const points = calculateStrategyNetWorthProjection({
      currentNetWorth: 110_000,
      currentAssets: 160_000,
      currentLiabilities: 50_000,
      currentRealEstate: 100_000,
      strategy: {
        startingValue: 40_000,
        points: [
          {
            month: 0,
            cash: 10_000,
            investmentValue: 30_000,
            investmentBalances: { stockMarket: 30_000, realEstate: 0 },
            investmentContributionBalances: { stockMarket: 0, realEstate: 0 },
          },
          {
            month: 12,
            cash: 22_000,
            investmentValue: 42_000,
            investmentBalances: { stockMarket: 42_000, realEstate: 0 },
            investmentContributionBalances: { stockMarket: 12_000, realEstate: 0 },
          },
        ],
      },
      debtPlan: buildDebtPayoffPlan({
        debts: [{ id: 'home', balance: 50_000, annualInterestRate: 0, monthlyPayment: 1_000 }],
        monthlyExtraPayment: 500,
        months: 12,
      }),
      realEstateAssets: [
        {
          currentValue: 100_000,
          model: {
            schemaVersion: 2,
            purchasePrice: 100_000,
            purchaseDate: '2026-01-01',
            annualAppreciationRate: 10,
          },
        },
      ],
      asOfDate: '2026-01-01',
    }).points

    expect(points[0]).toEqual({
      month: 0,
      value: 110_000,
      breakdown: {
        cash: 10_000,
        investments: 30_000,
        realEstate: 100_000,
        otherAssets: 20_000,
        liabilities: -50_000,
      },
    })
    expect(points[1]).toEqual({
      month: 12,
      value: 162_000,
      breakdown: {
        cash: 22_000,
        investments: 42_000,
        realEstate: 110_000,
        otherAssets: 20_000,
        liabilities: -32_000,
      },
    })
  })

  it('reports incomplete mortgage projections instead of silently treating them as unchanged', () => {
    const result = calculateStrategyNetWorthProjection({
      currentAssets: 10_000,
      currentLiabilities: 5_000,
      strategy: {
        points: [
          {
            month: 0,
            cash: 10_000,
            investmentValue: 0,
            investmentBalances: {},
            investmentContributionBalances: {},
          },
        ],
      },
      debtPlan: buildDebtPayoffPlan({
        debts: [{ id: 'broken', balance: 5_000, annualInterestRate: 10, monthlyPayment: 1 }],
        months: 12,
      }),
      asOfDate: '2026-01-01',
    })

    expect(result.points).toHaveLength(1)
    expect(result.warnings).toEqual([expect.objectContaining({ type: 'mortgage', id: 'broken' })])
  })

  it('counts non-primary real estate toward freedom while keeping cash separate', () => {
    const result = projectStrategyAssetPath({
      startingPosition: {
        cash: 5_000,
        investmentBalances: { stockMarket: 10_000, realEstate: 80_000 },
      },
      allocation: { cash: 0, invest: 100, debt: 0 },
      investmentMix: {
        stockMarket: { allocation: 100 },
        realEstate: { allocation: 0 },
      },
      investmentReturns: { stockMarket: 0, realEstate: 0 },
      horizonYears: 1,
      monthlySavings: 1_000,
    })

    expect(result.points[0]).toMatchObject({
      value: 95_000,
      cash: 5_000,
      investmentValue: 90_000,
      investmentBalances: { stockMarket: 10_000, realEstate: 80_000 },
      investableValue: 90_000,
    })
    expect(result.points.at(-1)).toMatchObject({
      investmentBalances: { stockMarket: 22_000, realEstate: 80_000 },
      investableValue: 102_000,
    })
  })

  it('projects only the user-defined scenario from the current financial position', () => {
    const result = simulateAllocationStrategy({
      startingPosition: { cash: 0, investmentBalances: {} },
      scenario: {
        allocation: { cash: 0, invest: 100, debt: 0 },
        investmentMix: { stockMarket: { allocation: 100, annualReturnPercent: 7 } },
        horizonYears: 10,
        cashTargetMonths: 12,
      },
      simulatedMonthlySavings: 800,
      simulatedMonthlyCost: 2_000,
    })

    expect(result.strategy.finalValue).toBeGreaterThan(800 * 12 * 10)
    expect(result).not.toHaveProperty('currentPath')
    expect(result).not.toHaveProperty('difference')
  })

  it('applies a return assumption to a held asset with no contribution allocation', () => {
    const result = simulateAllocationStrategy({
      startingPosition: { cash: 0, investmentBalances: { crypto: 10_000 } },
      scenario: {
        allocation: { cash: 100, invest: 0, debt: 0 },
        investmentMix: { stockMarket: { allocation: 100, annualReturnPercent: 7 } },
        investmentReturns: { crypto: 0 },
        horizonYears: 1,
      },
    })

    expect(result.strategy.points.at(-1).investmentBalances.crypto).toBe(10_000)
  })
})
