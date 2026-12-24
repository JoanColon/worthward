import { describe, expect, it } from 'vitest'
import {
  calculateLiabilityProgress,
  calculateMilestoneProgress,
} from '@/domain/milestones/calculations'

describe('milestones', () => {
  it('uses the simplified net worth and freedom milestone sets', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ annualCost: 12_000 }),
      month: '10',
    })

    expect(
      progress.filter(({ family }) => family === 'netWorth').map(({ target }) => target),
    ).toEqual([0, 100_000, 250_000, 500_000, 1_000_000])
    expect(
      progress.filter(({ family }) => family === 'freedom').map(({ target }) => target),
    ).toEqual([5, 10, 15, 20, 25])
  })

  it('calculates safety, net worth and freedom from the current workspace totals', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({
        cash: 30_000,
        investments: 60_000,
        liabilities: { mortgage: 20_000 },
        annualCost: 12_000,
      }),
      month: '10',
    })

    expect(milestone(progress, 'safety_12_months')).toMatchObject({
      currentValue: 30,
      progress: 1,
      reached: true,
    })
    expect(milestone(progress, 'net_worth_100000')).toMatchObject({
      currentValue: 70_000,
      progress: 0.7,
      reached: false,
    })
    const freedom = milestone(progress, 'freedom_5_years')
    // Freedom reads gross Available Wealth: 30,000 + 60,000, with the 20,000 mortgage not subtracted
    // (Net Worth above still is net: 70,000).
    expect(freedom.currentValue).toBeCloseTo(90_000 / 12_000)
    expect(freedom).toMatchObject({ progress: 1, reached: true })
  })

  it('excludes a linked primary-home mortgage from investable wealth', () => {
    const current = financialYear({
      cash: 30_000,
      investments: 60_000,
      primaryHome: 500_000,
      annualCost: 12_000,
    })
    for (const month of Object.values(current.months)) {
      month.assets.categories.real_estate.subcategories.primary_home.items = {
        home: { total: 500_000, mortgageLiabilityId: 'primary-mortgage' },
      }
      month.liabilities.categories.mortgage = {
        subcategories: {
          mortgage: {
            total: 20_000,
            items: { 'primary-mortgage': { total: 20_000 } },
          },
        },
      }
    }
    const progress = calculateMilestoneProgress({
      financialYear: current,
      month: '10',
    })

    expect(milestone(progress, 'freedom_5_years').currentValue).toBe(7.5)
  })

  it('does not award coverage milestones when Cost of Life is zero', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ cash: 30_000, investments: 60_000, annualCost: 0 }),
      month: '10',
    })

    expect(milestone(progress, 'safety_1_month')).toMatchObject({
      currentValue: null,
      progress: 0,
      reached: false,
    })
    expect(milestone(progress, 'freedom_5_years')).toMatchObject({
      currentValue: null,
      progress: 0,
      reached: false,
    })
  })

  it('counts non-primary real estate toward freedom but excludes the primary home', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({
        investments: 12_000,
        rentalProperty: 48_000,
        primaryHome: 500_000,
        annualCost: 12_000,
      }),
      month: '10',
    })

    expect(milestone(progress, 'freedom_5_years')).toMatchObject({
      currentValue: 5,
      reached: true,
    })
    expect(milestone(progress, 'freedom_10_years')).toMatchObject({
      currentValue: 5,
      reached: false,
    })
  })

  it('revokes an achievement when the current data no longer reaches it', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ cash: 1_000, annualCost: 12_000 }),
      achievements: [{ milestoneId: 'safety_6_months' }],
      month: '10',
    })
    const safety = milestone(progress, 'safety_6_months')

    expect(safety.currentValue).toBe(1)
    expect(safety.progress).toBeCloseTo(1 / 6)
    expect(safety.reached).toBe(false)
    expect(safety.achieved).toBe(false)
  })

  it('distinguishes pending milestones from permanent achievements', () => {
    const qualifiedAt = new Date('2026-10-18T10:00:00Z')
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ cash: 6_000, annualCost: 12_000 }),
      achievements: [
        { milestoneId: 'safety_6_months', status: 'pending', qualifiedAt },
        { milestoneId: 'safety_3_months', status: 'achieved' },
      ],
      month: '10',
    })

    expect(milestone(progress, 'safety_6_months')).toMatchObject({
      pending: true,
      achieved: false,
      qualifiedAt,
    })
    expect(milestone(progress, 'safety_3_months')).toMatchObject({
      pending: false,
      achieved: true,
    })
  })

  it('only makes debt milestones relevant after a positive historical balance', () => {
    const history = financialYear({
      year: 2025,
      liabilities: { car_loan: 8_000, credit_card_debt: 2_000 },
    })
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ year: 2026 }),
      financialHistory: [history],
      month: '10',
    })

    expect(milestone(progress, 'debt_car_free')).toMatchObject({
      currentValue: 0,
      relevant: true,
      progress: 1,
      reached: true,
    })
    expect(milestone(progress, 'debt_consumer_free')).toMatchObject({
      relevant: true,
      reached: true,
    })
    expect(milestone(progress, 'debt_free')).toMatchObject({ relevant: true, reached: true })
    expect(milestone(progress, 'debt_mortgage_free')).toMatchObject({
      relevant: false,
      progress: 0,
      reached: false,
    })
  })

  it('does not treat a future projected debt as historical', () => {
    const projected = financialYear({ year: 2026 })
    projected.months['12'].liabilities.categories.mortgage = positionCategory('mortgage', 100_000)
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ year: 2026 }),
      financialHistory: [projected],
      month: '10',
    })

    expect(milestone(progress, 'debt_mortgage_free')).toMatchObject({
      relevant: false,
      reached: false,
    })
  })

  it('requires net worth to be greater than zero for positive net worth', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({}),
      month: '10',
    })

    expect(milestone(progress, 'net_worth_positive')).toMatchObject({
      currentValue: 0,
      progress: 0,
      reached: false,
    })
  })

  it('reports gradual debt progress from the highest historical balance', () => {
    const progress = calculateMilestoneProgress({
      financialYear: financialYear({ liabilities: { mortgage: 40_000 } }),
      financialHistory: [financialYear({ year: 2025, liabilities: { mortgage: 100_000 } })],
      month: '10',
    })

    expect(milestone(progress, 'debt_mortgage_free')).toMatchObject({
      currentValue: 40_000,
      progress: 0.6,
      reached: false,
      relevant: true,
    })
    expect(milestone(progress, 'debt_free')).toMatchObject({
      currentValue: 40_000,
      progress: 0.6,
      reached: false,
      relevant: true,
    })
  })

  it('uses each recorded original principal before falling back to the snapshot maximum', () => {
    const current = liabilityYear(2026, '10', {
      modeled: 60_000,
      unmodeled: 20_000,
    })
    const historical = liabilityYear(2025, '12', {
      modeled: 90_000,
      unmodeled: 30_000,
      repaid: 10_000,
    })

    const result = calculateLiabilityProgress({
      categoryIds: ['mortgage'],
      financialYear: current,
      history: [current, withPrincipal(historical, '12', 'modeled', 100_000)],
      month: '10',
    })

    expect(result).toEqual({
      currentValue: 80_000,
      startingValue: 140_000,
      progress: 60_000 / 140_000,
      reached: false,
      relevant: true,
    })
  })

  it('calculates milestone values for the selected member scope', () => {
    const financialYear = {
      id: '2026',
      year: 2026,
      months: {
        10: {
          assets: {
            categories: {
              cash: {
                subcategories: {
                  cash: { total: 1_000, memberValues: { alice: 400, bob: 600 } },
                },
              },
            },
          },
          liabilities: {
            categories: {
              mortgage: {
                subcategories: {
                  mortgage: { total: 300, memberValues: { alice: 100, bob: 200 } },
                },
              },
            },
          },
          income: { categories: {} },
          expenses: {
            categories: {
              other: {
                subcategories: {
                  expense: { effective: 100, memberValues: { alice: 40, bob: 60 } },
                },
              },
            },
          },
        },
      },
    }

    const progress = calculateMilestoneProgress({
      financialYear,
      month: '10',
      memberId: 'alice',
    })

    expect(milestone(progress, 'net_worth_positive')).toMatchObject({
      currentValue: 300,
      reached: true,
    })
    expect(milestone(progress, 'debt_mortgage_free')).toMatchObject({
      currentValue: 100,
    })
  })
})

