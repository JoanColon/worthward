<template>
  <DetailedResults :topics="topics">
    <StrategyYearlyBreakdown :projection="projection" :as-of-date="asOfDate" />
  </DetailedResults>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import DetailedResults from '@/components/financial/DetailedResults.vue'
import StrategyYearlyBreakdown from '@/components/what-if/StrategyYearlyBreakdown.vue'

const props = defineProps({
  // The result of `projectStrategy`, viable in its first month at least.
  projection: { type: Object, required: true },
  // Valuation date (YYYY-MM-DD).
  asOfDate: { type: String, required: true },
  // The outcome on screen (netWorth, freedom, cash or debt). Without one, all of them are explained.
  outcome: { type: String, default: '' },
  hasDebts: { type: Boolean, default: false },
})
const { t } = useI18n()
const label = (key) => t(`whatIf.strategy.howItWorks.${key}`)

// All the outcomes come from the same projection: only the last topics depend on the outcome.
const topics = computed(() => {
  const common = ['flow', 'allocation', 'growth', ...(props.hasDebts ? ['debts'] : []), 'limits']
  const outcomes = ['netWorth', 'freedom', 'cash', ...(props.hasDebts ? ['debt'] : [])]
  return [...common, ...outcomes.filter((id) => !props.outcome || id === props.outcome)].map(
    (id) => ({
      title: label(id),
      body:
        id === 'freedom'
          ? [label('freedomBody'), label('freedomIncluded'), label('freedomExcluded')]
          : label(`${id}Body`),
    }),
  )
})
</script>
