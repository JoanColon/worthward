<template>
  <div class="evolution-chart-shell">
    <div ref="chartElement" class="evolution-chart" />
    <div v-if="!hasData" class="evolution-chart-empty">
      <q-icon name="timeline" size="1.8rem" />
      <span>{{ emptyLabel }}</span>
    </div>
    <p v-if="hasData && axisStart != null" class="evolution-chart-axis-note app-caption">
      <q-icon name="vertical_align_bottom" />
      {{ t('progress.evolution.axisStartsAt', { value: formatValue(axisStart) }) }}
    </p>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BarChart, LineChart } from 'echarts/charts'
import {
  AriaComponent,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'

use([
  BarChart,
  LineChart,
  GridComponent,
  MarkLineComponent,
  TooltipComponent,
  AriaComponent,
  CanvasRenderer,
])

const props = defineProps({
  // 'bridge' (waterfall), 'trend' (lines / grouped bars) or 'composition' (stacked areas).
  mode: { type: String, required: true },
  points: { type: Array, default: () => [] },
  series: { type: Array, default: () => [] },
  bridge: { type: Array, default: () => [] },
  startValue: { type: Number, default: 0 },
  endValue: { type: Number, default: 0 },
  startLabel: { type: String, default: '' },
  endLabel: { type: String, default: '' },
  valueType: { type: String, default: 'currency' },
  periodType: { type: String, default: 'month' },
  projectedLabel: { type: String, default: '' },
  estimatedLabel: { type: String, default: '' },
  // Lets the Y axis start above zero so small changes stay visible; always disclosed.
  adaptiveAxis: { type: Boolean, default: false },
  ariaLabel: { type: String, required: true },
  emptyLabel: { type: String, required: true },
})

const COMPACT_WIDTH = 520
const { locale, t } = useI18n()
const chartElement = ref(null)
const axisStart = ref(null)
const hasData = computed(() =>
  props.mode === 'bridge'
    ? Boolean(props.bridge.length || props.startValue || props.endValue)
    : Boolean(props.points.length),
)
let chart = null
let resizeObserver = null
let compactLayout = false

onMounted(() => {
  chart = init(chartElement.value)
  compactLayout = isCompact()
  resizeObserver = new ResizeObserver(() => {
    const nextCompact = isCompact()
    chart?.resize()
    if (nextCompact !== compactLayout) renderChart()
  })
  resizeObserver.observe(chartElement.value)
  renderChart()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
})

watch(
  () => [
    props.mode,
    props.points,
    props.series,
    props.bridge,
    props.startValue,
    props.endValue,
    props.ariaLabel,
    props.adaptiveAxis,
    locale.value,
  ],
  () => nextTick(renderChart),
  { deep: true },
)

function chartWidth() {
  return chartElement.value?.clientWidth || 0
}

function isCompact() {
  return chartWidth() <= COMPACT_WIDTH
}

function renderChart() {
  if (!chart) return
  axisStart.value = null
  if (!hasData.value) {
    chart.clear()
    return
  }
  compactLayout = isCompact()
  chart.setOption(props.mode === 'bridge' ? bridgeOptions() : timeSeriesOptions(), true)
}

function baseOptions() {
  return {
    animationDuration: 450,
    aria: { enabled: true, decal: { show: false }, label: { description: props.ariaLabel } },
    // containLabel keeps axis text inside the canvas, so no fixed left gutter is needed.
    grid: { top: 16, right: 10, bottom: 4, left: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: CHART_COLORS.ink,
      borderWidth: 0,
      padding: [8, 10],
      textStyle: { color: CHART_COLORS.inverse, fontSize: 12 },
      extraCssText: 'max-width: min(18rem, 90vw); white-space: normal;',
    },
    yAxis: {
      type: 'value',
      splitNumber: compactLayout ? 3 : 4,
      axisLabel: { color: CHART_COLORS.muted, fontSize: 11, formatter: compactValue },
      splitLine: { lineStyle: { color: CHART_COLORS.grid } },
    },
  }
}

// Round step so the adaptive minimum lands on a readable tick.
function niceStep(range) {
  const raw = Math.max(range, Number.EPSILON) / 4
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  return (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude
}

// Returns a non-zero axis minimum only when every value is positive and the movement is small
// next to the level, so the scale never hides a sign change or exaggerates large moves.
function adaptiveMinimum(values) {
  const finite = values.filter(Number.isFinite)
  if (!finite.length) return null
  const min = Math.min(...finite)
  const max = Math.max(...finite)
  if (min <= 0) return null
  const span = max - min
  if (span > max * 0.6) return null
  const range = span || max * 0.2
  const step = niceStep(range * 2)
  const floor = Math.floor((min - range * 0.6) / step) * step
  return floor > 0 ? floor : null
}

function bridgeOptions() {
  const compact = compactLayout
  const labels = [props.startLabel, ...props.bridge.map(({ label }) => label), props.endLabel]
  // Every bar is described by the interval it spans, so negative balances and zero crossings
  // are drawn from the same data. Totals span from zero; changes span from the running value.
  const spans = [{ from: 0, to: props.startValue, color: CHART_COLORS.ink }]
  const path = [props.startValue]
  let running = props.startValue
  for (const item of props.bridge) {
    const next = running + item.value
    spans.push({
      from: running,
      to: next,
      color: item.value >= 0 ? CHART_COLORS.success : CHART_COLORS.danger,
    })
    path.push(next)
    running = next
  }
  spans.push({ from: 0, to: props.endValue, color: CHART_COLORS.ink })
  path.push(props.endValue)

  const axisMin = adaptiveMinimum(path)
  axisStart.value = axisMin
  const part = (span, sign) => {
    const lo = Math.min(span.from, span.to)
    const hi = Math.max(span.from, span.to)
    if (sign > 0) return hi > 0 ? { base: Math.max(lo, 0), size: hi - Math.max(lo, 0) } : null
    return lo < 0 ? { base: Math.min(hi, 0), size: lo - Math.min(hi, 0) } : null
  }
  const positive = spans.map((span) => part(span, 1))
  const negative = spans.map((span) => part(span, -1))
  const slot = Math.max(chartWidth() - 56, 120) / labels.length

  const labelFor = (index) => {
    if (index === 0) return compactValue(props.startValue)
    if (index === labels.length - 1) return compactValue(props.endValue)
    return signedCompact(props.bridge[index - 1]?.value || 0)
  }
  const visible = (parts, position) => ({
    type: 'bar',
    stack: 'bridge',
    barMaxWidth: 56,
    data: parts.map((entry, index) =>
      entry
        ? {
            value: entry.size,
            itemStyle: { color: spans[index].color },
            label: {
              show: true,
              position,
              color: CHART_COLORS.ink,
              fontWeight: 650,
              fontSize: 10,
              formatter: () => labelFor(index),
            },
          }
        : { value: 0, label: { show: false } },
    ),
  })
  const hidden = (parts) => ({
    type: 'bar',
    stack: 'bridge',
    silent: true,
    data: parts.map((entry) => entry?.base || 0),
    itemStyle: { color: 'transparent' },
    emphasis: { disabled: true },
  })

  return {
    ...baseOptions(),
    grid: { ...baseOptions().grid, top: 22 },
    yAxis: { ...baseOptions().yAxis, min: axisMin ?? undefined },
    tooltip: {
      ...baseOptions().tooltip,
      formatter(items) {
        const index = items?.[0]?.dataIndex || 0
        const value =
          index === 0
            ? props.startValue
            : index === labels.length - 1
              ? props.endValue
              : props.bridge[index - 1]?.value || 0
        const signed = index > 0 && index < labels.length - 1
        return `<strong>${labels[index]}</strong><br/>${signed ? signedCurrency(value) : formatCurrency(value)}`
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisTick: { show: false },
      axisLine: { onZero: false, lineStyle: { color: CHART_COLORS.axisSoft } },
      axisLabel: {
        color: CHART_COLORS.copy,
        fontSize: 10,
        interval: 0,
        margin: 8,
        width: Math.floor(slot) - 2,
        overflow: compact ? 'truncate' : 'break',
        lineHeight: 12,
        formatter: (value, index) =>
          index === 0 || index === labels.length - 1 || !compact ? value : wrapLabel(value, slot),
      },
    },
    series: [
      hidden(positive),
      hidden(negative),
      {
        ...visible(positive, 'top'),
        markLine: {
          silent: true,
          symbol: 'none',
          label: { show: false },
          lineStyle: { color: CHART_COLORS.axis, width: 1 },
          data: axisMin == null ? [{ yAxis: 0 }] : [],
        },
      },
      visible(negative, 'bottom'),
    ],
  }
}

// Mobile bridge labels: one word per line, shortened to the slot, never rotated.
function wrapLabel(label, slot) {
  const maxChars = Math.max(Math.floor(slot / 5.4), 4)
  return String(label)
    .split(/\s+/)
    .slice(0, 3)
    .map((word) => (word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word))
    .join('\n')
}

function timeSeriesOptions() {
  const stacked = props.mode === 'composition'
  const hasBars = props.series.some(({ type }) => type === 'bar')
  const values = props.series.flatMap((item) =>
    props.points.map((point) => Number(point[item.key]) || 0),
  )
  const axisMin = props.adaptiveAxis && !hasBars && !stacked ? adaptiveMinimum(values) : null
  axisStart.value = axisMin
  const hasNegative = values.some((value) => value < 0)
  const single = props.points.length === 1

  return {
    ...baseOptions(),
    yAxis: { ...baseOptions().yAxis, min: axisMin ?? undefined },
    tooltip: {
      ...baseOptions().tooltip,
      formatter(items) {
        const allValues = Array.isArray(items) ? items : [items]
        const shown =
          props.periodType === 'year'
            ? allValues
            : allValues.filter((item) => Number(item.data?.value ?? item.data) !== 0)
        const point = props.points[shown[0]?.dataIndex]
        return `<strong>${formatPeriod(shown[0]?.axisValue, point)}</strong><br/>${shown
          .map(
            (item) =>
              `${item.marker}<span style="display:inline-block;min-width:6.5rem">${item.seriesName}</span> <strong>${formatValue(item.data?.value ?? item.data)}</strong>`,
          )
          .join('<br/>')}`
      },
    },
    xAxis: {
      type: 'category',
      boundaryGap: hasBars,
      data: props.points.map(({ period }) => period),
      axisLine: { onZero: false, lineStyle: { color: CHART_COLORS.axisSoft } },
      axisTick: { show: false },
      axisLabel: {
        color: CHART_COLORS.muted,
        fontSize: 11,
        hideOverlap: true,
        margin: 10,
        lineHeight: 13,
        formatter: (value, index) => shortPeriod(value, props.points[index]),
      },
    },
    series: props.series.map((item, seriesIndex) => {
      const isBar = item.type === 'bar'
      const isArea = stacked && item.section
      return {
        name: item.name,
        type: isBar ? 'bar' : 'line',
        data: props.points.map((point) => {
          const value = Number(point[item.key]) || 0
          return isBar ? { value, itemStyle: barStyle(item.color, point) } : value
        }),
        stack: isArea ? item.section : undefined,
        smooth: isBar ? false : 0.2,
        // Points only appear while hovering; permanent markers add noise on long ranges.
        showSymbol: false,
        symbolSize: 7,
        z: isArea ? 2 : 4,
        barMaxWidth: single ? 56 : 30,
        barGap: '12%',
        barCategoryGap: '34%',
        lineStyle: { width: isArea ? 1.5 : 2.5, color: item.color },
        itemStyle: { color: item.color, borderColor: CHART_COLORS.inverse, borderWidth: 1 },
        areaStyle: isArea
          ? { opacity: 0.65 }
          : item.area
            ? { color: item.area, opacity: 0.35 }
            : undefined,
        emphasis: { focus: isArea ? 'series' : 'none' },
        markLine:
          seriesIndex === 0 && hasNegative
            ? {
                silent: true,
                symbol: 'none',
                label: { show: false },
                lineStyle: { color: CHART_COLORS.axis, width: 1 },
                data: [{ yAxis: 0 }],
              }
            : undefined,
      }
    }),
  }
}

// Projected and model-estimated years keep the series colour but read as provisional.
function barStyle(color, point) {
  const provisional = point?.projected || point?.estimatedFromModel
  return provisional
    ? {
        color,
        opacity: 0.5,
        borderColor: color,
        borderWidth: 1,
        borderType: 'dashed',
        borderRadius: [4, 4, 0, 0],
      }
    : { color, borderRadius: [4, 4, 0, 0] }
}

function formatValue(value) {
  return props.valueType === 'years'
    ? t('progress.yearsValue', {
        value: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value),
      })
    : formatCurrency(value)
}

function compactValue(value) {
  if (props.valueType === 'years') {
    return `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value)}y`
  }
  return new Intl.NumberFormat(locale.value, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value)
}

function signedCompact(value) {
  return `${value >= 0 ? '+' : '−'}${compactValue(Math.abs(value))}`
}

function signedCurrency(value) {
  return `${value >= 0 ? '+' : '−'}${formatCurrency(Math.abs(value))}`
}

function periodStatus(point) {
  if (point?.projected && props.projectedLabel) return props.projectedLabel
  if (point?.estimatedFromModel && props.estimatedLabel) return props.estimatedLabel
  return ''
}

function shortPeriod(period, point) {
  if (props.periodType === 'year') {
    const status = periodStatus(point)
    return status ? `${period}\n${status}` : String(period)
  }
  const [year, month] = String(period).split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'short', year: '2-digit' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}

function formatPeriod(period, point) {
  if (props.periodType === 'year') {
    const status = periodStatus(point)
    return status ? `${period} · ${status}` : String(period)
  }
  const [year, month] = String(period).split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}
</script>

<style scoped>
.evolution-chart-shell {
  position: relative;
  min-width: 0;
}

.evolution-chart {
  width: 100%;
  height: 19rem;
}

.evolution-chart-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 0.65rem;
  color: var(--color-muted);
  font-size: 0.88rem;
}

.evolution-chart-axis-note {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin: var(--space-1) 0 0;
}

@media (max-width: 760px) {
  .evolution-chart {
    height: 15.5rem;
  }
}
</style>
