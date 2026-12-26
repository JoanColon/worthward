<template>
  <div ref="chartElement" class="strategy-monte-carlo-chart" />
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { currentFinancialYear } from '../../../functions/shared/positions/annual-projection.js'
import { calendarYearAtMonth, projectionMonthDate } from '@/utils/chart-time-axis'
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthYear,
  workspaceCurrency,
} from '@/utils/formatters'

use([LineChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  // One entry per year: { month, p10, p25, p50, p75, p90 }, already in the selected money basis.
  points: { type: Array, required: true },
  deterministicValues: { type: Array, required: true },
  ariaLabel: { type: String, required: true },
  // Calendar year of month 0; the current financial year unless a retirement starts later.
  startYear: { type: Number, default: null },
  // Valuation date (YYYY-MM-DD): the tooltip names the month each point really is.
  asOfDate: { type: String, default: '' },
})

const { t } = useI18n()
const chartElement = ref(null)
let chart = null
let resizeObserver = null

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
  () => [
    props.points,
    props.deterministicValues,
    props.ariaLabel,
    props.startYear,
    props.asOfDate,
    workspaceCurrency.value,
  ],
  () => nextTick(renderChart),
)

// A band is an invisible line at its lower bound with the height of the band stacked on top.
function bandSeries(id, name, lower, upper, opacity) {
  const shared = {
    type: 'line',
    stack: id,
    stackStrategy: 'all',
    showSymbol: false,
    silent: true,
    lineStyle: { opacity: 0 },
    emphasis: { disabled: true },
  }
  return [
    { ...shared, id: `${id}-base`, data: props.points.map((point) => point[lower]) },
    {
      ...shared,
      id,
      name,
      // Without a lower bound (trajectories that are no longer viable) there is no band to draw.
      data: props.points.map((point) =>
        point[lower] == null || point[upper] == null ? null : point[upper] - point[lower],
      ),
      itemStyle: { color: CHART_COLORS.primary, opacity: opacity * 2 },
      areaStyle: { color: CHART_COLORS.primary, opacity },
    },
  ]
}

function lineSeries(id, name, data, color, type) {
  return {
    id,
    name,
    type: 'line',
    data,
    showSymbol: false,
    z: 4,
    lineStyle: { width: type === 'solid' ? 3 : 2, color, type },
    itemStyle: { color },
  }
}

function tooltipHtml(index, startYear) {
  const point = props.points[index]
  if (!point) return ''
  const rows = [
    ['p90', point.p90],
    ['p75', point.p75],
    ['p50', point.p50],
    ['p25', point.p25],
    ['p10', point.p10],
    ['deterministic', props.deterministicValues[index]],
  ].map(
    ([key, value]) =>
      `${t(`whatIf.strategy.monteCarlo.tooltip.${key}`)}: <strong>${value == null ? t('whatIf.strategy.monteCarlo.notViable') : formatCurrency(value)}</strong>`,
  )
  const date = projectionMonthDate(props.asOfDate, point.month)
  const title = date ? formatMonthYear(date) : calendarYearAtMonth(startYear, point.month)
  return [`<strong>${title}</strong>`, ...rows].join('<br/>')
}

function renderChart() {
  if (!chart) return
  const startYear = props.startYear ?? currentFinancialYear()
  const years = props.points.map(({ month }) => calendarYearAtMonth(startYear, month))
  const names = {
    outer: t('whatIf.strategy.monteCarlo.outerBand'),
    inner: t('whatIf.strategy.monteCarlo.innerBand'),
    median: t('whatIf.strategy.monteCarlo.medianLine'),
    deterministic: t('whatIf.strategy.monteCarlo.deterministicLine'),
  }
  chart.setOption(
    {
      animationDuration: 350,
      aria: { enabled: true, label: { description: props.ariaLabel } },
      grid: { top: 50, right: 18, bottom: 28, left: 62 },
      legend: {
        type: 'scroll',
        top: 4,
        left: 8,
        right: 8,
        itemWidth: 18,
        itemHeight: 8,
        data: Object.values(names),
        textStyle: { color: CHART_COLORS.copy, fontSize: 11 },
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        textStyle: { color: CHART_COLORS.inverse },
        formatter: (items) => tooltipHtml(items[0]?.dataIndex, startYear),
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
        axisLabel: { color: CHART_COLORS.mutedLight, formatter: formatCompactCurrency },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: [
        ...bandSeries('outer', names.outer, 'p10', 'p90', 0.12),
        ...bandSeries('inner', names.inner, 'p25', 'p75', 0.2),
        lineSeries(
          'median',
          names.median,
          props.points.map(({ p50 }) => p50),
          CHART_COLORS.primary,
          'solid',
        ),
        lineSeries(
          'deterministic',
          names.deterministic,
          props.deterministicValues,
          CHART_COLORS.successDark,
          'dashed',
        ),
      ],
    },
    true,
  )
}
</script>

<style scoped>
.strategy-monte-carlo-chart {
  width: 100%;
  height: 18rem;
}
</style>
