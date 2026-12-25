<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <AppFormDialog
      width="40rem"
      :title="t('retirement.settings.financialAssumptions')"
      :cancel-label="t('common.close')"
      @cancel="emit('update:modelValue', false)"
      @submit="emit('update:modelValue', false)"
    >
      <RetirementFinancialAssumptions
        :plan="plan"
        :state="state"
        :strategy-route="strategyRoute"
        :initial-tab="initialTab"
        @update="emit('update', $event)"
        @reset-field="emit('reset-field', $event)"
        @set-class="(...args) => emit('set-class', ...args)"
        @toggle-source="emit('toggle-source', $event)"
        @save-source="emit('save-source', $event)"
        @restore-source="emit('restore-source', $event)"
        @remove-source="emit('remove-source', $event)"
      />
      <template #actions>
        <q-btn
          flat
          no-caps
          color="primary"
          icon="restart_alt"
          :label="t('retirement.resetAll')"
          @click="emit('reset-all')"
        />
        <q-space />
        <q-btn unelevated no-caps color="primary" :label="t('common.close')" type="submit" />
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import RetirementFinancialAssumptions from '@/components/retirement/RetirementFinancialAssumptions.vue'

defineProps({
  modelValue: { type: Boolean, default: false },
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  state: { type: Object, required: true },
  strategyRoute: { type: Object, required: true },
  initialTab: { type: String, default: 'returns' },
})
const emit = defineEmits([
  'update:modelValue',
  'update',
  'reset-field',
  'reset-all',
  'set-class',
  'toggle-source',
  'save-source',
  'restore-source',
  'remove-source',
])
const { t } = useI18n()
</script>
