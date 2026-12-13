<template>
  <BreakdownDialog
    :model-value="modelValue"
    :namespace="section"
    :source="source"
    :value-of="valueOf"
    :calculate="calculate"
    :periodic="false"
    :saving="saving"
    @update:model-value="$emit('update:modelValue', $event)"
    @save="$emit('save', $event)"
  >
    <template #form="{ draft, accept, cancel, remove }">
      <component
        :is="form.component"
        :category="category"
        v-bind="{ [form.prop]: draft }"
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
import AssetForm from '@/components/assets/AssetForm.vue'
import BreakdownDialog from '@/components/financial/BreakdownDialog.vue'
import LiabilityForm from '@/components/liabilities/LiabilityForm.vue'
import { calculatePositionBreakdown } from '../../../functions/shared/positions/breakdown.js'
import { positionValueField } from '../../../functions/shared/positions/simple-estimate.js'

/** Breakdown dialog of Assets and Liabilities: the section's form and the canonical position rule. */
const FORMS = {
  assets: { component: AssetForm, prop: 'asset' },
  liabilities: { component: LiabilityForm, prop: 'liability' },
}

const props = defineProps({
  section: { type: String, required: true },
  modelValue: Boolean,
  category: { type: Object, required: true },
  source: { type: Object, default: null },
  members: { type: Array, required: true },
  workspaceEntitlement: { type: Object, default: null },
  saving: { type: Boolean, default: false },
})
defineEmits(['update:modelValue', 'save'])

const form = computed(() => FORMS[props.section])
const valueField = computed(() => positionValueField(props.section))

const defaults = computed(() => ({
  subcategoryId: props.source?.subcategoryId || props.category.subcategories[0],
  itemName: '',
  notes: '',
  [valueField.value]: '',
  ownership: props.source?.ownership,
}))

const valueOf = (item) => Number(item[valueField.value]) || 0
const calculate = (source, drafts) => calculatePositionBreakdown(props.section, source, drafts)
</script>
