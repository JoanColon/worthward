<template>
  <InlineValueEdit
    class="simple-value"
    :class="{ 'is-disabled': disabled || saving }"
    :value="value"
    :disabled="disabled || saving"
    :aria-label="ariaLabel || t('assets.quickEdit.editLabel', { value: formattedValue })"
    :label="inputLabel || t('assets.form.totalValue')"
    :prefix="currencySymbol"
    :suffix="inputSuffix"
    :invalid-message="invalidMessage"
    :confirm-unchanged="confirmUnchanged"
    @save="emit('save', $event)"
  >
    <q-tooltip
      v-if="disabled && disabledReason"
      anchor="top middle"
      self="bottom middle"
      max-width="18rem"
    >
      {{ disabledReason }}
    </q-tooltip>
    <q-spinner v-if="saving" color="primary" size="1.1rem" />
    <template v-else>
      <span>{{ formattedValue }}</span>
      <q-icon v-if="!disabled" name="edit" class="edit-icon" aria-hidden="true" />
    </template>
  </InlineValueEdit>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import { currencySymbol } from '@/utils/formatters'

defineProps({
  value: { type: Number, default: 0 },
  formattedValue: { type: String, required: true },
  saving: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  // Why editing is unavailable, shown as a tooltip while `disabled`.
  disabledReason: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  inputLabel: { type: String, default: '' },
  inputSuffix: { type: String, default: '' },
  invalidMessage: { type: String, default: '' },
  confirmUnchanged: { type: Boolean, default: false },
})

const emit = defineEmits(['save'])
const { t } = useI18n()
</script>

<style scoped lang="scss">
.simple-value {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0;
  min-width: 5rem;
  min-height: 2.5rem;
  padding: 0.35rem 0.55rem 0.35rem 1.8rem;
  border: 0;
  border-radius: 0.55rem;
  background: transparent;
  color: var(--color-ink);
  font: inherit;
  font-size: 1.15rem;
  font-weight: 700;
  white-space: nowrap;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.simple-value:hover {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}

.simple-value.is-disabled:hover {
  background: transparent;
  color: var(--color-ink);
}

.edit-icon {
  position: absolute;
  left: 0.55rem;
  width: 0.9rem;
  font-size: 0.9rem;
  opacity: 0;
  pointer-events: none;
  transition: opacity 150ms ease;
}

.simple-value:hover .edit-icon,
.simple-value:focus-visible .edit-icon {
  opacity: 1;
}
</style>
