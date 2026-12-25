<template>
  <RetirementChart
    :rows="plan.result.years"
    :start-year="plan.year"
    :view="view"
    :aria-label="chartAria"
  />
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import RetirementChart from '@/components/retirement/RetirementChart.vue'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  // 'funding' or 'wealth': only changes what is drawn, the projection does not depend on it.
  view: { type: String, default: 'funding' },
})
const { t } = useI18n()

const chartAria = computed(() =>
  t('retirement.chart.ariaSummary', {
    start: props.plan.year,
    years: props.plan.result.inputs.years,
    funded: props.plan.result.summary.yearsFullyFunded,
  }),
)
</script>
