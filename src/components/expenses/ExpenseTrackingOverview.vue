<template>
  <FinancialCategoryOverviewCard
    tone="expenses"
    icon="fact_check"
    :label="t('expenseTracker.overview.label')"
    :formatted-total="formatCurrency(recorded)"
    :supporting-text="incomplete ? t('expenseTracker.daily.incomplete') : ''"
    :metrics="metrics"
    :chart-title="t('expenseTracker.overview.byCategory')"
    :empty-label="t('expenseTracker.overview.byCategoryEmpty')"
    :entries="entries"
    :total="recorded"
    :initial-limit="3"
    more-label-key="expenses.overview.showMoreCategories"
    fewer-label-key="expenses.overview.showFewerCategories"
  >
    <template v-if="$slots.period" #period><slot name="period" /></template>
  </FinancialCategoryOverviewCard>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  recorded: { type: Number, required: true },
  planned: { type: Number, required: true },
  // Planned minus recorded; null while some estimates are unknown.
  difference: { type: Number, default: null },
  incomplete: { type: Boolean, default: false },
  // Recorded amount per category: { id, name, value }.
  entries: { type: Array, default: () => [] },
})
const { t } = useI18n()

const over = computed(() => props.difference !== null && props.difference < 0)
const metrics = computed(() => [
  { label: t('expenseTracker.overview.totalPlanned'), value: formatCurrency(props.planned) },
  {
    label: over.value
      ? t('expenseTracker.summary.overBudget')
      : t('expenseTracker.summary.remaining'),
    value: props.difference === null ? '—' : formatCurrency(Math.abs(props.difference)),
    tone: over.value ? 'app-tone-negative' : undefined,
  },
])
</script>
