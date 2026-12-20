<template>
  <SimulatorShell
    title="Explore your mortgage over time"
    :lead="LEAD"
    :tries="TRIES"
    :simulator="SIMULATOR"
    disclaimer="Illustrative fixed-rate model with monthly principal-and-interest payments. Taxes, insurance, fees and future rate changes are excluded. The final instalment may differ slightly due to rounding."
    :form="form"
  >
    <SimChart
      :build="(size) => buildLineChart([{ className: 'line-primary', points: balances }], size)"
      :legend="[{ label: 'Outstanding balance', className: 'line-primary' }]"
      :label="`Outstanding mortgage balance over ${form.values.years} years`"
    />
    <SimKpis :items="kpis" />

    <h3 class="sim-subtitle">Where each monthly payment goes</h3>
    <SimChart
      :build="(size) => buildStackedBars(result.schedule, LAYERS, size)"
      :legend="LAYERS"
      :label="splitLabel"
      :height="200"
    />

    <div class="sim-table-scroll">
      <table class="sim-table">
        <caption>
          Selected payments
        </caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Principal</th>
            <th scope="col">Interest</th>
            <th scope="col">Remaining balance</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.paymentNumber">
            <th scope="row">{{ row.paymentNumber }}</th>
            <td>{{ formatMoney(row.principal) }}</td>
            <td>{{ formatMoney(row.interest) }}</td>
            <td>{{ formatAmount(row.remainingBalance) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </SimulatorShell>
</template>

<script setup>
import { computed } from 'vue'
import { simulatorFor } from '../../learn/articles.js'
import SimulatorShell from './sim/SimulatorShell.vue'
import SimChart from './sim/SimChart.vue'
import SimKpis from './sim/SimKpis.vue'
import { useSimulatorFields } from '../../learn/useSimulatorFields.js'
import { LOAN_FIELDS, runAmortization, selectedPayments } from '../../learn/mortgageSimulator.js'
import {
  buildLineChart,
  buildStackedBars,
  formatAmount,
  formatMoney,
} from '../../learn/simulator.js'

const LAYERS = [
  { key: 'principal', label: 'Principal', className: 'bar-primary' },
  { key: 'interest', label: 'Interest', className: 'bar-success' },
]
const SIMULATOR = simulatorFor('mortgage-amortization')
const LEAD = [
  'Follow a mortgage from the first payment to the last. Change the loan amount, annual nominal interest rate and term, and observe both the outstanding balance and the changing mix of interest and principal.',
]
const TRIES = [
  'Compare the first instalment with a payment near the end of the loan. Which component has changed?',
  'Keep the loan and interest rate unchanged, and compare a 15-year mortgage with a 30-year mortgage.',
  'Set the interest rate to zero. What happens to the composition of each payment?',
]
const form = useSimulatorFields(LOAN_FIELDS)
const result = computed(() => runAmortization(form.values))
const rows = computed(() => selectedPayments(result.value.schedule))
const balances = computed(() => [
  [0, form.values.principal],
  ...result.value.schedule.map((row, i) => [(i + 1) / 12, row.remainingBalance]),
])
const splitLabel = computed(() => {
  const first = result.value.schedule[0]
  const last = result.value.schedule.at(-1)
  return `Principal and interest in each monthly payment. The first payment includes ${formatMoney(first.interest)} of interest and the last ${formatMoney(last.interest)}.`
})
const kpis = computed(() => [
  { label: 'Monthly instalment', value: formatMoney(result.value.monthlyPayment) },
  { label: 'Total interest', value: formatAmount(result.value.totalInterest) },
  { label: 'Total principal & interest', value: formatAmount(result.value.totalPaid) },
])
</script>
