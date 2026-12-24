<template>
  <div ref="chartElement" class="strategy-retirement-chart" />
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LineChart } from 'echarts/charts'
import {
  AriaComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import {
  formatCompactCurrency,
  formatCurrency,
  formatPercentage,
  workspaceCurrency,
} from '@/utils/formatters'

use([
  LineChart,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  AriaComponent,
  CanvasRenderer,
])

const props = defineProps({
  // Output of `projectRetirement().years`.
  rows: { type: Array, required: true },
  // Calendar year of the first year of retirement.
  startYear: { type: Number, required: true },
  // 'income' (Available income against Cost of Life), 'coverage' or 'portfolio' (Available wealth).
  view: { type: String, default: 'income' },
  ariaLabel: { type: String, default: '' },
})

const { t } = useI18n()
const chartElement = ref(null)
let chart = null
let resizeObserver = null

// The flows (income, cost, coverage) belong to the years of retirement; the portfolio also has the
// balance at the end of the last one, so its axis reaches one year further.
const endYear = computed(() => props.startYear + props.rows.length)
const lastFlowYear = computed(() => endYear.value - 1)

/**
 * Income and cost as points of a continuous year axis. A point is inserted where the lines cross,
 * so the surplus and deficit areas change colour exactly at the intersection.
 */
const incomePoints = computed(() => {
  const points = []
  props.rows.forEach((row, index) => {
    const year = props.startYear + index
    const previous = props.rows[index - 1]
    if (previous) {
      const before = previous.availableIncome - previous.cost
      const after = row.availableIncome - row.cost
      if (before * after < 0) {
        const share = before / (before - after)
        points.push({
          year: year - 1 + share,
          income:
            previous.availableIncome + (row.availableIncome - previous.availableIncome) * share,
          cost: previous.cost + (row.cost - previous.cost) * share,
        })
      }
    }
    points.push({ year, income: row.availableIncome, cost: row.cost })
  })
  return points
})

const rowAtYear = (year) => props.rows[Math.round(year) - props.startYear] ?? null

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

function line(id, name, data, color, extra = {}) {
  return {
    id,
    name,
    type: 'line',
    data,
    showSymbol: false,
    z: 4,
    lineStyle: { width: 3, color },
    itemStyle: { color },
    emphasis: { focus: 'series' },
    ...extra,
  }
}

// An invisible line with a filled area: stacked, the areas fill only the gap between the lines.
function band(id, data, color, stack) {
  return {
    id,
    type: 'line',
    data,
    stack,
    showSymbol: false,
    silent: true,
    tooltip: { show: false },
    lineStyle: { opacity: 0 },
    areaStyle: { color, opacity: 0.16 },
    emphasis: { disabled: true },
  }
}

function incomeSeries() {
  const points = incomePoints.value
  const base = points.map(({ year, income, cost }) => [year, Math.min(income, cost)])
  const surplus = points.map(({ year, income, cost }) => [year, Math.max(0, income - cost)])
  const deficit = points.map(({ year, income, cost }) => [year, Math.max(0, cost - income)])
  return [
    { ...band('base', base, 'transparent', 'gap'), areaStyle: { opacity: 0 } },
    band('surplus', surplus, CHART_COLORS.success, 'gap'),
    band('deficit', deficit, CHART_COLORS.danger, 'gap'),
    line(
      'income',
      t('whatIf.strategy.retirement.chart.income'),
      points.map(({ year, income }) => [year, income]),
      CHART_COLORS.success,
    ),
    line(
      'cost',
      t('whatIf.strategy.retirement.chart.cost'),
      points.map(({ year, cost }) => [year, cost]),
      CHART_COLORS.mutedLight,
    ),
  ]
}

function portfolioSeries() {
  const data = [
    ...props.rows.map((row, index) => [props.startYear + index, row.openingPortfolio]),
    [endYear.value, props.rows.at(-1)?.closingPortfolio ?? 0],
  ]
  return [
    line('portfolio', t('whatIf.strategy.retirement.chart.portfolio'), data, CHART_COLORS.primary),
  ]
}

const COVERAGE_FULLY_FUNDED = 100

// Share of the Cost of Life that the available income covers, year by year.
// Axis range of the coverage view: wide enough for every year and for the 100% line, with some air.
const coverageBounds = computed(() => {
  const values = props.rows
    .filter(({ cost }) => cost > 0)
    .map(({ availableIncome, cost }) => (availableIncome / cost) * 100)
  const low = Math.min(COVERAGE_FULLY_FUNDED, ...values)
  const high = Math.max(COVERAGE_FULLY_FUNDED, ...values)
  const padding = Math.max(5, (high - low) * 0.25)
  // Every candidate step divides 100, so the 100% line always sits on a labelled tick.
  const step =
    [5, 10, 20, 25, 50, 100, 200].find(
      (candidate) => (high - low + 2 * padding) / candidate <= 5,
    ) ?? 500
  return {
    step,
    min: Math.max(0, Math.floor((low - padding) / step) * step),
    max: Math.ceil((high + padding) / step) * step,
  }
})

function coverageSeries() {
  const { min, max } = coverageBounds.value
  const data = props.rows
    .map((row, index) => [
      props.startYear + index,
      row.cost > 0 ? (row.availableIncome / row.cost) * 100 : null,
    ])
    .filter(([, value]) => value != null)
  const last = data.length - 1
  const lastValue = data[last]?.[1]
  return [
    line(
      'coverage',
      t('whatIf.strategy.retirement.chart.coverage'),
      data,
      CHART_COLORS.successDark,
      {
        // The first and last years carry a dot and a label; the rest of the line has no symbols.
        showSymbol: true,
        symbol: 'circle',
        symbolSize: (_value, { dataIndex }) => (dataIndex === 0 || dataIndex === last ? 7 : 0),
        data: data.map((point, index) => {
          if (index === last) {
            return {
              value: point,
              label: {
                show: true,
                position: 'top',
                align: 'right',
                distance: 12,
                offset: [-8, 0],
                formatter: `${Math.round(lastValue)}%`,
                color: CHART_COLORS.successDark,
                fontWeight: 700,
                fontSize: 14,
              },
            }
          }
          if (index === 0) {
            return {
              value: point,
              label: {
                show: true,
                position: 'top',
                align: 'left',
                distance: 12,
                offset: [8, 0],
                formatter: t('whatIf.strategy.retirement.chart.income'),
                color: CHART_COLORS.successDark,
                fontSize: 12,
              },
            }
          }
          return point
        }),
        markArea: {
          silent: true,
          data: [
            [
              {
                yAxis: COVERAGE_FULLY_FUNDED,
                itemStyle: { color: CHART_COLORS.success, opacity: 0.07 },
              },
              { yAxis: max },
            ],
            [
              { yAxis: min, itemStyle: { color: CHART_COLORS.danger, opacity: 0.07 } },
              { yAxis: COVERAGE_FULLY_FUNDED },
            ],
          ],
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: CHART_COLORS.mutedLight, width: 2 },
          data: [
            {
              yAxis: COVERAGE_FULLY_FUNDED,
              label: {
                formatter: t('whatIf.strategy.retirement.chart.cost'),
                position: 'insideStartTop',
                distance: 8,
                padding: [0, 0, 0, 8],
                color: CHART_COLORS.copy,
                fontSize: 12,
              },
            },
          ],
        },
      },
    ),
  ]
}

