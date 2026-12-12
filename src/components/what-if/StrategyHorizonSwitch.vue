<template>
  <AppPeriodSwitch
    class="horizon-options"
    variant="compact"
    size="responsive"
    :model-value="modelValue"
    :options="switchOptions"
    :aria-label="t('whatIf.strategy.horizonSelector')"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'

const props = defineProps({
  modelValue: { type: Number, required: true },
  options: { type: Array, default: () => [10, 20, 30] },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
// A scenario saved with another horizon stays valid: no segment is highlighted and its data is untouched.
const switchOptions = computed(() =>
  props.options.map((years) => ({
    value: years,
    label: t('whatIf.strategy.yearsValue', { years }),
    compactLabel: `${years}y`,
  })),
)
</script>

<style scoped>
.detail-horizon-options {
  width: 100%;
}

.detail-horizon-options :deep(button) {
  flex: 1;
}
</style>
