<template>
  <SimulatorShell
    title="See how market yields change bond prices"
    :lead="LEAD"
    :tries="TRIES"
    :simulator="SIMULATOR"
    disclaimer="Theoretical valuation of a conventional fixed-coupon bond at a coupon payment date, using annual payments and full redemption at maturity. Excludes default, accrued interest, taxes, fees and embedded options. Required yields are hypothetical, not live market data. The chart plots the price of one bond against different required yields, not a market yield curve across different maturities."
    :form="form"
  >
    <SimKpis :items="kpis" />
    <div class="sim-price-bars">
      <div v-for="bar in bars" :key="bar.label">
        <span
          ><span>{{ bar.label }}</span
          ><strong>{{ formatMoney(bar.value) }}</strong></span
        >
        <span class="sim-bar" :class="bar.className" aria-hidden="true"
          ><span :style="{ width: `${bar.share}%` }"></span
        ></span>
      </div>
    </div>

    <h3 class="sim-subtitle">Price at different required yields</h3>
    <SimChart :build="buildCurve" :legend="LEGEND" :label="curveLabel" />
    <p class="sim-disclaimer">
      Horizontal axis: required yield. Vertical axis: price of this one bond.
    </p>

    <table class="sim-table">
      <caption>
        Selected scenario
      </caption>
      <tbody>
        <tr v-for="row in rows" :key="row.label">
          <th scope="row">{{ row.label }}</th>
          <td :class="{ 'sim-negative': row.negative }">{{ row.value }}</td>
        </tr>
      </tbody>
    </table>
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
import { PRICING_FIELDS, runPricing } from '../../learn/investmentSimulator.js'
import {
  buildLineChart,
  defaultValues,
  formatAmount,
  formatMoney,
  formatPercent,
} from '../../learn/simulator.js'

const LEGEND = [
  { label: 'Bond price', className: 'line-purple' },
  { label: 'Face value', className: 'line-muted line-dashed' },
  { label: 'Selected yield', className: 'line-amber' },
]
const example = runPricing(defaultValues(PRICING_FIELDS))
const SIMULATOR = simulatorFor('bond-prices-interest-rates')
const LEAD = [
  `Take a 4% annual-coupon bond with a face value of 10,000 and ten years remaining. Change the required market yield from 4% to 6%. The theoretical market price moves from 10,000 to about ${formatAmount(example.marketPrice)}, while the contractual annual coupon remains 400.`,
  'Explore the opposite direction too, and see how changing the maturity changes the sensitivity of the price.',
]
const TRIES = [
  'Set the required yield equal to the coupon rate. What happens to the price?',
  'Move the required yield above and below the coupon rate. Observe the discount and premium.',
  'Keep the coupon and required yield fixed. Compare two years to maturity with twenty years.',
]
const form = useSimulatorFields(PRICING_FIELDS)
const result = computed(() => runPricing(form.values))
const signed = (value) =>
  Math.abs(value) < 0.005
    ? formatMoney(0)
    : `${value > 0 ? '+' : '−'}${formatMoney(Math.abs(value))}`

const kpis = computed(() => [
  {
    label: 'Theoretical price',
    value: formatMoney(result.value.marketPrice),
  },
  {
    label: 'Difference from face value',
    value: signed(result.value.priceDifference),
    note: formatPercent(result.value.priceDifferencePercent),
  },
  { label: 'Annual coupon', value: formatMoney(result.value.annualCoupon) },
])
const bars = computed(() => {
  const { faceValue, marketPrice } = result.value
  const highest = Math.max(faceValue, marketPrice)
  return [
    { label: 'Face value', value: faceValue, className: 'sim-bar-face' },
    { label: 'Theoretical market price', value: marketPrice },
  ].map((bar) => ({ ...bar, share: (bar.value / highest) * 100 }))
})
const buildCurve = (size) => {
  const { curve, faceValue, marketPrice, maximumYield, yieldToMaturity } = result.value
  return buildLineChart(
    [
      { className: 'line-purple', points: curve.map((p) => [p.yield, p.value]) },
      {
        className: 'line-muted line-dashed',
        points: [
          [0, faceValue],
          [maximumYield, faceValue],
        ],
      },
    ],
    size,
    { xSuffix: '%', marker: [yieldToMaturity, marketPrice] },
  )
}
const curveLabel = computed(
  () =>
    `Price of the bond for required yields from 0% to ${result.value.maximumYield}%. At ${result.value.yieldToMaturity.toFixed(2)}% the price is ${formatMoney(result.value.marketPrice)}.`,
)
const rows = computed(() => {
  const bond = result.value
  return [
    { label: 'Coupon rate', value: `${bond.couponRate.toFixed(2)}%` },
    { label: 'Current yield', value: `${bond.currentYield.toFixed(2)}%` },
    { label: 'Modeled yield to maturity', value: `${bond.yieldToMaturity.toFixed(2)}%` },
    {
      label: 'Price difference',
      value: signed(bond.priceDifference),
      negative: bond.position === 'discount',
    },
    { label: 'Years to maturity', value: String(form.values.years) },
  ]
})
const summary = computed(
  () =>
    ({
      par: 'The required yield equals the coupon rate, so the theoretical price is at par.',
      discount:
        'The required yield exceeds the coupon rate, so the bond is priced at a discount to face value. Its contractual coupon is unchanged.',
      premium:
        'The required yield is below the coupon rate, so the bond is priced at a premium to face value. Its contractual coupon is unchanged.',
    })[result.value.position],
)
</script>
