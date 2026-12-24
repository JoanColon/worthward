<template>
  <SimulatorShell v-bind="copy" :form="form" :simulator="simulator" @reset="resetScenario">
    <template v-if="kind === 'freedom'" #actions>
      <fieldset class="sim-scenario-picker">
        <legend>Return sequence</legend>
        <label v-for="option in scenarioOptions" :key="option.value">
          <input v-model="scenario" type="radio" name="return-sequence" :value="option.value" />
          <span>{{ option.label }}</span>
        </label>
      </fieldset>
    </template>
    <SimChart :build="chart" :legend="legend" :label="chartLabel" />
    <SimKpis :items="kpis" />
    <p class="sim-insight">{{ insight }}</p>
    <div v-if="kind === 'freedom'" class="sim-table-scroll">
      <table class="sim-table">
        <caption>
          Capital at different starting withdrawal rates
        </caption>
        <thead>
          <tr>
            <th>Rate</th>
            <th>Capital target</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in targets" :key="row.rate">
            <th>{{ row.rate }}%</th>
            <td>{{ formatAmount(row.target) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </SimulatorShell>
</template>

<script setup>
import { computed, ref } from 'vue'
import SimulatorShell from './sim/SimulatorShell.vue'
import SimChart from './sim/SimChart.vue'
import SimKpis from './sim/SimKpis.vue'
import { simulatorFor } from '../../learn/articles.js'
import { useSimulatorFields } from '../../learn/useSimulatorFields.js'
import { buildLineChart, formatAmount } from '../../learn/simulator.js'
import {
  compoundInterestProjection,
  savingsTargetProjection,
  withdrawalSequenceProjection,
} from '../../../../functions/shared/learn/projections.js'

const props = defineProps({ kind: { type: String, required: true } })
const definitions = {
  compound: {
    slug: 'compound-interest',
    fields: [
      { key: 'initial', label: 'Initial amount', min: 0, max: 100000, step: 500, value: 10000 },
      {
        key: 'contribution',
        label: 'Monthly contribution',
        min: 0,
        max: 2000,
        step: 25,
        value: 200,
      },
      { key: 'return', label: 'Annual return', min: -10, max: 15, step: 0.25, value: 5, unit: '%' },
      {
        key: 'years',
        label: 'Time horizon',
        min: 1,
        max: 50,
        step: 1,
        value: 30,
        unit: 'yr',
        integer: true,
      },
    ],
    title: 'See what time does to your money',
    lead: [
      'Change the starting balance, contribution, return and horizon. Compare deposits with the hypothetical balance.',
    ],
    tries: [
      'Set the return to zero.',
      'Compare starting ten years earlier.',
      'Reduce the return and increase the contribution.',
    ],
    disclaimer:
      'Constant effective annual return converted to a monthly rate; contributions are added at month end. Nominal values before taxes and fees.',
  },
  savings: {
    slug: 'pay-yourself-first',
    fields: [
      { key: 'income', label: 'Monthly net income', min: 0, max: 10000, step: 100, value: 2500 },
      { key: 'rate', label: 'Target savings rate', min: 0, max: 60, step: 1, value: 15, unit: '%' },
      {
        key: 'years',
        label: 'Time horizon',
        min: 1,
        max: 40,
        step: 1,
        value: 20,
        unit: 'yr',
        integer: true,
      },
    ],
    title: 'Make your future part of the budget',
    lead: [
      'Set your monthly net income, target savings rate and time horizon. See how repeated savings add up.',
    ],
    tries: [
      'Compare a 10% and 20% savings rate.',
      'Increase income without changing the target rate.',
      'Extend the time horizon by ten years.',
    ],
    disclaimer:
      'Constant net income and savings rate; no investment returns or inflation. This is a target, not a check that the remaining budget covers your expenses.',
  },
  freedom: {
    slug: '4-percent-rule',
    fields: [
      {
        key: 'cost',
        label: 'Monthly cost of living',
        min: 500,
        max: 10000,
        step: 100,
        value: 2000,
      },
      { key: 'other', label: 'Other monthly income', min: 0, max: 10000, step: 100, value: 0 },
      {
        key: 'rate',
        label: 'Target withdrawal rate',
        min: 2,
        max: 6,
        step: 0.25,
        value: 4,
        unit: '%',
      },
      {
        key: 'portfolio',
        label: 'Starting liquid portfolio',
        min: 0,
        max: 2000000,
        step: 10000,
        value: 600000,
      },
      {
        key: 'return',
        label: 'Annual nominal return',
        min: 0,
        max: 12,
        step: 0.25,
        value: 5,
        unit: '%',
      },
      {
        key: 'inflation',
        label: 'Annual inflation',
        min: 0,
        max: 8,
        step: 0.25,
        value: 2,
        unit: '%',
      },
      {
        key: 'years',
        label: 'Retirement horizon',
        min: 10,
        max: 60,
        step: 1,
        value: 30,
        unit: 'yr',
        integer: true,
      },
    ],
    title: 'Explore your financial freedom',
    lead: [
      'Compare capital targets, then explore how the order of the same hypothetical returns changes withdrawals.',
    ],
    tries: ['Compare 4% and 3%.', 'Add other recurring income.', 'Extend the horizon to 50 years.'],
    disclaimer:
      'Fixed inflation-adjusted withdrawals at the start of each year. Hypothetical paths, no taxes, fees or probability modeling.',
  },
}
const config = definitions[props.kind]
const form = useSimulatorFields(config.fields)
const simulator = simulatorFor(config.slug)
const scenario = ref('baseline')
const scenarioOptions = [
  { value: 'baseline', label: 'No downturn' },
  { value: 'early', label: 'Early downturn' },
  { value: 'late', label: 'Late downturn' },
]
const copy = {
  title: config.title,
  lead: config.lead,
  tries: config.tries,
  disclaimer: config.disclaimer,
}
const result = computed(() =>
  props.kind === 'compound'
    ? compoundInterestProjection({
        initial: form.values.initial,
        monthlyContribution: form.values.contribution,
        annualReturn: form.values.return,
        years: form.values.years,
      })
    : props.kind === 'savings'
      ? savingsTargetProjection({
          income: form.values.income,
          targetRate: form.values.rate,
          years: form.values.years,
        })
      : withdrawalSequenceProjection({
          portfolio: form.values.portfolio,
          annualNeed: Math.max(0, (form.values.cost - form.values.other) * 12),
          annualReturn: form.values.return,
          inflation: form.values.inflation,
          years: form.values.years,
        }),
)
const series = computed(() =>
  props.kind === 'compound'
    ? [result.value.balances, result.value.contributions]
    : props.kind === 'savings'
      ? [result.value.series]
      : [result.value[scenario.value].real],
)
const legend = computed(() =>
  (props.kind === 'freedom'
    ? [[scenarioOptions.find(({ value }) => value === scenario.value).label, 'line-primary']]
    : props.kind === 'compound'
      ? [
          ['Total balance', 'line-primary'],
          ['Contributions', 'line-success'],
        ]
      : [['Target savings', 'line-primary']]
  ).map(([label, className]) => ({ label, className })),
)
const chart = (size) =>
  buildLineChart(
    series.value.map((values, i) => ({
      className: i ? 'line-success' : 'line-primary',
      points: values.map((value, year) => [year, value]),
    })),
    size,
  )
const chartLabel = computed(() =>
  legend.value
    .map((item, i) => `${item.label}: ${formatAmount(series.value[i].at(-1))}`)
    .join('. '),
)
const kpis = computed(() =>
  props.kind === 'compound'
    ? [
        ['Final balance', result.value.balance],
        ['Total contributions', result.value.totalContributions],
        ['Accumulated growth', result.value.growth],
      ].map(([label, value]) => ({ label, value: formatAmount(value) }))
    : props.kind === 'savings'
      ? [
          { label: 'Monthly savings target', value: formatAmount(result.value.monthlySavings) },
          { label: 'Annual savings target', value: formatAmount(result.value.annualSavings) },
          { label: 'Accumulated savings', value: formatAmount(result.value.accumulated) },
        ]
      : [
          { label: 'Capital target', value: formatAmount(target.value) },
          {
            label: 'Cost-of-life coverage',
            value: `${(form.values.portfolio / Math.max(form.values.cost * 12, 1)).toFixed(1)}×`,
          },
          {
            label: 'Portfolio remaining',
            value: formatAmount(result.value[scenario.value].real.at(-1)),
          },
        ],
)
const target = computed(
  () => Math.max(0, (form.values.cost - form.values.other) * 12) / (form.values.rate / 100),
)
const targets = computed(() =>
  [3, 3.5, 4, 5].map((rate) => ({
    rate,
    target: Math.max(0, (form.values.cost - form.values.other) * 12) / (rate / 100),
  })),
)
const insight = computed(() =>
  props.kind === 'compound'
    ? `Over ${form.values.years} years, modeled growth is ${formatAmount(result.value.growth)}.`
    : props.kind === 'savings'
      ? `Saving ${form.values.rate}% of ${formatAmount(form.values.income)} means setting aside ${formatAmount(result.value.monthlySavings)} each month.`
      : `At year ${form.values.years}, the ${scenarioOptions.find(({ value }) => value === scenario.value).label.toLowerCase()} scenario leaves a real balance of ${formatAmount(result.value[scenario.value].real.at(-1))}.`,
)

function resetScenario() {
  scenario.value = 'baseline'
}
</script>
