<template>
  <div class="chart-shell" :class="{ 'chart-shell--empty': !loading && !error && !points.length }">
    <div ref="chartElement" class="net-worth-chart" />

    <div v-if="loading" class="chart-state">
      <q-spinner color="primary" size="1.8rem" />
      <span>{{ t('dashboard.financialPosition.historyLoading') }}</span>
    </div>
    <div v-else-if="error" class="chart-state error-state">
      <q-icon name="error_outline" size="1.6rem" />
      <span>{{ t('dashboard.financialPosition.historyError') }}</span>
    </div>
    <div v-else-if="!points.length" class="chart-state empty-state">
      <div class="empty-icon"><q-icon name="show_chart" /></div>
      <strong>{{ t('dashboard.financialPosition.historyEmptyTitle') }}</strong>
      <span>{{ t('dashboard.financialPosition.historyEmptyDescription') }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'

use([LineChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  points: { type: Array, required: true },
  loading: { type: Boolean, default: false },
  error: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const chartElement = ref(null)
const periods = computed(() => props.points.map((point) => point.period))
let chart = null
let resizeObserver = null

onMounted(() => {
  chart = init(chartElement.value)
  resizeObserver = new ResizeObserver(() => {
    chart?.resize()
    renderChart()
  })
  resizeObserver.observe(chartElement.value)
  renderChart()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
})

watch(
  () => [props.points, locale.value],
  () => nextTick(renderChart),
  { deep: true },
)

function renderChart() {
  if (!chart) return
  if (!props.points.length) {
    chart.clear()
    return
  }

  const compact = chartElement.value?.clientWidth < 480

  chart.setOption(
    {
      animationDuration: 500,
      aria: {
        enabled: true,
        decal: { show: false },
        label: {
          description: t('dashboard.financialPosition.chartAria'),
        },
      },
      grid: {
        top: compact ? 8 : 20,
        right: compact ? 4 : 12,
        bottom: compact ? 28 : 38,
        left: compact ? 44 : 66,
      },
      legend: { show: false },
      tooltip: {
        trigger: 'axis',
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        padding: [9, 12],
        textStyle: { color: CHART_COLORS.inverse, fontSize: 14 },
        formatter: formatTooltip,
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: periods.value,
        axisLine: { lineStyle: { color: CHART_COLORS.axisSoft } },
        axisTick: { show: false },
        axisLabel: {
          color: CHART_COLORS.copy,
          fontSize: 11,
          fontWeight: 500,
          hideOverlap: false,
          interval: 0,
          margin: 12,
          formatter: (value, index) => axisLabel(value, index, compact),
        },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitNumber: 4,
        axisLabel: {
          color: CHART_COLORS.copy,
          fontSize: 11,
          fontWeight: 500,
          formatter: compactCurrency,
        },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: netWorthChartSeries(),
    },
    true,
  )
}

function netWorthChartSeries() {
  return [
    {
      name: t('dashboard.financialPosition.netWorth'),
      type: 'line',
      data: props.points.map((point) => point.value),
      smooth: false,
      symbol: 'none',
      showSymbol: false,
      lineStyle: { width: 3, color: CHART_COLORS.primary },
      itemStyle: { color: CHART_COLORS.primary },
      emphasis: { focus: 'series' },
    },
  ]
}

function formatTooltip(points) {
  const values = Array.isArray(points) ? points : [points]
  const lines = values.map(
    (point) =>
      `${point.marker}<span style="display:inline-block;min-width:8rem">${point.seriesName}</span> <strong>${formatCurrency(point.data)}</strong>`,
  )
  return `<strong>${formatPeriod(values[0]?.axisValue)}</strong><br/>${lines.join('<br/>')}`
}

function axisLabel(period, index, compact = false) {
  if (compact && periods.value.length > 4) {
    const lastIndex = periods.value.length - 1
    const visibleIndexes = [
      0,
      Math.round(lastIndex / 3),
      Math.round((lastIndex * 2) / 3),
      lastIndex,
    ]
    if (!visibleIndexes.includes(index)) return ''
  }
  if (periods.value.length <= 18) return shortPeriod(period)
  return period.endsWith('-01') || index === 0 ? period.slice(0, 4) : ''
}

function shortPeriod(period) {
  const [year, month] = period.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'short', year: '2-digit' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}

function formatPeriod(period) {
  const [year, month] = period.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}

function compactCurrency(value) {
  return new Intl.NumberFormat(locale.value, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value)
}
</script>

<style scoped lang="scss">
.chart-shell {
  position: relative;
  min-width: 0;
  min-height: 15.5rem;
}

.net-worth-chart {
  width: 100%;
  height: 15.5rem;
}

.chart-shell--empty,
.chart-shell--empty .net-worth-chart {
  min-height: 8.5rem;
  height: 8.5rem;
}

.chart-state {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 0.45rem;
  padding: 1.5rem;
  border-radius: var(--radius-md);
  background: var(--color-surface-soft);
  color: var(--color-copy);
  text-align: center;
}

.chart-state strong {
  color: var(--color-ink);
  font-size: 1rem;
}

.chart-state span {
  max-width: 22rem;
  font-size: 0.82rem;
  line-height: 1.45;
}

.empty-icon {
  display: grid;
  place-items: center;
  width: 3rem;
  height: 3rem;
  margin-bottom: 0.2rem;
  border-radius: 50%;
  background: var(--color-green-soft);
  color: var(--color-success-dark);
  font-size: 1.45rem;
}

.error-state {
  color: var(--color-danger-dark);
}
</style>