function tooltipHtml(axisValue) {
  const year = Math.round(axisValue)
  if (props.view === 'portfolio') {
    const row = rowAtYear(year)
    const value = row ? row.openingPortfolio : props.rows.at(-1)?.closingPortfolio
    if (value == null) return ''
    const label =
      year >= endYear.value
        ? t('whatIf.strategy.retirement.chart.tooltip.finalPortfolio')
        : t('whatIf.strategy.retirement.chart.tooltip.portfolio')
    return `<strong>${year}</strong><br/>${label}: <strong>${formatCurrency(value)}</strong>`
  }
  const row = rowAtYear(year)
  if (!row) return ''
  const gap = row.availableIncome - row.cost
  const tooltip = 'whatIf.strategy.retirement.chart.tooltip'
  const coverage =
    row.cost > 0
      ? formatPercentage((row.availableIncome / row.cost) * 100, 0)
      : t('whatIf.strategy.retirement.kpi.coverageNotApplicable')
  return [
    `<strong>${year}</strong>`,
    `${t(`${tooltip}.income`)}: <strong>${formatCurrency(row.availableIncome)}</strong>`,
    `${t(`${tooltip}.cost`)}: <strong>${formatCurrency(row.cost)}</strong>`,
    `${t(gap >= 0 ? `${tooltip}.surplus` : `${tooltip}.deficit`)}: <strong>${formatCurrency(Math.abs(gap))}</strong>`,
    `${t(`${tooltip}.coverage`)}: <strong>${coverage}</strong>`,
  ].join('<br/>')
}

function renderChart() {
  if (!chart) return
  const income = props.view === 'income'
  const coverage = props.view === 'coverage'
  chart.setOption(
    {
      animationDuration: 350,
      aria: {
        enabled: true,
        label: { description: props.ariaLabel || t('whatIf.strategy.retirement.chart.aria') },
      },
      grid: { top: 50, right: 18, bottom: 28, left: 62 },
      legend: {
        show: income,
        data: income
          ? [
              t('whatIf.strategy.retirement.chart.income'),
              t('whatIf.strategy.retirement.chart.cost'),
            ]
          : [],
        top: 4,
        left: 8,
        itemWidth: 18,
        itemHeight: 8,
        textStyle: { color: CHART_COLORS.copy, fontSize: 11 },
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        textStyle: { color: CHART_COLORS.inverse },
        formatter: (items) => tooltipHtml(items[0]?.axisValue),
      },
      xAxis: {
        type: 'value',
        min: props.startYear,
        max: props.view === 'portfolio' ? endYear.value : lastFlowYear.value,
        minInterval: 1,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: CHART_COLORS.axis } },
        splitLine: { show: false },
        axisLabel: { color: CHART_COLORS.mutedLight, formatter: (value) => `${Math.round(value)}` },
      },
      yAxis: {
        type: 'value',
        // Both zoom in on their own range; coverage always includes the 100% line.
        ...(coverage
          ? {
              min: coverageBounds.value.min,
              max: coverageBounds.value.max,
              interval: coverageBounds.value.step,
            }
          : { scale: true, boundaryGap: ['10%', '10%'] }),
        splitNumber: 4,
        axisLabel: {
          color: CHART_COLORS.mutedLight,
          formatter: coverage ? (value) => `${value}%` : formatCompactCurrency,
        },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: income ? incomeSeries() : coverage ? coverageSeries() : portfolioSeries(),
    },
    true,
  )
}
</script>

<style scoped>
/* Fills the height its container gives it (the assumptions column on desktop). */
.strategy-retirement-chart {
  width: 100%;
  height: 100%;
  min-height: 18rem;
}

@media (max-width: 760px) {
  .strategy-retirement-chart {
    min-height: 15rem;
  }
}
</style>
