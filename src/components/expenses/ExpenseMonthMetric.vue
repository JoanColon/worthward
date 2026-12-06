<template>
  <div class="expense-month-selector" role="group" :aria-label="label">
    <q-btn
      flat
      round
      dense
      icon="chevron_left"
      class="expense-month-selector__step"
      :aria-label="t('expenseTracker.month.previous')"
      @click="step(-1)"
    />
    <button
      type="button"
      class="expense-month-selector__current"
      aria-haspopup="dialog"
      :aria-label="`${label}: ${periodLabel}`"
    >
      {{ periodLabel }}
      <q-menu v-model="open" class="expense-month-picker" @before-show="pickerYear = currentYear">
        <div class="expense-month-picker__year">
          <q-btn
            flat
            round
            dense
            icon="chevron_left"
            :aria-label="t('expenseTracker.month.previousYear')"
            @click="pickerYear--"
          />
          <strong>{{ pickerYear }}</strong>
          <q-btn
            flat
            round
            dense
            icon="chevron_right"
            :disable="!canAdvanceYear"
            :aria-label="t('expenseTracker.month.nextYear')"
            @click="pickerYear++"
          />
        </div>
        <div class="expense-month-picker__grid">
          <button
            v-for="month in months"
            :key="month.value"
            type="button"
            class="expense-month-picker__month"
            :class="{ 'expense-month-picker__month--selected': month.value === period }"
            :aria-pressed="month.value === period"
            :disabled="month.disabled"
            @click="choose(month.value)"
          >
            {{ month.label }}
          </button>
        </div>
      </q-menu>
    </button>
    <q-btn
      flat
      round
      dense
      icon="chevron_right"
      class="expense-month-selector__step"
      :disable="!canAdvance"
      :aria-label="t('expenseTracker.month.next')"
      @click="step(1)"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  label: { type: String, required: true },
  // Latest selectable period (YYYY-MM).
  max: { type: String, default: '' },
})
const period = defineModel({ type: String, required: true })
const { t, locale } = useI18n()

const open = ref(false)
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

const periodLabel = computed(() => {
  if (!PERIOD_PATTERN.test(period.value)) return ''
  const [year, month] = period.value.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  )
})

const canAdvance = computed(
  () => PERIOD_PATTERN.test(period.value) && (!props.max || period.value < props.max),
)

const currentYear = computed(() =>
  PERIOD_PATTERN.test(period.value) ? Number(period.value.slice(0, 4)) : new Date().getFullYear(),
)
const pickerYear = ref(currentYear.value)
const canAdvanceYear = computed(
  () => !props.max || pickerYear.value < Number(props.max.slice(0, 4)),
)
const months = computed(() =>
  Array.from({ length: 12 }, (_, index) => {
    const value = `${pickerYear.value}-${String(index + 1).padStart(2, '0')}`
    return {
      value,
      label: new Intl.DateTimeFormat(locale.value, { month: 'short' }).format(
        new Date(pickerYear.value, index, 1),
      ),
      disabled: Boolean(props.max) && value > props.max,
    }
  }),
)

function choose(value) {
  open.value = false
  period.value = value
}

function step(direction) {
  if (!PERIOD_PATTERN.test(period.value)) return
  const [year, month] = period.value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 + direction, 1))
  const next = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
  if (props.max && next > props.max) return
  period.value = next
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

// One uniform soft-blue control with the segmented-control geometry (no inner selected segment).
.expense-month-selector {
  display: flex;
  align-items: center;
  min-height: var(--segmented-option-height);
  border-radius: var(--segmented-control-radius);
  background: var(--color-blue-soft);
  color: var(--color-primary);
}

.expense-month-selector__step.q-btn {
  flex: 0 0 auto;
  width: var(--segmented-option-height);
  min-width: var(--segmented-option-height);
  min-height: var(--segmented-option-height);
  border-radius: var(--segmented-control-radius);
  color: inherit;

  :deep(.q-icon) {
    font-size: 1.125rem;
  }

  &:hover:not(.disabled) {
    color: var(--color-primary-dark);
  }

  &:focus-visible {
    @include focus-ring;
  }
}

.expense-month-selector__current {
  appearance: none;
  flex: 1;
  min-width: 0;
  min-height: var(--segmented-option-height);
  padding: var(--segmented-option-padding);
  border: 0;
  border-radius: var(--segmented-control-radius);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--segmented-option-font-size);
  font-weight: var(--font-weight-bold);
  text-align: center;
  text-transform: capitalize;
  white-space: nowrap;
  cursor: pointer;

  &:hover {
    color: var(--color-primary-dark);
  }

  &:focus-visible {
    @include focus-ring;
  }
}

// The picker renders in a body-level menu, so its rules are not scoped to this component.
</style>

<style lang="scss">
.expense-month-picker {
  padding: var(--space-3);
  border-radius: var(--radius-card);
}

.expense-month-picker__year {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-2);
  color: var(--color-ink);
}

.expense-month-picker__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-1);
}

.expense-month-picker__month {
  appearance: none;
  min-width: 4rem;
  min-height: var(--touch-target-min);
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--segmented-control-radius);
  background: transparent;
  color: var(--color-copy);
  font: inherit;
  font-size: var(--segmented-option-font-size-large);
  text-transform: capitalize;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--color-surface-muted);
    color: var(--color-primary-dark);
  }

  &:focus-visible {
    outline: 3px solid var(--color-primary-focus);
    outline-offset: 2px;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }
}

.expense-month-picker__month--selected {
  background: var(--color-blue-soft);
  color: var(--color-primary-dark);
  font-weight: var(--font-weight-bold);
}
</style>
