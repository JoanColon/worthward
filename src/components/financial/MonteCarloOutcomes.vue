<template>
  <section class="monte-carlo__section">
    <div class="monte-carlo__basis">
      <h3 class="app-card-title">{{ title }}</h3>
      <AppPeriodSwitch
        :model-value="basis"
        variant="compact"
        :options="basisOptions"
        :aria-label="t('monteCarlo.basis.selector')"
        @update:model-value="emit('update:basis', $event)"
      />
    </div>

    <dl class="monte-carlo__kpis">
      <div v-for="id in SUMMARY_PERCENTILES" :key="id" :class="{ 'is-median': id === 'p50' }">
        <dt class="app-kpi-label">{{ t(`monteCarlo.outcomes.${id}`) }}</dt>
        <dd v-if="final[id] == null" class="app-row-title">{{ t('monteCarlo.notViable') }}</dd>
        <dd v-else :class="id === 'p50' ? 'app-kpi-value' : 'app-kpi-value-secondary'">
          {{ formatSummaryCurrency(final[id]) }}
        </dd>
      </div>
    </dl>
    <p class="app-caption monte-carlo__range">{{ t('monteCarlo.outcomes.range') }}</p>

    <MonteCarloFanChart
      :points="points"
      :deterministic-values="deterministicValues"
      :point-titles="pointTitles"
      :aria-label="chartLabel"
    />
    <p v-if="caption" class="app-caption">{{ caption }}</p>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import MonteCarloFanChart from '@/components/financial/MonteCarloFanChart.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { SUMMARY_PERCENTILES } from '@/domain/financial/monte-carlo-view'
import { formatSummaryCurrency } from '@/utils/formatters'

const props = defineProps({
  title: { type: String, required: true },
  // 'nominal' | 'real'. Both come in the same result: switching never re-runs the simulation.
  basis: { type: String, required: true },
  // The series of `strategyOutcomes` or `retirementOutcomes` in that basis.
  points: { type: Array, required: true },
  deterministicValues: { type: Array, required: true },
  pointTitles: { type: Array, required: true },
  chartLabel: { type: String, required: true },
  caption: { type: String, default: '' },
})
const emit = defineEmits(['update:basis'])
const { t } = useI18n()

const basisOptions = computed(() =>
  ['nominal', 'real'].map((value) => ({ value, label: t(`monteCarlo.basis.${value}`) })),
)
// The summary is the last point of the chart.
const final = computed(() => props.points.at(-1))
</script>
