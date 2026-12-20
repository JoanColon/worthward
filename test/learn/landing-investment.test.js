import { describe, expect, it } from 'vitest'
import {
  compareBondAndStock,
  priceFixedCouponBond,
} from '../../functions/shared/assets/securities.js'
import {
  EQUAL_RETURN,
  PRICING_FIELDS,
  comparisonFields,
  runComparison,
  runPricing,
} from '../../landing/src/learn/investmentSimulator.js'
import { buildLineChart, defaultValues } from '../../landing/src/learn/simulator.js'

const comparison = (overrides) => ({ ...defaultValues(comparisonFields()), ...overrides })
const pricing = (overrides) => ({ ...defaultValues(PRICING_FIELDS), ...overrides })
const size = { width: 320, height: 280 }
const total = (result, column) => result.breakdown.reduce((sum, r) => sum + r.values[column], 0)

describe('public stocks vs bonds simulator', () => {
  it('matches the shared engine with the app defaults', () => {
    const result = runComparison(comparison())
    const engine = compareBondAndStock({
      ...comparison(),
      reinvestCoupons: false,
      reinvestDividends: false,
    })
    expect(result.bond).toEqual(engine.bond)
    expect(result.stock).toEqual(engine.stock)
    expect(result.bond.finalValue).toBe(18_000)
    expect(Math.round(result.stock.finalValue)).toBe(36_453)
  })

  it('reinvests coupons and dividends independently', () => {
    const none = runComparison(comparison())
    const coupons = runComparison(comparison(), {
      reinvestCoupons: true,
      reinvestDividends: false,
    })
    expect(coupons.bond.finalValue).toBeGreaterThan(none.bond.finalValue)
    expect(coupons.stock.finalValue).toBe(none.stock.finalValue)
  })

  it('reaches equal values with the preset, keeping capital and horizon', () => {
    const result = runComparison(
      comparison({ ...EQUAL_RETURN.values, initialInvestment: 5000, years: 7 }),
      EQUAL_RETURN.reinvestment,
    )
    expect(result.equal).toBe(true)
    expect(result.bond.finalValue).toBeCloseTo(5000 * 1.05 ** 7, 8)
  })

  it('adds up every column, including losses and zero rates', () => {
    for (const values of [
      comparison(),
      comparison({ sharePriceGrowth: -25, years: 40 }),
      comparison({ couponRate: 0, sharePriceGrowth: 0, dividendYield: 0 }),
      comparison({ initialInvestment: 100_000, sharePriceGrowth: 25, years: 40 }),
    ]) {
      const result = runComparison(values, { reinvestCoupons: true, reinvestDividends: true })
      expect(total(result, 0) / result.bond.finalValue).toBeCloseTo(1, 10)
      expect(total(result, 1) / result.stock.finalValue).toBeCloseTo(1, 10)
      const chart = buildLineChart(result.series, size)
      expect(chart.paths.map((p) => p.d).join('')).not.toMatch(/NaN|Infinity/)
    }
  })
})

describe('public bond price simulator', () => {
  it('matches the shared price and reads premium, discount and par', () => {
    const result = runPricing(pricing())
    expect(result.marketPrice).toBe(priceFixedCouponBond(pricing()).marketPrice)
    expect(result.marketPrice).toBeCloseTo(8527.98, 2)
    expect(result.position).toBe('discount')
    expect(runPricing(pricing({ marketYield: 2 })).position).toBe('premium')
    expect(runPricing(pricing({ marketYield: 4 })).position).toBe('par')
    expect(runPricing(pricing({ marketYield: 0 })).marketPrice).toBe(14_000)
  })

  it('moves more with a longer term and keeps the selected yield on the curve', () => {
    expect(runPricing(pricing({ years: 30 })).priceDifference).toBeLessThan(
      runPricing(pricing({ years: 1 })).priceDifference,
    )
    const result = runPricing(pricing({ marketYield: 15 }))
    expect(result.maximumYield).toBe(22.5)
    const chart = buildLineChart([{ points: result.curve.map((p) => [p.yield, p.value]) }], size, {
      marker: [15, result.marketPrice],
    })
    expect(chart.marker.x).toBeGreaterThan(chart.frame.left)
    expect(chart.marker.x).toBeLessThan(chart.frame.right)
  })
})
