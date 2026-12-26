<template>
  <div ref="chartElement" class="retirement-funding-probability-chart" />
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS } from '@/config/chart-theme'
import { yearAxisLabels } from '@/domain/financial/monte-carlo-view'

use([LineChart, GridComponent, TooltipComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  // Fraction of the simulations that funded every year so far, from year 0 to the last one.
  probabilities: { type: Array, required: true },
  // Calendar year of each point.
  years: { type: Array, required: true },
  // Tooltip title of each point.
  pointTitles: { type: Array, required: true },
  valueLabel: { type: String, required: true },
  formatValue: { type: Function, required: true },
  ariaLabel: { type: String, required: true },
})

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
  () => [props.probabilities, props.years, props.pointTitles, props.ariaLabel],
  () => nextTick(renderChart),
)

function tooltipHtml([item]) {
  const probability = props.probabilities[item?.dataIndex]
  if (probability == null) return ''
  return `<strong>${props.pointTitles[item.dataIndex]}</strong><br/>${props.valueLabel}: <strong>${props.formatValue(probability)}</strong>`
}

function renderChart() {
  if (!chart) return
  const labels = yearAxisLabels(props.years.length)
  chart.setOption(
    {
      animationDuration: 350,
      aria: { enabled: true, label: { description: props.ariaLabel } },
      grid: { top: 12, right: 18, bottom: 28, left: 48 },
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
        boundaryGap: false,
        data: props.years,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: CHART_COLORS.axis } },
        axisLabel: {
          color: CHART_COLORS.mutedLight,
          interval: (index) => labels[index],
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        interval: 25,
        axisLabel: { color: CHART_COLORS.mutedLight, formatter: '{value}%' },
        splitLine: { lineStyle: { color: CHART_COLORS.grid } },
      },
      series: [
        {
          type: 'line',
          data: props.probabilities.map((probability) => probability * 100),
          showSymbol: false,
          lineStyle: { width: 3, color: CHART_COLORS.success },
          itemStyle: { color: CHART_COLORS.success },
          areaStyle: { color: CHART_COLORS.success, opacity: 0.12 },
        },
      ],
    },
    true,
  )
}
</script>

<style scoped>
.retirement-funding-probability-chart {
  width: 100%;
  height: 12rem;
}
</style>
