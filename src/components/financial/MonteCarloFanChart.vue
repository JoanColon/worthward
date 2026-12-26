<template>
  <div class="monte-carlo-fan-chart">
    <ul class="monte-carlo-fan-chart__legend app-caption" aria-hidden="true">
      <li v-for="key in ['outerBand', 'innerBand', 'medianLine', 'deterministicLine']" :key="key">
        <i :class="`is-${key}`" />{{ t(`monteCarlo.chart.${key}`) }}
      </li>
    </ul>
    <div ref="chartElement" class="monte-carlo-fan-chart__plot" />
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { yearAxisLabels } from '@/domain/financial/monte-carlo-view'
import { formatCompactCurrency, formatCurrency, workspaceCurrency } from '@/utils/formatters'

use([LineChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer])

const COMPACT_WIDTH = 480

const props = defineProps({
  // One entry per year: { year, p10, p25, p50, p75, p90 }, `year` being the calendar one.
  points: { type: Array, required: true },
  deterministicValues: { type: Array, required: true },
  // Tooltip title of each point.
  pointTitles: { type: Array, required: true },
  ariaLabel: { type: String, required: true },
})

const { t } = useI18n()
const chartElement = ref(null)
let chart = null
let resizeObserver = null
let compact = false

onMounted(() => {
  chart = init(chartElement.value)
  resizeObserver = new ResizeObserver(() => {
    chart?.resize()
    if (chart && compact !== chart.getWidth() < COMPACT_WIDTH) renderChart()
  })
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
    props.pointTitles,
    props.ariaLabel,
    workspaceCurrency.value,
  ],
  () => nextTick(renderChart),
)

// A band is an invisible line at its lower bound with the height of the band stacked on top.
function bandSeries(id, lower, upper, opacity) {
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
      // Without a lower bound (trajectories that are no longer viable) there is no band to draw.
      data: props.points.map((point) =>
        point[lower] == null || point[upper] == null ? null : point[upper] - point[lower],
      ),
      areaStyle: { color: CHART_COLORS.primary, opacity },
    },
  ]
}

function lineSeries(id, data, color, type) {
  return {
    id,
    type: 'line',
    data,
    showSymbol: false,
    z: 4,
    lineStyle: { width: type === 'solid' ? 3 : 2, color, type },
    itemStyle: { color },
  }
}

function tooltipHtml(index) {
  const point = props.points[index]
  if (!point) return ''
  const rows = [
    ...['p90', 'p75', 'p50', 'p25', 'p10'].map((key) => [key, point[key]]),
    ['deterministic', props.deterministicValues[index]],
  ].map(
    ([key, value]) =>
      `${t(`monteCarlo.tooltip.${key}`)}: <strong>${value == null ? t('monteCarlo.notViable') : formatCurrency(value)}</strong>`,
  )
  return [`<strong>${props.pointTitles[index]}</strong>`, ...rows].join('<br/>')
}

function renderChart() {
  if (!chart) return
  compact = chart.getWidth() < COMPACT_WIDTH
  const labels = yearAxisLabels(props.points.length, compact)
  chart.setOption(
    {
      animationDuration: 350,
      aria: { enabled: true, label: { description: props.ariaLabel } },
      grid: { top: 12, right: 18, bottom: 28, left: 54 },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        textStyle: { color: CHART_COLORS.inverse },
        formatter: (items) => tooltipHtml(items[0]?.dataIndex),
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: props.points.map(({ year }) => year),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: CHART_COLORS.axis } },
        axisLabel: { color: CHART_COLORS.mutedLight, interval: (index) => labels[index] },
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: {
          color: CHART_COLORS.mutedLight,
          formatter: (value) => formatCompactCurrency(value),
        },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: [
        ...bandSeries('outer', 'p10', 'p90', 0.12),
        ...bandSeries('inner', 'p25', 'p75', 0.2),
        lineSeries(
          'median',
          props.points.map(({ p50 }) => p50),
          CHART_COLORS.primary,
          'solid',
        ),
        lineSeries('deterministic', props.deterministicValues, CHART_COLORS.successDark, 'dashed'),
      ],
    },
    true,
  )
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.monte-carlo-fan-chart {
  display: grid;
  // The canvas must not keep the column from shrinking.
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-2);
}
.monte-carlo-fan-chart__legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-1) var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}
.monte-carlo-fan-chart__legend li {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.monte-carlo-fan-chart__legend i {
  flex: 0 0 auto;
  width: 1.25rem;
  height: 0.625rem;
  border-radius: 0.125rem;
}
// The inner band is drawn over the outer one, so its sample adds both opacities.
.monte-carlo-fan-chart__legend .is-outerBand {
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
}
.monte-carlo-fan-chart__legend .is-innerBand {
  background: color-mix(in srgb, var(--color-primary) 30%, transparent);
}
.monte-carlo-fan-chart__legend :is(.is-medianLine, .is-deterministicLine) {
  height: 0;
  border-radius: 0;
}
.monte-carlo-fan-chart__legend .is-medianLine {
  border-top: 3px solid var(--color-primary);
}
.monte-carlo-fan-chart__legend .is-deterministicLine {
  border-top: 2px dashed var(--color-success-dark);
}
.monte-carlo-fan-chart__plot {
  width: 100%;
  height: 17rem;
}

@media (max-width: bp.$content-compact-max) {
  .monte-carlo-fan-chart__legend {
    justify-content: flex-start;
  }
  .monte-carlo-fan-chart__plot {
    height: 13rem;
  }
}
</style>
