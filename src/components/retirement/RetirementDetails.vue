<template>
  <DetailedResults :topics="topics">
    <RetirementTotals :plan="plan" />
    <RetirementYearlyBreakdown :plan="plan" />
  </DetailedResults>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import DetailedResults from '@/components/financial/DetailedResults.vue'
import RetirementTotals from '@/components/retirement/RetirementTotals.vue'
import RetirementYearlyBreakdown from '@/components/retirement/RetirementYearlyBreakdown.vue'

defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const { t } = useI18n()

const topics = computed(() =>
  ['reallocation', 'order', 'rate', 'cash', 'tax', 'limits'].map((id) => ({
    title: t(`retirement.details.howItWorks.${id}`),
    body: t(`retirement.details.howItWorks.${id}Body`),
  })),
)
</script>
