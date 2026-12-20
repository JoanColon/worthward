<template>
  <SimulatorShell
    title="Compare the impact of an early repayment"
    :lead="LEAD"
    :tries="TRIES"
    :simulator="SIMULATOR"
    disclaimer="Assumes a constant fixed rate, a one-off principal repayment and that both options are permitted. Excludes charges, taxes, alternative returns and subsequent use of the cash-flow savings. A final residual payment from rounding may make the modeled number of payments differ slightly from the original contractual term. Small rounding differences can also occur in the zero-repayment scenario."
    :form="form"
  >
    <p v-if="!result" class="sim-error" role="alert">
      These assumptions cannot be calculated. Adjust the loan or the repayment.
    </p>
    <template v-else>
      <SimChart :build="buildBalances" :legend="LEGEND" :label="`Mortgage balances. ${summary}`" />
      <SimKpis :items="kpis" />
      <div class="sim-table-scroll">
        <table class="sim-table">
          <caption>
            Compare the two options
          </caption>
          <thead>
            <tr>
              <th scope="col">After repayment</th>
              <th scope="col">Original</th>
              <th scope="col">Lower payment</th>
              <th scope="col">Shorter term</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.label">
              <th scope="row">{{ row.label }}</th>
              <td v-for="(value, index) in row.values" :key="index">{{ value }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="pastTerm.length" class="sim-disclaimer">
        Instalments are rounded to cents, so a schedule can run past the contractual term. Extra
        final payment: {{ pastTerm.join(', ') }}.
      </p>
      <p class="sim-insight" aria-live="polite">{{ summary }}</p>
    </template>
  </SimulatorShell>
</template>

<script setup>
import { computed } from 'vue'
import { simulatorFor } from '../../learn/articles.js'
import SimulatorShell from './sim/SimulatorShell.vue'
import SimChart from './sim/SimChart.vue'
import SimKpis from './sim/SimKpis.vue'
import { useSimulatorFields } from '../../learn/useSimulatorFields.js'
import { earlyRepaymentFields, runEarlyRepayment } from '../../learn/mortgageSimulator.js'
import { buildLineChart, formatAmount, formatDuration, formatMoney } from '../../learn/simulator.js'

const LEGEND = [
  { key: 'original', label: 'Original mortgage', className: 'line-muted line-dotted' },
  { key: 'lower', label: 'Lower monthly payment', className: 'line-primary' },
  { key: 'shorter', label: 'Shorter term', className: 'line-success line-dashed' },
]
const SIMULATOR = simulatorFor('mortgage-early-repayment')
const LEAD = [
  'Compare the original mortgage with two alternative repayment trajectories. Change both the size of the lump-sum payment and the moment it is made, and see how the two strategies affect the monthly payments, remaining interest and time to repayment.',
]
const TRIES = [
  'Compare the same 20,000 repayment after five years and after fifteen years.',
  'Keep the repayment amount unchanged. Compare monthly cash-flow improvement with interest savings.',
  'Set the additional payment to zero and compare both alternatives with the original mortgage.',
]
const form = useSimulatorFields(earlyRepaymentFields(), earlyRepaymentFields)
const result = computed(() => {
  try {
    return runEarlyRepayment(form.values)
  } catch {
    // The engine rejects instalments too small to cover their interest (tiny remaining balances).
    return null
  }
})
const buildBalances = (size) =>
  buildLineChart(
    LEGEND.map(({ key, className }) => ({ className, points: result.value.balances[key] })),
    size,
  )

const kpis = computed(() => [
  {
    label: 'Balance before repayment',
    value: formatAmount(result.value.balanceBeforeRepayment),
  },
  { label: 'Repayment applied', value: formatAmount(result.value.repaymentApplied) },
  { label: 'Balance after repayment', value: formatAmount(result.value.balanceAfterRepayment) },
])
const rows = computed(() => {
  const { original, lower, shorter } = result.value
  const all = [original, lower, shorter]
  const options = [lower, shorter]
  const versus = (format, key) => ['—', ...options.map((option) => format(option[key]))]
  return [
    { label: 'Monthly payment', values: all.map((s) => formatMoney(s.monthlyPayment)) },
    {
      label: 'Remaining repayment period',
      values: all.map((s) => formatDuration(s.remainingMonths)),
    },
    { label: 'Remaining interest', values: all.map((s) => formatAmount(s.remainingInterest)) },
    { label: 'Interest saved', values: versus(formatAmount, 'interestSaved') },
    { label: 'Monthly cash-flow improvement', values: versus(formatMoney, 'cashFlowImprovement') },
    { label: 'Months earlier', values: versus(String, 'monthsEarlier') },
  ]
})
const pastTerm = computed(() => {
  const { original, lower, remainingTermMonths } = result.value
  return [
    ['Original', original],
    ['Lower payment', lower],
  ]
    .filter(([, scenario]) => scenario.remainingMonths > remainingTermMonths)
    .map(([label, scenario]) => `${label} ${formatMoney(scenario.finalPayment)}`)
})
const summary = computed(() => {
  if (!result.value) return ''
  const { repaymentApplied, cleared, lower, shorter } = result.value
  if (repaymentApplied === 0) return 'No extra principal is repaid, so nothing changes.'
  if (cleared) return 'The repayment clears the outstanding balance. No instalments remain.'
  return `Lower payment: ${formatMoney(lower.cashFlowImprovement)} less per month and ${formatAmount(lower.interestSaved)} less interest. Shorter term: the same instalment, ${formatAmount(shorter.interestSaved)} less interest and ${formatDuration(shorter.remainingMonths)} of payments left. These are different cash-flow outcomes, not a recommendation.`
})
</script>
