<template>
  <div class="retirement-chart">
    <AppPeriodSwitch
      v-model="chartView"
      class="retirement-chart__switch"
      variant="compact"
      :options="chartViewOptions"
      :aria-label="t('retirement.chart.view.label')"
    />
    <RetirementChart
      :rows="plan.result.years"
      :start-year="plan.year"
      :view="chartView"
      :aria-label="chartAria"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import RetirementChart from '@/components/retirement/RetirementChart.vue'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const { t } = useI18n()

// Only changes what is drawn: the projection and the Monte Carlo do not depend on it.
const chartView = ref('income')
const chartViewOptions = computed(() => [
  { value: 'income', label: t('retirement.chart.view.income') },
  { value: 'coverage', label: t('retirement.chart.view.coverage') },
  { value: 'portfolio', label: t('retirement.chart.view.portfolio') },
])
const chartAria = computed(() =>
  t('retirement.chart.ariaSummary', {
    start: props.plan.year,
    years: props.plan.result.inputs.years,
    funded: props.plan.result.summary.yearsFullyFunded,
  }),
)
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.retirement-chart {
  position: relative;
  display: grid;
}
.retirement-chart__switch {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
}
@media (max-width: bp.$desktop-min - 1px) {
  // Narrow cards: the switch sits above the chart instead of over its legend.
  .retirement-chart {
    grid-auto-flow: row;
    gap: var(--space-2);
  }
  .retirement-chart__switch {
    position: static;
    justify-self: end;
  }
}
</style>
