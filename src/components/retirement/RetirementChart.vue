<template>
  <div ref="chartElement" class="strategy-retirement-chart" />
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BarChart, LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { formatCompactCurrency, formatCurrency, workspaceCurrency } from '@/utils/formatters'

use([
  BarChart,
  LineChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  AriaComponent,
  CanvasRenderer,
])

const props = defineProps({
  // Output of `projectRetirement().years`.
  rows: { type: Array, required: true },
  // Calendar year of the first year of retirement.
  startYear: { type: Number, required: true },
  // 'funding' (income, sales and cash against the expenses) or 'wealth' (portfolio and cash).
  view: { type: String, default: 'funding' },
  ariaLabel: { type: String, default: '' },
})

const { t } = useI18n()
const chartElement = ref(null)
let chart = null
let resizeObserver = null

const years = computed(() => props.rows.map((_, index) => props.startYear + index))
const series = (read) => props.rows.map((row) => read(row))

// Each part of what pays the expenses of a year, stacked; the expenses are the line above them.
const FUNDING_PARTS = computed(() => [
  [
    'dividends',
    t('retirement.chart.dividends'),
    CHART_COLORS.successDark,
    (r) => r.income.netDividends,
  ],
  [
    'cashInterest',
    t('retirement.chart.cashInterest'),
    CHART_COLORS.blue,
    (r) => r.income.cashInterest,
  ],
  ['rental', t('retirement.chart.rental'), CHART_COLORS.teal, (r) => r.income.rental],
  ['pension', t('retirement.chart.pension'), CHART_COLORS.purple, (r) => r.income.pension],
  ['other', t('retirement.chart.other'), CHART_COLORS.mutedLight, (r) => r.income.other],
  [
    'withdrawals',
    t('retirement.chart.withdrawals'),
    CHART_COLORS.primary,
    (r) => r.investments.netWithdrawals,
  ],
  ['cashUsed', t('retirement.chart.cashUsed'), CHART_COLORS.warning, (r) => r.cash.used],
  ['shortfall', t('retirement.chart.shortfall'), CHART_COLORS.danger, (r) => r.funding.shortfall],
])

onMounted(() => {
  chart = init(chartElement.value)
  resizeObserver = new ResizeObserver(() => chart?.resize())
  resizeObserver.observe(chartElement.value)
  renderChart()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
  chart = null
})

watch(
  () => [props.rows, props.startYear, props.view, props.ariaLabel, workspaceCurrency.value],
  () => nextTick(renderChart),
)

function fundingSeries() {
  // A bar taller than the expenses line is an income surplus, which goes to cash or the portfolio.
  // A part that is never used leaves the chart, and with it the legend.
  const bars = FUNDING_PARTS.value
    .map(([id, name, color, read]) => ({
      id,
      name,
      type: 'bar',
      stack: 'funding',
      barMaxWidth: 28,
      itemStyle: { color },
      emphasis: { focus: 'series' },
      data: series(read),
    }))
    .filter(({ data }) => data.some((value) => value > 0))
  return [
    ...bars,
    {
      id: 'expenses',
      name: t('retirement.chart.expenses'),
      type: 'line',
      z: 5,
      showSymbol: false,
      lineStyle: { width: 3, color: CHART_COLORS.ink },
      itemStyle: { color: CHART_COLORS.ink },
      data: series((row) => row.expenses.total),
    },
  ]
}

function wealthSeries() {
  const line = (id, name, color, read) => ({
    id,
    name,
    type: 'line',
    stack: 'wealth',
    z: 4,
    showSymbol: false,
    lineStyle: { width: 2, color },
    areaStyle: { color, opacity: 0.18 },
    itemStyle: { color },
    emphasis: { focus: 'series' },
    data: series(read),
  })
  return [
    line(
      'portfolio',
      t('retirement.chart.portfolio'),
      CHART_COLORS.primary,
      (r) => r.investments.closing,
    ),
    line('cash', t('retirement.chart.cash'), CHART_COLORS.warning, (r) => r.cash.closing),
  ]
}

function tooltipHtml(items) {
  const index = items[0]?.dataIndex
  const row = props.rows[index]
  if (!row) return ''
  const money = (value) => `<strong>${formatCurrency(value)}</strong>`
  const tip = 'retirement.chart.tooltip'
  if (props.view === 'wealth') {
    return [
      `<strong>${props.startYear + index}</strong>`,
      `${t(`${tip}.portfolio`)}: ${money(row.investments.closing)}`,
      `${t(`${tip}.cash`)}: ${money(row.cash.closing)}`,
    ].join('<br/>')
  }
  const lines = FUNDING_PARTS.value
    .map(([, name, , read]) => [name, read(row)])
    .filter(([, value]) => value > 0)
    .map(([name, value]) => `${name}: ${money(value)}`)
  return [
    `<strong>${props.startYear + index}</strong>`,
    ...lines,
    `${t(`${tip}.costOfLife`)}: ${money(row.expenses.costOfLife)}`,
    `${t(`${tip}.debtPayments`)}: ${money(row.expenses.debtPayments)}`,
    `${t(`${tip}.expenses`)}: ${money(row.expenses.total)}`,
  ].join('<br/>')
}

function renderChart() {
  if (!chart) return
  const funding = props.view === 'funding'
  chart.setOption(
    {
      animationDuration: 350,
      aria: {
        enabled: true,
        label: { description: props.ariaLabel || t('retirement.chart.aria') },
      },
      grid: { top: 64, right: 18, bottom: 28, left: 62 },
      legend: {
        top: 4,
        left: 8,
        right: 8,
        type: 'scroll',
        itemWidth: 14,
        itemHeight: 8,
        textStyle: { color: CHART_COLORS.copy, fontSize: 11 },
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        textStyle: { color: CHART_COLORS.inverse },
        formatter: tooltipHtml,
      },
      xAxis: {
        type: 'category',
        data: years.value,
        boundaryGap: funding,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: CHART_COLORS.axis } },
        axisLabel: { color: CHART_COLORS.mutedLight, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: { color: CHART_COLORS.mutedLight, formatter: formatCompactCurrency },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: funding ? fundingSeries() : wealthSeries(),
    },
    true,
  )
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

/* Fills the height its container gives it. */
.strategy-retirement-chart {
  width: 100%;
  height: 100%;
  min-height: 20rem;
}

@media (max-width: bp.$content-compact-max) {
  .strategy-retirement-chart {
    min-height: 17rem;
  }
}
</style>
