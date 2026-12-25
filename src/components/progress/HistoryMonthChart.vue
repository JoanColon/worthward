<template>
  <div class="history-chart">
    <div ref="chartElement" class="history-chart__plot" role="img" :aria-label="ariaLabel" />
    <!-- The month buttons are the keyboard and touch selector; they align with the bar columns. -->
    <div class="history-chart__months">
      <button
        v-for="month in months"
        :key="month.key"
        type="button"
        class="history-chart__month"
        :class="[
          `history-chart__month--${month.state}`,
          { 'history-chart__month--selected': isSelected(month) },
        ]"
        :disabled="!month.selectable"
        :aria-pressed="month.selectable ? isSelected(month) : undefined"
        :aria-label="monthAria(month)"
        @click="$emit('select', month.key)"
      >
        {{ shortMonth(month.key) }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BarChart } from 'echarts/charts'
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'

use([BarChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  year: { type: Number, required: true },
  months: { type: Array, required: true },
  selectedMonth: { type: String, default: null },
  // `year` highlights every included month instead of only the selected one.
  mode: { type: String, default: 'month' },
  ariaLabel: { type: String, required: true },
})
const emit = defineEmits(['select'])

const { t, locale } = useI18n()
const chartElement = ref(null)
let chart = null
let resizeObserver = null

const isSelected = (month) =>
  props.mode === 'year' ? month.included : month.key === props.selectedMonth

function monthDate(key) {
  return new Date(Date.UTC(props.year, Number(key) - 1, 1))
}
function shortMonth(key) {
  return new Intl.DateTimeFormat(locale.value, { month: 'short', timeZone: 'UTC' }).format(
    monthDate(key),
  )
}
function longMonth(key) {
  return new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' }).format(
    monthDate(key),
  )
}
function monthAria(month) {
  return t('progress.history.chart.monthAria', {
    month: longMonth(month.key),
    year: props.year,
    state: t(`progress.history.chart.states.${month.state}`),
  })
}

onMounted(() => {
  chart = init(chartElement.value)
  chart.on('click', ({ dataIndex }) => {
    const month = props.months[dataIndex]
    if (month?.selectable) emit('select', month.key)
  })
  resizeObserver = new ResizeObserver(() => chart?.resize())
  resizeObserver.observe(chartElement.value)
  render()
})
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
})
watch(
  () => [props.months, props.selectedMonth, props.mode, props.ariaLabel, locale.value],
  () => nextTick(render),
  { deep: true },
)

function render() {
  if (!chart) return
  const peak = Math.max(0, ...props.months.map(({ value }) => Number(value) || 0))
  chart.setOption(
    {
      animationDuration: 300,
      aria: { enabled: true, decal: { show: false }, label: { description: props.ariaLabel } },
      grid: { top: 6, right: 0, bottom: 0, left: 0 },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        padding: [8, 10],
        textStyle: { color: CHART_COLORS.inverse, fontSize: 14 },
        formatter: ({ dataIndex }) =>
          `${longMonth(props.months[dataIndex].key)}<br/><b>${formatCurrency(props.months[dataIndex].value)}</b>`,
      },
      xAxis: {
        type: 'category',
        data: props.months.map(({ key }) => key),
        axisLabel: { show: false },
        axisTick: { show: false },
        axisLine: { lineStyle: { color: CHART_COLORS.axisSoft } },
      },
      yAxis: { type: 'value', show: false, min: 0, max: peak || 1 },
      series: [
        {
          type: 'bar',
          barWidth: '72%',
          barMinHeight: 2,
          // Months without a record or in the future carry no value, so no bar is drawn.
          data: props.months.map((month) => ({
            value: month.selectable ? month.value : null,
            itemStyle: barStyle(month),
          })),
        },
      ],
    },
    true,
  )
}

function barStyle(month) {
  const color = month.state === 'open' ? CHART_COLORS.warning : CHART_COLORS.primary
  return {
    color,
    opacity: isSelected(month) ? 1 : 0.35,
    borderRadius: [4, 4, 0, 0],
    ...(month.state === 'open'
      ? { borderColor: color, borderWidth: 1.5, borderType: 'dashed' }
      : {}),
  }
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.history-chart {
  min-width: 0;
}

.history-chart__plot {
  width: 100%;
  height: 10.5rem;
}

.history-chart__months {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
}

.history-chart__month {
  min-width: 0;
  min-height: var(--touch-target-min);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-muted);
  font: inherit;
  font-size: 0.6875rem;
  cursor: pointer;
}

.history-chart__month--selected {
  color: var(--color-primary);
  font-weight: var(--font-weight-bold);
}

.history-chart__month:disabled {
  cursor: default;
  opacity: 0.45;
}

.history-chart__month:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}

@media (min-width: bp.$sm-max + 1px) {
  .history-chart__plot {
    height: 12rem;
  }

  .history-chart__month {
    font-size: 0.75rem;
  }
}
</style>
