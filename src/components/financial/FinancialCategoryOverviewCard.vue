<template>
  <FinancialKpiOverview
    class="financial-category-overview"
    :tone="tone"
    :icon="icon"
    :label="label"
    :formatted-total="formattedTotal"
    :supporting-text="supportingText"
    :badge-label="badgeLabel"
    :metrics="metrics"
    :accent-color="accentColor"
  >
    <template v-if="$slots.period" #period><slot name="period" /></template>
    <FinancialCategoryBreakdown
      :tone="tone"
      :title="chartTitle"
      :empty-label="emptyLabel"
      :entries="entries"
      :total="total"
      :initial-limit="initialLimit"
      :more-label-key="moreLabelKey"
      :fewer-label-key="fewerLabelKey"
    />
  </FinancialKpiOverview>
</template>

<script setup>
import FinancialCategoryBreakdown from '@/components/financial/FinancialCategoryBreakdown.vue'
import FinancialKpiOverview from '@/components/financial/FinancialKpiOverview.vue'

// Level 2 overview: one KPI, its existing supporting line and the distribution
// of the category total. Bars use the semantic family colour of the tone; the
// optional accent only identifies the category in the heading icon.
defineProps({
  tone: {
    type: String,
    required: true,
    validator: (value) => ['assets', 'liabilities', 'income', 'expenses'].includes(value),
  },
  icon: { type: String, required: true },
  label: { type: String, required: true },
  formattedTotal: { type: String, required: true },
  supportingText: { type: String, default: '' },
  // Optional secondary KPIs: { label, value, tone? } (tone is a typography class).
  metrics: { type: Array, default: () => [] },
  badgeLabel: { type: String, default: '' },
  chartTitle: { type: String, required: true },
  emptyLabel: { type: String, required: true },
  entries: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  accentColor: { type: String, default: '' },
  initialLimit: { type: Number, default: 0 },
  moreLabelKey: { type: String, default: undefined },
  fewerLabelKey: { type: String, default: undefined },
})
</script>
