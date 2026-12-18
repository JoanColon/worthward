import { describe, expect, it } from 'vitest'
import { projectRealEstate } from '../../../functions/shared/assets/real-estate-projection.js'
import { calculateRealEstateValuation } from '../../../functions/shared/assets/real-estate.js'
import { deterministicInvestmentGrowthFactor } from '../../../functions/shared/plan/strategy-simulation.js'

const baseModel = {
  purchasePrice: 100_000,
  purchaseDate: '2020-04-01',
  currentDate: '2026-11-01',
  annualAppreciationRate: 2.5,
  horizonMonths: 12,
}

describe('real estate projection', () => {
  it('starts on the purchase date, identifies now, and projects beyond it', () => {
    const projection = projectRealEstate(baseModel)

    expect(projection[0]).toMatchObject({
      date: '2020-04-01',
      isCurrent: false,
      propertyValue: 100_000,
    })
    expect(projection.find(({ isCurrent }) => isCurrent)?.date).toBe('2026-11-01')
    expect(projection.at(-1).date).toBe('2027-11-01')
  })

  it('appreciates the property every month instead of once per anniversary', () => {
    const projection = projectRealEstate({ ...baseModel, horizonMonths: 0 })
    const valueOn = (date) => projection.find((point) => point.date === date).propertyValue
    const monthly = 100_000 * Math.pow(1.025, 1 / 12)

    expect(valueOn('2020-04-01')).toBe(100_000)
    expect(valueOn('2020-05-01')).toBeCloseTo(monthly, 2)
    // Strictly increasing month after month, with no flat year between anniversaries.
    const values = projection.map(({ propertyValue }) => propertyValue)
    expect(values.every((value, index) => index === 0 || value > values[index - 1])).toBe(true)
    // Twelve months compound to exactly one year of the annual rate.
    expect(valueOn('2021-04-01')).toBe(102_500)
    expect(projection.at(-1).propertyValue).toBeCloseTo(100_000 * Math.pow(1.025, 79 / 12), 2)
  })

  it('values a property like the monthly growth path of the strategy at the same rate', () => {
    const model = {
      purchasePrice: 250_000,
      purchaseDate: '2024-01-15',
      annualAppreciationRate: 3.7,
    }
    const factor = deterministicInvestmentGrowthFactor('realEstate', { realEstate: 3.7 })
    for (const months of [1, 7, 12, 30, 240]) {
      const date = projectRealEstate({
        ...model,
        currentDate: '2024-01-15',
        horizonMonths: months,
      }).at(-1).date
      expect(calculateRealEstateValuation(model, date)).toBeCloseTo(
        model.purchasePrice * Math.pow(factor, months),
        2,
      )
    }
  })

  it('supports zero and negative appreciation', () => {
    expect(
      projectRealEstate({ ...baseModel, annualAppreciationRate: 0, horizonMonths: 0 }).at(-1)
        .propertyValue,
    ).toBe(100_000)
    expect(
      projectRealEstate({
        ...baseModel,
        purchaseDate: '2025-11-01',
        annualAppreciationRate: -10,
        horizonMonths: 0,
      }).at(-1).propertyValue,
    ).toBe(90_000)
  })

  it('uses historical, current, and future mortgage timeline balances', () => {
    const projection = projectRealEstate({
      ...baseModel,
      hasMortgage: true,
      horizonMonths: 2,
      mortgageTimeline: [
        { date: '2022-04-01', balance: 80_000 },
        { date: '2026-11-01', balance: 60_000 },
        { date: '2026-12-01', balance: 59_500 },
      ],
    })

    expect(projection[0].mortgageBalance).toBeNull()
    expect(projection[0].homeEquity).toBeNull()
    expect(projection.find(({ date }) => date === '2022-04-01').mortgageBalance).toBe(80_000)
    expect(projection.find(({ isCurrent }) => isCurrent).mortgageBalance).toBe(60_000)
    expect(projection.find(({ date }) => date === '2026-12-01').mortgageBalance).toBe(59_500)
  })

  it('does not add mortgage debt when no mortgage is linked', () => {
    const projection = projectRealEstate({ ...baseModel, horizonMonths: 1 })
    expect(projection.at(-1).homeEquity).toBe(projection.at(-1).propertyValue)
  })

  it('uses the persisted model appreciation bounds', () => {
    expect(() => projectRealEstate({ ...baseModel, annualAppreciationRate: 100.01 })).toThrow(
      'between -100% and 100%',
    )
  })
})
