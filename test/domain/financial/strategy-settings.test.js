import { describe, expect, it } from 'vitest'
import {
  addInvestmentType,
  adjustAllocation,
  removeInvestmentType,
  restoreInvestmentDefaults,
  setAllocation,
  setInvestmentMixAllocation,
  setReturnSource,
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

  it('stores only the choice of using the scenario return, and never mutates its input', () => {
    const none = Object.freeze({})
    const own = setReturnSource(none, 'realEstate', false)
    expect(own).toEqual({ realEstate: 'scenario' })
    expect(setReturnSource(own, 'realEstate', true)).toEqual({})
    expect(setReturnSource(undefined, 'realEstate', true)).toEqual({})
    expect(setReturnSource(own, 'cash', false)).toEqual({
      realEstate: 'scenario',
      cash: 'scenario',
    })
  })

  it('stores the model choice of stock market and fixed income, not their default', () => {
    expect(setReturnSource(undefined, 'stockMarket', true)).toEqual({ stockMarket: 'model' })
    expect(setReturnSource({ stockMarket: 'model' }, 'stockMarket', false)).toEqual({})
    const restored = restoreInvestmentDefaults(
      {
        investmentReturns: {},
        investmentVolatilities: {},
        returnSources: { stockMarket: 'model' },
      },
      'stockMarket',
    )
    expect(restored.returnSources).toEqual({})
  })

  it('restores the expected return and volatility of one type, and the model as its source', () => {
    const scenario = {
      investmentReturns: { fixedIncome: 1, realEstate: 9, stockMarket: 12 },
      investmentVolatilities: { fixedIncome: 20, realEstate: 40, stockMarket: 30 },
      returnSources: { realEstate: 'scenario' },
    }
    const fixed = restoreInvestmentDefaults(scenario, 'fixedIncome')
    expect(fixed.investmentReturns).toEqual({ fixedIncome: 2.5, realEstate: 9, stockMarket: 12 })
    expect(fixed.investmentVolatilities).toEqual({
      fixedIncome: 6,
      realEstate: 40,
      stockMarket: 30,
    })
    // Without a model to follow, the source is left alone.
    expect(fixed).not.toHaveProperty('returnSources')

    const property = restoreInvestmentDefaults(scenario, 'realEstate', { hasModelReturn: true })
    expect(property.investmentReturns.realEstate).toBe(5)
    expect(property.investmentVolatilities.realEstate).toBe(15)
    expect(property.returnSources).toEqual({})
    // The input is never mutated.
    expect(scenario.returnSources).toEqual({ realEstate: 'scenario' })
  })
})
