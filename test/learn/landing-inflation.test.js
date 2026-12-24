import { describe, expect, it } from 'vitest'
import {
  purchasingPowerScenario,
  remuneratedCashScenario,
} from '../../functions/shared/assets/cash.js'
import {
  FIELDS,
  buildChart,
  defaultValues,
  formatPercent,
  parseField,
  runScenario,
} from '../../landing/src/learn/inflationSimulator.js'
import { publishedCategories } from '../../landing/src/learn/articles.js'

const field = (key) => FIELDS.find((item) => item.key === key)
const run = (overrides) => runScenario({ ...defaultValues(), ...overrides })

describe('public inflation simulator', () => {
  it('returns the shared engine result, including the series', () => {
    const { outcome, ...model } = run()
    expect(model).toEqual(remuneratedCashScenario(defaultValues()))
    expect(model.projection).toHaveLength(21)
    expect(outcome).toBe('loss')
  })

  it('classifies gain, equality and zero rates', () => {
    expect(run({ interestRate: 5 }).outcome).toBe('gain')
    expect(run({ interestRate: 2.5 }).outcome).toBe('same')
    expect(run({ interestRate: 0, inflationRate: 0 }).outcome).toBe('same')
    expect(run({ interestRate: 0 }).finalPurchasingPower).toBe(
      purchasingPowerScenario(defaultValues()).finalPurchasingPower,
    )
  })

  it('accepts the limits and rejects unusable input', () => {
    for (const item of FIELDS) {
      expect(parseField(item, String(item.min))).toEqual({ value: item.min })
      expect(parseField(item, String(item.max))).toEqual({ value: item.max })
      for (const raw of ['', 'abc', String(item.min - 1), String(item.max + 1)]) {
        expect(parseField(item, raw).error).toBeTruthy()
      }
    }
    expect(parseField(field('years'), '2.5').error).toBeTruthy()
  })

  it('draws finite paths from a zero baseline at the extremes', () => {
    for (const overrides of [
      {},
      { initialCash: 0 },
      { initialCash: 1_000_000, interestRate: 30, inflationRate: 30, years: 50 },
      { years: 1 },
    ]) {
      const chart = buildChart(run(overrides).projection, { width: 320, height: 280 })
      expect(chart.yTicks[0].value).toBe(0)
      expect(`${chart.nominalPath} ${chart.realPath}`).not.toMatch(/NaN|Infinity/)
    }
  })

  it('formats signed percentages without a negative zero', () => {
    expect(formatPercent(-0.00001)).toBe('0.0%')
    expect(formatPercent(-17.8)).toBe('−17.8%')
    expect(formatPercent(3)).toBe('+3.0%')
  })

  it('keeps the figures quoted in the article true', () => {
    const tenYears = (initialCash, inflationRate) =>
      purchasingPowerScenario({ initialCash, inflationRate, years: 10 }).finalPurchasingPower
    expect(Math.round(tenYears(10000, 3))).toBe(7441)
    expect(tenYears(125, 2.26)).toBeCloseTo(100, 1)
  })

  it('lists only categories with published articles', () => {
    expect(publishedCategories().map(({ slug }) => slug)).toEqual([
      'financial-foundations',
      'saving-and-budgeting',
      'debt-and-borrowing',
      'investing',
      'retirement-and-financial-independence',
    ])
  })
})
