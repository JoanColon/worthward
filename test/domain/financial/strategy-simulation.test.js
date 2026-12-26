import { describe, expect, it } from 'vitest'
import {
  buildStrategyStartingPosition,
  findLatestObservedPositionMonth,
  modeledRealEstateSeries,
} from '../../../functions/shared/plan/strategy-simulation.js'

describe('strategy starting position', () => {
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

  it('values the modeled properties from their observed value, and none without a model', () => {
    const model = { schemaVersion: 2, purchasePrice: 200_000, purchaseDate: '2026-01-01' }
    const asset = {
      id: 'flat',
      currentValue: 200_000,
      model: { ...model, annualAppreciationRate: 3 },
    }
    expect(modeledRealEstateSeries({ assets: [], asOfDate: '2026-01-01', months: 3 })).toBeNull()
    const series = modeledRealEstateSeries({ assets: [asset], asOfDate: '2026-01-01', months: 12 })
    expect(series).toHaveLength(13)
    expect(series[0]).toBe(200_000)
    expect(series[12]).toBeCloseTo(206_000, 0)
  })
})
