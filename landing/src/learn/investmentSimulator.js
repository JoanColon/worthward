/**
 * UI adapter for the investing articles. Returns and prices come exclusively from the shared
 * engine; this module only chooses inputs and arranges results.
 */
import {
  bondYieldCurve,
  compareBondAndStock,
  priceFixedCouponBond,
} from '../../../functions/shared/assets/securities.js'

const amountField = (key, label, value) => ({
  key,
  label,
  value,
  min: 1000,
  max: 100_000,
  sliderStep: 500,
  inputStep: 'any',
  unit: '',
})
const rateField = (key, label, value, extra) => ({
  key,
  label,
  value,
  min: 0,
  max: 15,
  sliderStep: 0.1,
  inputStep: 'any',
  unit: '%',
  ...extra,
})
const yearsField = (label, value, max) => ({
  key: 'years',
  label,
  value,
  min: 1,
  max,
  sliderStep: 1,
  inputStep: 1,
  unit: 'years',
  integer: true,
})

/** The coupon reinvestment rate only applies, and only shows, when coupons are reinvested. */
export function comparisonFields({ reinvestCoupons = false } = {}) {
  return [
    amountField('initialInvestment', 'Initial investment', 10_000),
    yearsField('Investment horizon', 20, 40),
    rateField('couponRate', 'Annual coupon', 4, { heading: 'Bond assumptions' }),
    rateField('couponReinvestmentRate', 'Coupon reinvestment rate', 4, {
      hidden: !reinvestCoupons,
    }),
    rateField('sharePriceGrowth', 'Share price growth', 5, {
      heading: 'Stock assumptions',
      min: -25,
      max: 25,
    }),
    rateField('dividendYield', 'Dividend yield', 3),
  ]
}

export const DEFAULT_REINVESTMENT = Object.freeze({
  reinvestCoupons: false,
  reinvestDividends: false,
})

/** Both sides compound at 5%; capital and horizon are left as the reader chose them. */
export const EQUAL_RETURN = Object.freeze({
  values: {
    couponRate: 5,
    couponReinvestmentRate: 5,
    sharePriceGrowth: 5,
    dividendYield: 0,
  },
  reinvestment: { reinvestCoupons: true, reinvestDividends: false },
})

export function runComparison(values, reinvestment = DEFAULT_REINVESTMENT) {
  const { bond, stock } = compareBondAndStock({ ...values, ...reinvestment })
  const points = (projection) => projection.map(({ year, value }) => [year, value])
  return {
    bond,
    stock,
    equal: Math.abs(bond.finalValue - stock.finalValue) < 0.01,
    series: [
      { className: 'line-purple', points: points(bond.projection) },
      // Dashed on top, so both stay visible when the values coincide.
      { className: 'line-primary line-dashed', points: points(stock.projection) },
    ],
    breakdown: [
      { label: 'Original capital', values: [bond.faceValue, values.initialInvestment] },
      { label: 'Price-only capital gain', values: [bond.capitalGain, stock.capitalGain] },
      { label: 'Coupon or dividend income', values: [bond.totalIncome, stock.dividendsReceived] },
      {
        label: 'Additional reinvestment effect',
        values: [bond.reinvestmentReturn, stock.reinvestmentReturn],
      },
    ],
  }
}

export const PRICING_FIELDS = [
  amountField('faceValue', 'Face value', 10_000),
  rateField('couponRate', 'Annual coupon', 4),
  rateField('marketYield', 'Required market yield', 6),
  yearsField('Years to maturity', 10, 30),
]

export function runPricing(values) {
  const bond = priceFixedCouponBond(values)
  const maximumYield = Math.max(12, values.marketYield * 1.5)
  const curve = bondYieldCurve({ ...values, maximumYield, steps: 80 })
  const difference = bond.priceDifference
  return {
    ...bond,
    maximumYield,
    curve,
    position: difference < -0.005 ? 'discount' : difference > 0.005 ? 'premium' : 'par',
  }
}
