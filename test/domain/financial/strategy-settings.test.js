import { describe, expect, it } from 'vitest'
import {
  addInvestmentType,
  adjustAllocation,
  percentInRange,
  removeInvestmentType,
  setAllocation,
  setAssumptions,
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

describe('Your Strategy assumption edits', () => {
  it('rejects what is not a number or is out of range instead of clamping it', () => {
    const parse = percentInRange([-99, 100])
    expect([parse('-99'), parse(0), parse('4.5')]).toEqual([-99, 0, 4.5])
    expect([parse(''), parse(null), parse('x'), parse(-100), parse(100.1)]).toEqual(
      Array(5).fill(null),
    )
  })

  it('sets a value, and removes it to follow the model or the estimate again', () => {
    const none = undefined
    const own = setAssumptions(none, 'stockMarket', { incomeTaxPercent: 0 })
    expect(own).toEqual({ stockMarket: { incomeTaxPercent: 0 } })
    const both = setAssumptions(Object.freeze(own), 'stockMarket', { appreciationPercent: 5 })
    expect(both).toEqual({ stockMarket: { incomeTaxPercent: 0, appreciationPercent: 5 } })
    expect(setAssumptions(both, 'stockMarket', { incomeTaxPercent: null })).toEqual({
      stockMarket: { appreciationPercent: 5 },
    })
    expect(setAssumptions(own, 'stockMarket', { incomeTaxPercent: null })).toEqual({})
  })
})
