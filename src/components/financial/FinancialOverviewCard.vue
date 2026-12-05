<template>
  <FinancialKpiOverview
    :tone="tone"
    :icon="icon"
    :label="label"
    :formatted-total="formattedTotal"
    :supporting-text="supportingText"
    :metrics="metrics"
  >
    <template v-if="$slots.period" #period><slot name="period" /></template>
    <ExpenseBreakdownChart
      :title="chartTitle"
      :total-label="totalLabel"
      :empty-label="emptyLabel"
      :entries="entries"
      embedded
    />
  </FinancialKpiOverview>
</template>

<script setup>
import ExpenseBreakdownChart from '@/components/expenses/ExpenseBreakdownChart.vue'
import FinancialKpiOverview from '@/components/financial/FinancialKpiOverview.vue'

// Level 1 overview: primary KPI, two secondary KPIs and the composition donut.
// The member scope is shown by the global header selector, not repeated here.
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
  metrics: { type: Array, default: () => [] },
  chartTitle: { type: String, required: true },
  totalLabel: { type: String, required: true },
  emptyLabel: { type: String, required: true },
  entries: { type: Array, default: () => [] },
})
</script>
