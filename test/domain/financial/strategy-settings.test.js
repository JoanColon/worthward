import { describe, expect, it } from 'vitest'
import {
  addInvestmentType,
  adjustAllocation,
  removeInvestmentType,
  setAllocation,
  setInvestmentMixAllocation,
} from '../../../src/domain/financial/strategy-settings.js'

const total = (values) => Object.values(values).reduce((sum, value) => sum + value, 0)
const mixTotal = (mix) => Object.values(mix).reduce((sum, { allocation }) => sum + allocation, 0)

describe('Your Strategy settings edits', () => {
  const allocation = { cash: 10, invest: 65, debt: 25 }

  it('keeps the monthly split at 100 and does not mutate its input', () => {
    const next = setAllocation(allocation, 'cash', 40)
    expect(next).toEqual({ cash: 40, invest: 35, debt: 25 })
    expect(total(next)).toBe(100)
    expect(allocation).toEqual({ cash: 10, invest: 65, debt: 25 })
  })

  it('funds extra investments from cash first, then debt', () => {
    expect(adjustAllocation(allocation, 'invest', 20)).toEqual({ cash: 0, invest: 85, debt: 15 })
  })

  it('clamps out-of-range values', () => {
    expect(setAllocation(allocation, 'debt', 500)).toEqual({ cash: 10, invest: 0, debt: 90 })
    expect(setAllocation(allocation, 'cash', -5)).toEqual({ cash: 0, invest: 75, debt: 25 })
  })

  it('redistributes the investment mix without breaking its total', () => {
    const mix = { stockMarket: { allocation: 70 }, realEstate: { allocation: 30 } }
    const next = setInvestmentMixAllocation(mix, 'realEstate', 50)
    expect(next).toEqual({ stockMarket: { allocation: 50 }, realEstate: { allocation: 50 } })
    expect(mixTotal(next)).toBe(100)
    expect(mix.realEstate.allocation).toBe(30)
  })

  it('adds and removes asset types keeping 100 points', () => {
    const mix = { stockMarket: { allocation: 100 } }
    const added = addInvestmentType(mix, 'crypto')
    expect(added).toEqual({ stockMarket: { allocation: 90 }, crypto: { allocation: 10 } })
    expect(removeInvestmentType(added, 'crypto')).toEqual({ stockMarket: { allocation: 100 } })
    expect(removeInvestmentType(mix, 'stockMarket')).toBeNull()
  })
})

describe('clampInvestmentVolatility', () => {
  it.each([
    [-3, 0],
    [0, 0],
    [18.5, 18.5],
    [200, 200],
    [260, 200],
    [NaN, 0],
  ])('clamps %s to %s', async (value, expected) => {
    const { clampInvestmentVolatility } =
      await import('../../../src/domain/financial/strategy-settings.js')
    expect(clampInvestmentVolatility(value)).toBe(expected)
  })
})
