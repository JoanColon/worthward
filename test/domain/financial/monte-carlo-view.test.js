import { describe, expect, it } from 'vitest'
import {
  formatProbability,
  retirementAmounts,
  retirementCalendarYear,
  retirementOutcomes,
  strategyOutcomes,
  yearAxisLabels,
} from '../../../src/domain/financial/monte-carlo-view.js'
import {
  buildRetirementPlan,
  normalizeRetirementState,
  DEFAULT_RETIREMENT_STATE,
  retirementMonteCarloOptions,
} from '../../../src/domain/financial/retirement-plan.js'
import { formatSummaryCurrency } from '../../../src/utils/formatters.js'
import { simulateMonteCarlo } from '../../../functions/shared/plan/monte-carlo.js'
import { simulateRetirementMonteCarlo } from '../../../functions/shared/plan/retirement-monte-carlo.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import { projectStrategy } from '../../../functions/shared/plan/strategy-engine.js'

const ASOF = '2026-12-26'
const SETTINGS = { simulations: 400, seed: 7 }
const scenario = {
  allocation: { cash: 20, invest: 80, debt: 0 },
  investmentMix: { stockMarket: { allocation: 100 } },
  investmentVolatilities: { stockMarket: 15, fixedIncome: 5 },
  inflationAnnualPercent: 2,
  horizonYears: 10,
}
const opening = {
  ordinaryIncome: 5_000,
  costOfLife: 3_000,
  cash: 40_000,
  balances: { stockMarket: 400_000, fixedIncome: 100_000 },
}
const assumptions = resolveStrategyAssumptions({ scenario })
const projection = projectStrategy({ opening, scenario, assumptions })

describe('Monte Carlo probabilities', () => {
  it('only prints a certainty when every simulation, or none, met it', () => {
    expect([0, 1].map((value) => formatProbability(value))).toEqual(['0%', '100%'])
    expect(formatProbability(9_999 / 10_000)).toBe('>99%')
    expect(formatProbability(1 / 10_000)).toBe('<1%')
    expect(formatProbability(0.99)).toBe('99%')
    expect(formatProbability(0.01)).toBe('1%')
    expect(formatProbability(0.734)).toBe('73%')
  })

  it('keeps the same rule with a decimal in the detailed results', () => {
    expect(formatProbability(9_999 / 10_000, 1)).toBe('>99.9%')
    expect(formatProbability(1 / 10_000, 1)).toBe('<0.1%')
    expect(formatProbability(0.9951, 1)).toBe('99.5%')
    expect(formatProbability(1, 1)).toBe('100%')
  })
})

