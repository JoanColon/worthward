<template>
  <BreakdownDialog
    :model-value="modelValue"
    namespace="income"
    :source="source"
    :value-of="annualOf"
    :calculate="calculate"
    :saving="saving"
    @update:model-value="$emit('update:modelValue', $event)"
    @save="$emit('save', $event)"
  >
    <template #form="{ draft, accept, cancel, remove }">
      <IncomeForm
        :category="category"
        :income="draft"
        :defaults="defaults"
        :members="members"
        :workspace-entitlement="workspaceEntitlement"
        draft
        @save="accept"
        @cancel="cancel"
        @delete="remove"
      />
    </template>
  </BreakdownDialog>
</template>

<script setup>
import { computed } from 'vue'
import BreakdownDialog from '@/components/financial/BreakdownDialog.vue'
import { calculateIncomeBreakdown } from '../../../functions/shared/income/breakdown.js'
import { calculateAnnualIncomeAmount } from '../../../functions/shared/income/calculations.js'
import IncomeForm from './IncomeForm.vue'

/** Income adapter of the shared breakdown dialog: its form and its annual calculation. */
const props = defineProps({
  modelValue: Boolean,
  category: { type: Object, required: true },
  source: { type: Object, default: null },
  members: { type: Array, required: true },
  workspaceEntitlement: { type: Object, default: null },
  saving: { type: Boolean, default: false },
})
defineEmits(['update:modelValue', 'save'])

const defaults = computed(() => ({
  subcategoryId: props.source?.subcategoryId || props.category.subcategories[0],
  itemName: '',
  notes: '',
  calculation: { mode: 'recurring', amount: 0, frequency: 'yearly' },
  ownership: props.source?.ownership,
}))

const annualOf = (item) => calculateAnnualIncomeAmount(item.calculation) ?? 0
const calculate = (source, drafts) => calculateIncomeBreakdown(source, drafts).annual
</script>
