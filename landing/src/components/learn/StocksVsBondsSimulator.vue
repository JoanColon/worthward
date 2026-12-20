<template>
  <SimulatorShell
    title="Compare stocks and bonds over time"
    :lead="LEAD"
    :tries="TRIES"
    :simulator="SIMULATOR"
    disclaimer="Illustrative nominal scenarios using a bond purchased at par and assumed repaid in full at the selected horizon; the bond is not marked to market. Share price growth and dividend assumptions are constant, and dividends are based on the opening value each year. Unreinvested income is held as cash; no default, fees, taxes or inflation are modeled. No volatility or probability of outcomes is modeled in this article. Figures are not forecasts or investment recommendations."
    :form="form"
    @reset="Object.assign(reinvestment, DEFAULT_REINVESTMENT)"
  >
    <template #after-field="{ field }">
      <label v-if="field.key === 'couponRate'" class="sim-toggle">
        <input v-model="reinvestment.reinvestCoupons" type="checkbox" />
        Reinvest coupons
      </label>
      <label v-else-if="field.key === 'dividendYield'" class="sim-toggle">
        <input v-model="reinvestment.reinvestDividends" type="checkbox" />
        Reinvest dividends
      </label>
    </template>
    <template #actions>
      <button type="button" class="button secondary small sim-preset" @click="applyEqualReturn">
        Try equal 5% compounded returns
      </button>
    </template>

    <SimChart
      :build="(size) => buildLineChart(result.series, size)"
      :legend="LEGEND"
      :label="`Accumulated value over ${form.values.years} years. ${summary}`"
    />
    <SimKpis :items="kpis" />
    <div class="sim-table-scroll">
      <table class="sim-table">
        <caption>
          Breakdown of final value
        </caption>
        <thead>
          <tr>
            <th scope="col">Component</th>
            <th scope="col">Bonds</th>
            <th scope="col">Stocks</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in result.breakdown" :key="row.label">
            <th scope="row">{{ row.label }}</th>
            <td
              v-for="(value, index) in row.values"
              :key="index"
              :class="{ 'sim-negative': value <= -0.005 }"
            >
              {{ money(value) }}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Final accumulated value</th>
            <td>{{ money(result.bond.finalValue) }}</td>
            <td>{{ money(result.stock.finalValue) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <p class="sim-insight" aria-live="polite">{{ summary }}</p>
  </SimulatorShell>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { simulatorFor } from '../../learn/articles.js'
import SimulatorShell from './sim/SimulatorShell.vue'
import SimChart from './sim/SimChart.vue'
import SimKpis from './sim/SimKpis.vue'
import { useSimulatorFields } from '../../learn/useSimulatorFields.js'
import {
  DEFAULT_REINVESTMENT,
  EQUAL_RETURN,
  comparisonFields,
  runComparison,
} from '../../learn/investmentSimulator.js'
import { buildLineChart, formatAmount, formatMoney, formatPercent } from '../../learn/simulator.js'

const LEGEND = [
  { label: 'Bond + accumulated coupons', className: 'line-purple' },
  { label: 'Stocks + accumulated dividends', className: 'line-primary line-dashed' },
]
const SIMULATOR = simulatorFor('stocks-vs-bonds')
const LEAD = [
  'Start with the same capital and horizon for both investments. Adjust the bond coupon, assumed share price growth and dividend yield, then choose independently whether to reinvest coupons and dividends.',
  'The default scenarios deliberately use different hypothetical return assumptions. They are not forecasts and the resulting difference does not establish that one asset class is superior.',
]
const TRIES = [
  'Select “Try equal 5% compounded returns”. Why do both hypothetical final values coincide?',
  'Switch dividend reinvestment on and off while keeping all other assumptions unchanged.',
  'Set share price growth to a negative rate. Notice that receiving dividends does not necessarily prevent a loss in accumulated value.',
]
const reinvestment = reactive({ ...DEFAULT_REINVESTMENT })
const form = useSimulatorFields(comparisonFields(), () => comparisonFields(reinvestment))
const result = computed(() => runComparison(form.values, reinvestment))

/** Floating-point noise around zero must not print as "-0.00". */
const money = (value) => formatMoney(Math.abs(value) < 0.005 ? 0 : value)
const kpis = computed(() =>
  [
    ['Final bond value', result.value.bond],
    ['Final stock value', result.value.stock],
  ].map(([label, asset]) => ({
    label,
    value: formatAmount(asset.finalValue),
    note: `${formatPercent(asset.annualizedReturn)} a year, total return`,
  })),
)
const summary = computed(() =>
  result.value.equal
    ? 'The assumed cash flows produce the same final value. Equal mathematical results do not imply equal risk.'
    : `Bond and coupons: ${formatAmount(result.value.bond.finalValue)}. Stocks and dividends: ${formatAmount(result.value.stock.finalValue)}. The figures compare assumed return mechanisms, not the risk of either investment.`,
)

function applyEqualReturn() {
  Object.assign(reinvestment, EQUAL_RETURN.reinvestment)
  for (const [key, value] of Object.entries(EQUAL_RETURN.values)) form.setField(key, value)
}
</script>
