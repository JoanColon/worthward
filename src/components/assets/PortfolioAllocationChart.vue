<template>
  <article class="asset-chart-card">
    <header class="allocation-chart-header">
      <div>
        <h3 class="app-card-title">{{ title }}</h3>
        <p class="app-card-subtitle">{{ subtitle }}</p>
      </div>
      <strong class="app-row-value">{{ formattedTotal }}</strong>
    </header>

    <div v-if="groups.length" class="allocation-chart-content">
      <div ref="chartElement" class="allocation-donut" />
      <div class="allocation-breakdown">
        <button
          v-for="group in groups"
          :key="group.name"
          type="button"
          @click="$emit('select', group)"
        >
          <i :style="{ backgroundColor: colorForLabel(group.name) }" aria-hidden="true" />
          <span>
            <b class="app-row-title">{{ group.name }}</b>
            <small class="app-caption">{{ formatPercentage(group.percentage) }}</small>
          </span>
          <strong class="app-row-value">{{
            formatCurrencyValue(group.value, baseCurrency, 0)
          }}</strong>
        </button>
      </div>
    </div>
    <div v-else class="asset-chart-card__empty allocation-chart-empty">{{ emptyLabel }}</div>
  </article>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { PieChart } from 'echarts/charts'
import { AriaComponent, TooltipComponent } from 'echarts/components'
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { CHART_COLORS, CHART_SERIES_COLORS } from '@/config/chart-theme'
import { formatCurrencyValue } from '@/domain/financial/investment-portfolio'
import { formatPercentage, escapeHtml } from '@/utils/formatters'

use([PieChart, TooltipComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  groups: { type: Array, default: () => [] },
  colorLabels: { type: Array, default: () => [] },
  title: { type: String, required: true },
  subtitle: { type: String, required: true },
  baseCurrency: { type: String, default: '' },
  ariaLabel: { type: String, required: true },
  emptyLabel: { type: String, required: true },
})

const emit = defineEmits(['select'])
const chartElement = ref(null)
const total = computed(() => props.groups.reduce((sum, group) => sum + group.value, 0))
const formattedTotal = computed(() => formatCurrencyValue(total.value, props.baseCurrency, 0))
let chart = null
let resizeObserver = null

const COLORS = CHART_SERIES_COLORS.categories

onMounted(() => {
  chart = init(chartElement.value)
  chart.on('click', handleChartClick)
  resizeObserver = new ResizeObserver(() => chart?.resize())
  resizeObserver.observe(chartElement.value)
  renderChart()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  chart?.dispose()
})

watch(
  () => [props.groups, props.colorLabels, props.title, props.ariaLabel, props.baseCurrency],
  () => nextTick(renderChart),
  { deep: true },
)

function renderChart() {
  if (!chart) return
  if (!props.groups.length) {
    chart.clear()
    return
  }

  chart.setOption(
    {
      animationDuration: 350,
      aria: { enabled: true, label: { description: props.ariaLabel } },
      tooltip: {
        trigger: 'item',
        backgroundColor: CHART_COLORS.ink,
        borderWidth: 0,
        padding: [9, 12],
        textStyle: { color: CHART_COLORS.inverse, fontSize: 14 },
        formatter: ({ name, value, percent, marker }) =>
          `${marker}<strong>${escapeHtml(name)}</strong><br/>${formatCurrencyValue(value, props.baseCurrency, 0)} · ${formatPercentage(percent)}`,
      },
      series: [
        {
          type: 'pie',
          radius: ['58%', '82%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          label: { show: false },
          labelLine: { show: false },
          emphasis: { scaleSize: 6, label: { show: false } },
          itemStyle: { borderColor: CHART_COLORS.inverse, borderWidth: 2, borderRadius: 3 },
          data: props.groups.map((group) => ({
            name: group.name,
            value: group.value,
            itemStyle: { color: colorForLabel(group.name) },
          })),
        },
      ],
    },
    true,
  )
}

function handleChartClick({ name }) {
  const group = props.groups.find((candidate) => candidate.name === name)
  if (group) emit('select', group)
}

function colorForLabel(label) {
  const labels = props.colorLabels.length ? props.colorLabels : props.groups.map(({ name }) => name)
  const index = labels.indexOf(label)
  return COLORS[(index < 0 ? 0 : index) % COLORS.length]
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.allocation-chart-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}

.allocation-chart-content {
  display: grid;
  grid-template-columns: minmax(10rem, 0.9fr) minmax(11rem, 1.1fr);
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.allocation-donut {
  width: 100%;
  height: 15rem;
}

.allocation-breakdown {
  display: grid;
  align-content: start;
  max-height: 15rem;
  overflow-y: auto;

  button {
    @include button-reset;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target-min);
    padding: var(--space-1);
    border-bottom: 1px solid var(--color-line);
    border-radius: 0;
  }

  button:hover,
  button:focus-visible {
    background: var(--color-surface-soft);
    outline: 0;
  }

  i {
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 50%;
  }

  span {
    display: grid;
    min-width: 0;
  }

  b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  strong {
    white-space: nowrap;
  }
}

.allocation-chart-empty {
  min-height: 15rem;
}

@media (max-width: bp.$content-compact-max) {
  .allocation-chart-content {
    grid-template-columns: minmax(0, 1fr);
  }

  .allocation-donut {
    height: 13rem;
  }

  .allocation-breakdown {
    max-height: 12rem;
  }
}
</style>
