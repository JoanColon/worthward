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

  it('keeps the net income as the anchor when only the tax changes', () => {
    const { stockMarket } = resolve(
      { stockMarket: { incomeTaxPercent: 10 } },
      { stockMarket: dividends },
    ).classes
    expect(stockMarket.netYieldPercent).toBe(2.25)
    expect(stockMarket.grossYield.value).toBeCloseTo(2.5, 10)
  })

  it('taxes the gross yield the user sets', () => {
    const { crypto } = resolve({ crypto: { grossYieldPercent: 4, incomeTaxPercent: 20 } }).classes
    expect(crypto.netYieldPercent).toBeCloseTo(3.2, 10)
    expect(crypto.appreciation.value).toBe(4)
  })

  it('assumes 25% of tax for linked income that does not report it, and accepts 0%', () => {
    const linked = { fixedIncome: { netYieldPercent: 1.5 } }
    expect(resolve({}, linked).classes.fixedIncome.incomeTax).toEqual({
      value: 25,
      source: 'estimate',
    })
    const own = resolve({ fixedIncome: { incomeTaxPercent: 0 } }, linked).classes.fixedIncome
    expect(own.incomeTax).toEqual({ value: 0, source: 'user' })
    expect(own.grossYield.value).toBe(1.5)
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
    expect(cash.grossYield.value).toBeCloseTo(2, 10)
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
