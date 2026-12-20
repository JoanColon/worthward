/**
 * UI adapter for the inflation article: input limits, validation, formatting and chart geometry.
 * Financial results come exclusively from the shared engine.
 */
import { remuneratedCashScenario } from '../../../functions/shared/assets/cash.js'
import { buildLineChart, defaultValues as initialValues } from './simulator.js'

export { formatAmount, formatPercent, parseField } from './simulator.js'

export const FIELDS = [
  {
    key: 'initialCash',
    label: 'Initial cash',
    min: 0,
    max: 1_000_000,
    sliderStep: 1000,
    inputStep: 'any',
    value: 25000,
    unit: '',
  },
  {
    key: 'inflationRate',
    label: 'Annual inflation',
    min: 0,
    max: 30,
    sliderStep: 0.1,
    inputStep: 'any',
    value: 2.5,
    unit: '%',
  },
  {
    key: 'interestRate',
    label: 'Annual cash interest',
    min: 0,
    max: 30,
    sliderStep: 0.1,
    inputStep: 'any',
    value: 1.5,
    unit: '%',
  },
  {
    key: 'years',
    label: 'Time horizon',
    min: 1,
    max: 50,
    sliderStep: 1,
    inputStep: 1,
    value: 20,
    unit: 'years',
    integer: true,
  },
]

export const defaultValues = () => initialValues(FIELDS)

export function runScenario(values) {
  const scenario = remuneratedCashScenario(values)
  const change = scenario.purchasingPowerChange
  const outcome = change < -0.005 ? 'loss' : change > 0.005 ? 'gain' : 'same'
  return { ...scenario, outcome }
}

export function buildChart(projection, size) {
  const points = (key) => projection.map((p) => [p.year, p[key]])
  return buildLineChart(
    [
      { className: 'line-primary', points: points('nominalValue') },
      { className: 'line-success line-dashed', points: points('realValue') },
    ],
    size,
  )
}
