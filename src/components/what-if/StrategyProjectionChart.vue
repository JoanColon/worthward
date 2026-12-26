<template>
  <div>
    <div ref="chartElement" class="strategy-projection-chart" />
    <p v-if="mode === 'total'" class="app-caption strategy-projection-chart__note">
      {{ t('whatIf.strategy.withoutContributionsHelp') }}
    </p>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { ACCENT_COLORS, CHART_COLORS } from '@/config/chart-theme'
import { currentFinancialYear } from '../../../functions/shared/positions/annual-projection.js'
import { calendarYearAtMonth, projectionMonthDate } from '@/utils/chart-time-axis'
import { formatCurrency, formatMonthYear, workspaceCurrency } from '@/utils/formatters'

use([LineChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  strategyPoints: { type: Array, required: true },
  // The same projection with the monthly savings left out.
  baselinePoints: { type: Array, required: true },
  mode: { type: String, default: 'total' },
  breakdownTypes: { type: Array, default: () => [] },
  ariaLabel: { type: String, default: '' },
  // Valuation date (YYYY-MM-DD): the tooltip names the month each point really is.
  asOfDate: { type: String, default: '' },
})

const { t } = useI18n()
const chartElement = ref(null)
const investmentSeries = computed(() =>
  INVESTMENT_TYPES.filter(({ id }) =>
    props.strategyPoints.some((point) => Number(point.breakdown?.[id] || 0) !== 0),
  ),
)
const breakdownSeriesTypes = computed(() =>
  (props.breakdownTypes.length ? props.breakdownTypes : investmentSeries.value).filter(({ id }) =>
    props.strategyPoints.some((point) => Number(point.breakdown?.[id] || 0) !== 0),
  ),
)
let chart = null
let resizeObserver = null

// Cash only appears when the points carry it (Available Wealth); the investment charts never do.
const INVESTMENT_TYPES = [
  { id: 'cash', color: ACCENT_COLORS.teal, labelKey: 'whatIf.strategy.netWorthBreakdown.cash' },
  { id: 'stockMarket', color: CHART_COLORS.primary },
  { id: 'realEstate', color: CHART_COLORS.successDark },
  { id: 'fixedIncome', color: CHART_COLORS.purple },
  { id: 'crypto', color: CHART_COLORS.warning },
  { id: 'businessEquity', color: ACCENT_COLORS.teal },
  { id: 'other', color: CHART_COLORS.mutedLight },
]

onMounted(() => {
  chart = init(chartElement.value)
  resizeObserver = new ResizeObserver(() => chart?.resize())
  resizeObserver.observe(chartElement.value)
  renderChart()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
})

watch(
  () => [
    props.strategyPoints,
    props.baselinePoints,
    props.mode,
    props.asOfDate,
    props.breakdownTypes,
    props.ariaLabel,
    workspaceCurrency.value,
  ],
  () => nextTick(renderChart),
  { deep: true },
)

// Names the month a yearly point really is, not just its year.
function pointLabel(index, fallback) {
  const date = projectionMonthDate(props.asOfDate, props.strategyPoints[index]?.month)
  return date ? formatMonthYear(date) : fallback
}

function renderChart() {
  if (!chart) return
  const startYear = currentFinancialYear()
  const years = props.strategyPoints.map(({ month }) => {
    const date = projectionMonthDate(props.asOfDate, month)
    return date ? Number(date.slice(0, 4)) : calendarYearAtMonth(startYear, month)
  })
  chart.setOption(
    {
      animationDuration: 350,
      aria: {
        enabled: true,
        label: {
          description:
            props.ariaLabel ||
            t(
              props.mode === 'breakdown'
                ? 'whatIf.strategy.chartBreakdownAria'
                : 'whatIf.strategy.chartTotalAria',
            ),
        },
      },
      grid: { top: 50, right: 18, bottom: 28, left: 62 },
      legend: {
        show: true,
        type: 'scroll',
        top: 4,
        left: 8,
        right: 8,
        itemWidth: 18,
        itemHeight: 8,
        textStyle: { color: CHART_COLORS.copy, fontSize: 11 },
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        textStyle: { color: CHART_COLORS.inverse },
        formatter: (points) =>
          `<strong>${pointLabel(points[0]?.dataIndex, points[0]?.axisValue || startYear)}</strong><br/>${points
            // A line that is no longer viable has no value from then on.
            .filter(({ data }) => data != null)
            .map(
              ({ marker, seriesName, data }) => `${marker}${seriesName}: ${formatCurrency(data)}`,
            )
            .join('<br/>')}`,
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: years,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: CHART_COLORS.axis } },
        axisLabel: {
          color: CHART_COLORS.mutedLight,
          formatter: (value, index) =>
            years.length <= 12 ||
            index === 0 ||
            index === years.length - 1 ||
            (Number(value) - startYear) % 5 === 0
              ? `${value}`
              : '',
        },
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: { color: CHART_COLORS.mutedLight, formatter: compactValue },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: props.mode === 'breakdown' ? breakdownChartSeries() : totalChartSeries(),
    },
    true,
  )
}

function totalChartSeries() {
  return [
    {
      name: t('whatIf.strategy.withoutContributions'),
      type: 'line',
      data: props.baselinePoints.map(({ value }) => value),
      smooth: 0.25,
      showSymbol: false,
      lineStyle: { width: 3, color: CHART_COLORS.primary },
      itemStyle: { color: CHART_COLORS.primary },
      emphasis: { focus: 'series', lineStyle: { width: 4 } },
    },
    {
      name: t('whatIf.strategy.strategyPath'),
      type: 'line',
      data: props.strategyPoints.map(({ value }) => value),
      smooth: 0.25,
      showSymbol: false,
      lineStyle: { width: 3, color: CHART_COLORS.successDark },
      itemStyle: { color: CHART_COLORS.successDark },
      emphasis: { focus: 'series', lineStyle: { width: 4 } },
    },
  ]
}

function breakdownChartSeries() {
  return breakdownSeriesTypes.value.map(({ id, color, label, labelKey }) => ({
    name: label || t(labelKey || `plan.investments.${id}`),
    type: 'line',
    data: props.strategyPoints.map((point) => point.breakdown?.[id] || 0),
    smooth: 0.2,
    showSymbol: props.strategyPoints.length <= 12,
    symbol: 'circle',
    symbolSize: 5,
    lineStyle: { width: 2, color },
    itemStyle: { color, borderColor: CHART_COLORS.inverse, borderWidth: 1 },
    emphasis: { focus: 'series', lineStyle: { width: 3 } },
  }))
}

function compactValue(value) {
  return new Intl.NumberFormat('en', {
    notation: 'compact',
    style: 'currency',
    currency: workspaceCurrency.value,
    maximumFractionDigits: 1,
  }).format(value)
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.strategy-projection-chart {
  width: 100%;
  height: 18rem;
}

.strategy-projection-chart__note {
  margin: var(--space-1) 0 0;
}

@media (max-width: bp.$content-compact-max) {
  .strategy-projection-chart {
    height: 15rem;
  }
}
</style>
