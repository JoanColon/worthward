import { describe, expect, it } from 'vitest'
import {
  addInvestmentType,
  adjustAllocation,
  initialGrossYield,
  netTotalField,
  percentInRange,
  removeInvestmentType,
  setAllocation,
  setAssumptions,
  setInvestmentMixAllocation,
} from '../../../src/domain/financial/strategy-settings.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'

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

describe('Net total return of the Basic view', () => {
  const linked = {
    stockMarket: { netYieldPercent: 2.4, taxPercent: 20, reinvestmentPercent: 60 },
    cash: { modelYieldPercent: 2 },
  }
  const resolve = (type, assumptions = {}, model = linked) => {
    const all = resolveStrategyAssumptions({ scenario: { assumptions }, linked: model })
    return type === 'cash' ? all.cash : all.classes[type]
  }
  const edit = (type, total, assumptions = {}, model = linked) =>
    setAssumptions(
      assumptions,
      type,
      netTotalField(type, resolve(type, assumptions, model)).changes(total),
    )

  it('sets the appreciation of an investment and keeps its linked yield', () => {
    const own = edit('stockMarket', 8)
    expect(own).toEqual({ stockMarket: { appreciationPercent: 5.6 } })
    const next = resolve('stockMarket', own)
    expect(next.netTotalPercent).toBeCloseTo(8, 10)
    expect(next.grossYield.value).toBeCloseTo(3, 10)
    expect(next.grossYield.source).toBe('model')
    expect(netTotalField('stockMarket', next).source).toBe('user')
  })

  it('keeps the values of the Advanced view when editing and when restoring', () => {
    const own = { fixedIncome: { grossYieldPercent: 2, incomeTaxPercent: 19 } }
    const edited = edit('fixedIncome', 4, own)
    expect(edited.fixedIncome).toEqual({ ...own.fixedIncome, appreciationPercent: 2.38 })
    const { field } = netTotalField('fixedIncome', resolve('fixedIncome', edited))
    expect(setAssumptions(edited, 'fixedIncome', { [field]: null })).toEqual(own)
  })

  it('sets the interest of Cash, and keeps its loss', () => {
    expect(edit('cash', 3)).toEqual({ cash: { grossYieldPercent: 3 } })
    const taxed = { cash: { incomeTaxPercent: 20 } }
    expect(edit('cash', 2, taxed).cash).toEqual({ incomeTaxPercent: 20, grossYieldPercent: 2.5 })
    const losing = { cash: { appreciationPercent: -1 } }
    expect(edit('cash', 1, losing).cash).toEqual({ appreciationPercent: -1, grossYieldPercent: 2 })
    expect(netTotalField('cash', resolve('cash', losing)).range).toEqual([-1, 99])
  })

  it('only accepts totals whose component is in range', () => {
    const { range } = netTotalField('stockMarket', resolve('stockMarket'))
    expect(range).toEqual([-96, 100])
  })

  it('names the source of a total that comes only from income', () => {
    const model = { stockMarket: { netYieldPercent: 9, taxPercent: 0 } }
    const field = netTotalField('stockMarket', resolve('stockMarket', {}, model))
    expect([field.value, field.source]).toEqual([9, 'model'])
    expect(netTotalField('stockMarket', resolve('stockMarket')).source).toBe('estimate')
  })
})

describe('Configuring the gross yield of a net income', () => {
  it('starts from values that change no figure', () => {
    const linked = { stockMarket: { netYieldPercent: 2.4 } }
    const before = resolveStrategyAssumptions({ linked }).classes.stockMarket
    const own = initialGrossYield(before)
    expect(own).toEqual({ grossYieldPercent: 3.2, incomeTaxPercent: 25 })
    const scenario = { assumptions: { stockMarket: own } }
    const after = resolveStrategyAssumptions({ scenario, linked }).classes.stockMarket
    expect(after.grossKnown).toBe(true)
    expect(after.netYieldPercent).toBeCloseTo(before.netYieldPercent, 10)
    expect(after.appreciation.value).toBeCloseTo(before.appreciation.value, 10)
  })
})
