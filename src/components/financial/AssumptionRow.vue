<template>
  <div class="assumption-row">
    <span class="assumption-row__label">
      <span :class="total ? 'app-row-title' : 'app-body'">
        {{ label }}
        <q-icon
          v-if="help"
          name="info_outline"
          class="assumption-row__info"
          tabindex="0"
          :aria-label="help"
        >
          <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">{{
            help
          }}</q-tooltip>
        </q-icon>
      </span>
      <small v-if="note" class="app-caption">{{ note }}</small>
    </span>
    <span class="assumption-row__actions">
      <q-btn
        v-if="restorable"
        flat
        round
        dense
        size="sm"
        icon="restart_alt"
        :aria-label="`${accessibleLabel} · ${restoreLabel}`"
        @click="emit('restore')"
      >
        <q-tooltip>{{ restoreLabel }}</q-tooltip>
      </q-btn>
      <InlineValueEdit
        v-if="parse"
        class="assumption-row__value"
        :value="rounded"
        :label="accessibleLabel"
        :parse="parse"
        :invalid-message="invalidMessage"
        :min="min"
        :max="max"
        :step="step"
        :prefix="prefix"
        :suffix="suffix"
        :inputmode="inputmode"
        @save="emit('save', $event)"
      >
        <strong class="app-row-value">{{ display }}</strong>
        <q-icon :name="linked ? 'link' : 'edit'" aria-hidden="true" />
      </InlineValueEdit>
      <button
        v-else-if="action"
        type="button"
        class="assumption-row__value assumption-row__value--action"
        :aria-label="`${accessibleLabel}: ${display} · ${actionLabel}`"
        @click="emit('action')"
      >
        <strong class="app-row-value">{{ display }}</strong>
        <q-icon :name="action" aria-hidden="true" />
        <q-tooltip>{{ actionLabel }}</q-tooltip>
      </button>
      <span v-else class="assumption-row__value assumption-row__value--static">
        <strong class="app-row-value">{{ display }}</strong>
        <q-icon name="edit" class="invisible" aria-hidden="true" />
      </span>
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'

// One figure of the settings of Your Strategy or Retirement: its name, where it comes from and its
// value, edited in place, opened elsewhere (`action`) or only shown.
const props = defineProps({
  label: { type: String, required: true },
  // What the row belongs to, for assistive technology: several assets repeat the same labels.
  context: { type: String, default: '' },
  help: { type: String, default: '' },
  note: { type: String, default: '' },
  total: Boolean,
  value: { type: Number, default: 0 },
  // The value as it is read.
  display: { type: String, required: true },
  // Without a parser the value is not editable.
  parse: { type: Function, default: null },
  min: { type: Number, default: undefined },
  max: { type: Number, default: undefined },
  step: { type: Number, default: 0.1 },
  prefix: { type: String, default: '' },
  suffix: { type: String, default: '' },
  inputmode: { type: String, default: 'decimal' },
  invalidMessage: { type: String, default: '' },
  // Whether it follows its source instead of being a value of the user.
  linked: Boolean,
  restorable: Boolean,
  restoreLabel: { type: String, default: '' },
  // Icon of what the value opens.
  action: { type: String, default: '' },
  actionLabel: { type: String, default: '' },
})
const emit = defineEmits(['save', 'restore', 'action'])

const accessibleLabel = computed(() =>
  props.context ? `${props.context} · ${props.label}` : props.label,
)
// A calculated value can have many decimals; the editor starts from what the row shows.
const rounded = computed(() => Math.round(props.value * 100) / 100)
</script>

<style scoped>
.assumption-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--touch-target-min);
}

.assumption-row__label {
  display: grid;
  min-width: 0;
}

.assumption-row__actions {
  display: inline-flex;
  align-items: center;
}

.assumption-row__value {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--touch-target-min);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-button);
  cursor: pointer;
}

.assumption-row__value strong {
  white-space: nowrap;
}

.assumption-row__value--action {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}

.assumption-row__info {
  color: var(--color-copy);
  cursor: help;
}

.assumption-row__value--static {
  cursor: default;
}

.assumption-row__value:not(.assumption-row__value--static):hover,
.assumption-row__value:focus-visible {
  background: var(--color-surface-soft);
  color: var(--color-primary);
}

.assumption-row__value:focus-visible {
  outline: 2px solid var(--color-primary-focus);
  outline-offset: 1px;
}
</style>
