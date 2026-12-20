<template>
  <SimulatorShell
    title="See how inflation changes your cash"
    :lead="LEAD"
    :tries="TRIES"
    :simulator="SIMULATOR"
    disclaimer="Illustrative calculation using constant effective annual rates. No additional deposits, withdrawals, taxes or fees. All amounts use the same currency. This is not a forecast."
    :form="form"
  >
    <SimChart
      :build="(size) => buildChart(scenario.projection, size)"
      :legend="LEGEND"
      :label="`Nominal cash and purchasing power over ${scenario.years} years. ${summary}`"
    />
    <SimKpis :items="kpis" />
    <p class="sim-insight" aria-live="polite">{{ summary }}</p>
  </SimulatorShell>
</template>

<script setup>
import { computed } from 'vue'
import { simulatorFor } from '../../learn/articles.js'
import SimulatorShell from './sim/SimulatorShell.vue'
import SimChart from './sim/SimChart.vue'
import SimKpis from './sim/SimKpis.vue'
import { useSimulatorFields } from '../../learn/useSimulatorFields.js'
import {
  FIELDS,
  buildChart,
  defaultValues,
  formatAmount,
  formatPercent,
  runScenario,
} from '../../learn/inflationSimulator.js'

const LEGEND = [
  { label: 'Nominal cash', className: 'line-primary' },
  { label: 'Purchasing power', className: 'line-success line-dashed' },
]
const example = runScenario(defaultValues())
const SIMULATOR = simulatorFor('inflation')
const LEAD = [
  'Let’s see what happens to a starting balance of 25,000, earning 1.5% annual interest while prices rise by 2.5% a year.',
  `Over twenty years, the nominal balance grows to around ${formatAmount(example.finalNominalValue)}. But its purchasing power is worth approximately ${formatAmount(example.finalPurchasingPower)} in today’s money.`,
  'Change the assumptions and explore how both values evolve.',
]
const TRIES = [
  'Set the annual interest rate equal to inflation. What happens to purchasing power?',
  'Set interest to zero and compare a ten-year horizon with a thirty-year horizon.',
  'Increase annual interest above inflation. Watch the real and nominal values change.',
]
const form = useSimulatorFields(FIELDS)
const scenario = computed(() => runScenario({ ...form.values }))
const changeLabel = computed(
  () =>
    ({
      loss: 'Purchasing power lost',
      gain: 'Purchasing power gained',
      same: 'Purchasing power change',
    })[scenario.value.outcome],
)
const summary = computed(() => {
  const { outcome, years, finalNominalValue, finalPurchasingPower, realAnnualReturn } =
    scenario.value
  const headline = {
    loss: 'Your cash loses purchasing power.',
    gain: 'Your cash gains purchasing power.',
    same: 'Your cash keeps its purchasing power.',
  }[outcome]
  return `${headline} After ${years} ${years === 1 ? 'year' : 'years'}, a balance of ${formatAmount(finalNominalValue)} would buy about as much as ${formatAmount(finalPurchasingPower)} today (real annual return ${formatPercent(realAnnualReturn, 2)}).`
})

const kpis = computed(() => [
  { label: 'Final cash balance', value: formatAmount(scenario.value.finalNominalValue) },
  { label: 'Value in today’s money', value: formatAmount(scenario.value.finalPurchasingPower) },
  {
    label: changeLabel.value,
    value: formatAmount(Math.abs(scenario.value.purchasingPowerChange)),
    note: formatPercent(scenario.value.purchasingPowerChangePercent),
  },
])
</script>