function milestone(progress, id) {
  return progress.find((candidate) => candidate.id === id)
}

function financialYear({
  year = 2026,
  cash = 0,
  investments = 0,
  rentalProperty = 0,
  primaryHome = 0,
  liabilities = {},
  annualCost = 0,
} = {}) {
  const months = Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => {
      const month = String(index + 1).padStart(2, '0')
      return [
        month,
        {
          positionStatus: 'closed',
          assets: {
            categories: {
              ...(cash ? { cash: positionCategory('cash', cash) } : {}),
              ...(investments ? { investment: positionCategory('investment', investments) } : {}),
              ...(rentalProperty || primaryHome
                ? {
                    real_estate: {
                      subcategories: {
                        ...(rentalProperty ? { rental_property: { total: rentalProperty } } : {}),
                        ...(primaryHome ? { primary_home: { total: primaryHome } } : {}),
                      },
                    },
                  }
                : {}),
            },
          },
          liabilities: {
            categories: Object.fromEntries(
              Object.entries(liabilities).map(([categoryId, value]) => [
                categoryId,
                positionCategory(categoryId, value),
              ]),
            ),
          },
          income: { categories: {} },
          expenses: {
            categories: annualCost
              ? {
                  other: {
                    subcategories: {
                      expense: { effective: annualCost / 12 },
                    },
                  },
                }
              : {},
          },
        },
      ]
    }),
  )
  return { id: String(year), year, months }
}

function positionCategory(id, value) {
  return { subcategories: { [id]: { total: value } } }
}

function withPrincipal(financialYear, month, id, originalPrincipal, ownership = null) {
  const item =
    financialYear.months[month].liabilities.categories.mortgage.subcategories.mortgage.items[id]
  Object.assign(item, { originalPrincipal, ownership })
  return financialYear
}

function liabilityYear(year, month, balances) {
  return {
    id: String(year),
    year,
    months: {
      [month]: {
        assets: { categories: {} },
        liabilities: {
          categories: {
            mortgage: {
              subcategories: {
                mortgage: {
                  total: Object.values(balances).reduce((sum, value) => sum + value, 0),
                  items: Object.fromEntries(
                    Object.entries(balances).map(([id, value]) => [id, { total: value }]),
                  ),
                },
              },
            },
          },
        },
      },
    },
  }
}
