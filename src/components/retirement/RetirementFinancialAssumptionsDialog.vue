<template>
  <AppBottomSheet
    :model-value="modelValue"
    width="48rem"
    :title="t('retirement.settings.financialAssumptions')"
    :subtitle="t('retirement.settings.financialAssumptionsHelp')"
    :body-key="tab"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #subheader>
      <q-tabs
        v-model="tab"
        dense
        no-caps
        align="left"
        active-color="primary"
        indicator-color="primary"
        class="settings-tabs"
      >
        <q-tab
          v-for="{ name, icon } in TABS"
          :key="name"
          :name="name"
          :icon="icon"
          :label="t(`retirement.financial.tabs.${name}`)"
        />
      </q-tabs>
    </template>

    <div class="settings-tab-content">
      <RetirementReturnAssumptions
        v-if="tab === 'returns'"
        :plan="plan"
        :strategy-route="strategyRoute"
        @update="emit('update', $event)"
        @reset-field="emit('reset-field', $event)"
        @set-class="(...args) => emit('set-class', ...args)"
      />
      <RetirementIncomeSources
        v-else-if="tab === 'income'"
        :plan="plan"
        @toggle="emit('toggle-source', $event)"
        @save="emit('save-source', $event)"
        @restore="emit('restore-source', $event)"
        @remove="emit('remove-source', $event)"
      />
      <RetirementAdvancedAssumptions
        v-else
        :plan="plan"
        :state="state"
        :allocation-opened="initialTab === 'advanced'"
        @update="emit('update', $event)"
        @reset-field="emit('reset-field', $event)"
        @set-class="(...args) => emit('set-class', ...args)"
      />
    </div>

    <template #actions>
      <q-btn outline no-caps :label="t('retirement.resetAll')" @click="emit('reset-all')" />
      <q-btn
        unelevated
        no-caps
        color="primary"
        :label="t('common.close')"
        @click="emit('update:modelValue', false)"
      />
    </template>
  </AppBottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import RetirementAdvancedAssumptions from '@/components/retirement/RetirementAdvancedAssumptions.vue'
import RetirementIncomeSources from '@/components/retirement/RetirementIncomeSources.vue'
import RetirementReturnAssumptions from '@/components/retirement/RetirementReturnAssumptions.vue'

const TABS = [
  { name: 'returns', icon: 'trending_up' },
  { name: 'income', icon: 'payments' },
  { name: 'advanced', icon: 'tune' },
]

const props = defineProps({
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

const tab = ref(props.initialTab)
watch(
  () => props.modelValue,
  (open) => {
    if (open) tab.value = props.initialTab
  },
)
</script>
