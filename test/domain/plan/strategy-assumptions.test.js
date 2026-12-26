import { describe, expect, it } from 'vitest'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'

const resolve = (assumptions = {}, linked = {}, scenario = {}) =>
  resolveStrategyAssumptions({ scenario: { assumptions, ...scenario }, linked })
const dividends = { netYieldPercent: 2.25, reinvestmentPercent: 40, taxPercent: 25 }

describe('strategy assumptions', () => {
  it('estimates 7% appreciation without income for the stock market', () => {
    const { stockMarket } = resolve().classes
    expect(stockMarket).toMatchObject({
      appreciation: { value: 7, source: 'estimate' },
      grossYield: { value: 0, source: 'estimate' },
      incomeTax: { value: 0 },
      reinvestment: { value: 100 },
      grossTotalPercent: 7,
      netTotalPercent: 7,
    })
  })

  it('splits the estimate when the model has linked income: 7% is 4% plus 3%', () => {
    const { stockMarket } = resolve({}, { stockMarket: dividends }).classes
    expect(stockMarket.grossYield).toEqual({ value: 3, source: 'model' })
    expect(stockMarket.appreciation.value).toBe(4)
    expect(stockMarket.reinvestment).toEqual({ value: 40, source: 'model' })
    expect(stockMarket.netTotalPercent).toBe(6.25)
  })

  // The example of the approved change: 3% gross, 4% of appreciation, and the tax from 20% to 40%.
  it.each([
    [undefined, 2.4, 6.4],
    [40, 1.8, 5.8],
  ])('changes only the net yield with a tax of %s', (incomeTaxPercent, net, netTotal) => {
    const { stockMarket } = resolve(
      { stockMarket: { incomeTaxPercent } },
      { stockMarket: { netYieldPercent: 2.4, taxPercent: 20 } },
    ).classes
    expect(stockMarket.grossKnown).toBe(true)
    expect(stockMarket.grossYield.value).toBeCloseTo(3, 10)
    expect(stockMarket.appreciation.value).toBeCloseTo(4, 10)
    expect(stockMarket.grossTotalPercent).toBeCloseTo(7, 10)
    expect(stockMarket.netYieldPercent).toBeCloseTo(net, 10)
    expect(stockMarket.netTotalPercent).toBeCloseTo(netTotal, 10)
  })

  it('taxes only the income with a known gross when a class mixes both', () => {
    // 1.6% net is 2% gross at 20%; the other 0.8% is net and says nothing else.
    const linked = {
      stockMarket: { netYieldPercent: 2.4, taxPercent: 20, netOnlyYieldPercent: 0.8 },
    }
    const { stockMarket } = resolve({}, linked).classes
    expect(stockMarket.grossYield.value).toBeCloseTo(2.8, 10)
    expect(stockMarket.netYieldPercent).toBeCloseTo(2.4, 10)
    const taxed = resolve({ stockMarket: { incomeTaxPercent: 40 } }, linked).classes.stockMarket
    expect(taxed.netYieldPercent).toBeCloseTo(2 * 0.6 + 0.8, 10)
    expect(taxed.appreciation.value).toBe(stockMarket.appreciation.value)
  })

  it('taxes the gross yield the user sets', () => {
    const { crypto } = resolve({ crypto: { grossYieldPercent: 4, incomeTaxPercent: 20 } }).classes
    expect(crypto.netYieldPercent).toBeCloseTo(3.2, 10)
    expect(crypto.appreciation.value).toBe(4)
  })

  it('assumes no gross for net income: 25% only lowers the suggested appreciation', () => {
    const linked = { stockMarket: { netYieldPercent: 2.4, taxPercent: null } }
    for (const own of [{}, { stockMarket: { incomeTaxPercent: 40 } }]) {
      const { stockMarket } = resolve(own, linked).classes
      expect(stockMarket.grossKnown).toBe(false)
      expect(stockMarket.grossYield).toEqual({ value: 2.4, source: 'model' })
      expect(stockMarket.netYieldPercent).toBe(2.4)
      expect(stockMarket.appreciation.value).toBeCloseTo(3.8, 10)
      expect(stockMarket.netTotalPercent).toBeCloseTo(6.2, 10)
    }
    const own = resolve({ stockMarket: { appreciationPercent: 4 } }, linked).classes.stockMarket
    expect(own.netTotalPercent).toBeCloseTo(6.4, 10)
  })

  it('never suggests a negative appreciation, but keeps the one the user sets', () => {
    const linked = { stockMarket: { netYieldPercent: 9, taxPercent: 0 } }
    expect(resolve({}, linked).classes.stockMarket.appreciation.value).toBe(0)
    expect(
      resolve({ stockMarket: { appreciationPercent: -3 } }, linked).classes.stockMarket
        .appreciation,
    ).toEqual({ value: -3, source: 'user' })
  })

  it('takes the rent out of the suggested appreciation of real estate, which has no yield', () => {
    const { realEstate } = resolve({}, { realEstate: { rentYieldPercent: 3 } }).classes
    expect(realEstate.appreciation.value).toBe(2)
    expect(realEstate.netYieldPercent).toBe(0)
  })

  it('taxes only the part of the Cash return that is not already net', () => {
    const { cash } = resolve(
      { cash: { incomeTaxPercent: 20 } },
      { cash: { linkedNetYieldPercent: 0.8, modelYieldPercent: 1 } },
    )
    expect(cash.netYieldPercent).toBeCloseTo(1.6, 10)
    expect(cash.grossYield.value).toBeCloseTo(1.8, 10)
    expect(cash.grossKnown).toBe(true)
  })

  it('makes ordinary income follow inflation unless the user sets its growth', () => {
    expect(resolve({}, {}, { inflationAnnualPercent: 3 }).ordinaryIncomeGrowth).toEqual({
      value: 3,
      source: 'estimate',
    })
    expect(resolve({}, {}, { ordinaryIncomeGrowthPercent: 0 }).ordinaryIncomeGrowth).toEqual({
      value: 0,
      source: 'user',
    })
  })
})