describe('Monte Carlo summary figures', () => {
  it('abbreviates large amounts to three significant digits', () => {
    expect(formatSummaryCurrency(1_084_321)).toBe('€1.08M')
    expect(formatSummaryCurrency(2_400_000)).toBe('€2.40M')
    expect(formatSummaryCurrency(98_123)).toBe('€98.1K')
    expect(formatSummaryCurrency(0)).toBe('€0')
  })

  it('labels the first and last year without crowding the last one', () => {
    const labelled = (count, compact) =>
      yearAxisLabels(count, compact).flatMap((shown, index) => (shown ? [index] : []))
    expect(labelled(11)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(labelled(11, true)).toEqual([0, 2, 4, 6, 8, 10])
    expect(labelled(31)).toEqual([0, 5, 10, 15, 20, 25, 30])
    expect(labelled(32)).toEqual([0, 5, 10, 15, 20, 25, 31])
    expect(labelled(2)).toEqual([0, 1])
  })
})

describe('Your Strategy outcomes', () => {
  const result = simulateMonteCarlo({
    opening,
    assumptions,
    scenario,
    freedomTarget: 25,
    ...SETTINGS,
  })
  const view = (measure, basis) =>
    strategyOutcomes({
      result,
      measure,
      basis,
      deterministicPoints: projection.points,
      asOfDate: ASOF,
    })

  it.each(['netWorth', 'investments'])('shows the figures of the engine for %s', (measure) => {
    const years = measure === 'netWorth' ? result.netWorth.years : result.years
    for (const basis of ['nominal', 'real']) {
      const { points } = view(measure, basis)
      expect(points.map(({ year }) => year)).toEqual(years.map((_, index) => 2026 + index))
      points.forEach((point, index) => expect(point).toMatchObject(years[index][basis]))
    }
  })

  it('deflates the deterministic line like the percentiles', () => {
    const nominal = view('netWorth', 'nominal')
    const real = view('netWorth', 'real')
    const factor = projection.points.at(-1).inflationFactor
    expect(nominal.deterministic.at(-1)).toBe(projection.points.at(-1).netWorth)
    expect(real.deterministic.at(-1)).toBeCloseTo(nominal.deterministic.at(-1) / factor, 2)
    expect(real.points.at(-1).p50).toBeCloseTo(nominal.points.at(-1).p50 / factor, 2)
  })

  it('ends the deterministic line where the projection stops', () => {
    const { deterministic } = strategyOutcomes({
      result,
      measure: 'netWorth',
      basis: 'real',
      deterministicPoints: projection.points.slice(0, 3),
      asOfDate: ASOF,
    })
    expect(deterministic.slice(0, 3).every(Number.isFinite)).toBe(true)
    expect(deterministic.slice(3).every((value) => value === null)).toBe(true)
  })
})

describe('Retirement outcomes', () => {
  const build = (state = {}) => {
    const plan = buildRetirementPlan({
      state: normalizeRetirementState(state, DEFAULT_RETIREMENT_STATE),
      asOfDate: ASOF,
      projectionUntil: () => projection,
      scenario,
      assumptions,
    })
    expect(plan.status).toBe('ready')
    const options = retirementMonteCarloOptions(plan)
    return { plan, result: simulateRetirementMonteCarlo({ ...options, ...SETTINGS }) }
  }

  it.each([
    ['0%', { annualCost: 2_000_000 }, (count) => count === 0, '0%'],
    ['partial', { annualCost: 45_000 }, (count) => count > 0 && count < 400, null],
    ['100%', { annualCost: 1 }, (count) => count === 400, '100%'],
  ])('covers a success rate of %s', (_, state, matches, printed) => {
    const { plan, result } = build(state)
    expect(matches(result.fundedCount)).toBe(true)
    if (printed) expect(formatProbability(result.fundedProbability)).toBe(printed)
    else expect(formatProbability(result.fundedProbability)).not.toMatch(/^(0|100)%$/)
    const { points } = retirementOutcomes({ result, plan, basis: 'nominal' })
    expect(points.at(-1)).toMatchObject(result.final.wealth.nominal)
    for (const { p10, p25, p50, p75, p90 } of points) {
      expect([p10, p25, p50, p75, p90]).toEqual(
        [p10, p25, p50, p75, p90].sort((left, right) => left - right),
      )
    }
  })

  it('runs from the retirement year to the closing of the last one', () => {
    const { plan, result } = build()
    const { points } = retirementOutcomes({ result, plan, basis: 'nominal' })
    expect(points[0].year).toBe(2036)
    expect(points.at(-1).year).toBe(2036 + plan.result.inputs.years)
    expect(retirementCalendarYear(plan, 0)).toBe(plan.year)
  })

  it('expresses real amounts in the money of today, as Your Strategy does', () => {
    const { plan, result } = build({ inflationPercent: 3 })
    const nominal = retirementOutcomes({ result, plan, basis: 'nominal' })
    const real = retirementOutcomes({ result, plan, basis: 'real' })
    // Until retirement, the inflation of the scenario: the factor of the accumulation at that month.
    const untilRetirement = projection.monthlyPoints[plan.month].inflationFactor
    expect(plan.today.inflationFactor).toBeCloseTo(untilRetirement, 10)
    const years = plan.result.inputs.years
    const total = untilRetirement * 1.03 ** (years - 1)
    expect(real.points[0].p50).toBeCloseTo(nominal.points[0].p50 / untilRetirement, 1)
    expect(real.points.at(-1).p90).toBeCloseTo(nominal.points.at(-1).p90 / total, 1)
    expect(real.deterministic[0]).toBeCloseTo(nominal.deterministic[0] / untilRetirement, 1)
    expect(real.deterministic.at(-1)).toBeCloseTo(nominal.deterministic.at(-1) / total, 1)
    // The table and the chart close on the same figure.
    expect(real.points.at(-1)).toMatchObject(
      retirementAmounts(result.final.wealth, { basis: 'real', plan }),
    )
  })
})
