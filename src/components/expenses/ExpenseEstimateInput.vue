<template>
  <div class="expense-estimate-input">
    <div class="estimate-controls">
      <q-input
        :model-value="quick.amount"
        type="number"
        min="0"
        step="0.01"
        outlined
        dense
        hide-bottom-space
        :prefix="currencySymbol"
        :disable="disabled || quick.custom"
        :aria-label="t('expenses.quickEstimate.amount')"
        @update:model-value="setAmount"
      />
      <q-select
        v-model="unit"
        outlined
        dense
        emit-value
        map-options
        hide-bottom-space
        :options="unitOptions"
        :disable="disabled"
        :aria-label="t('expenses.quickEstimate.unit')"
      />
      <q-btn
        flat
        round
        dense
        icon="edit"
        class="touch-icon"
        :disable="disabled"
        :aria-label="t('common.edit')"
        @click="$emit('edit')"
      />
    </div>

    <div v-if="unit === 'yearly' && !quick.custom" class="distribution-field">
      <span class="app-caption">{{ t('expenses.quickEstimate.distribution') }}</span>
      <q-select
        :model-value="quick.distribution || 'spread'"
        outlined
        dense
        emit-value
        map-options
        hide-bottom-space
        :options="distributionOptions"
        :disable="disabled"
        @update:model-value="setDistribution"
      />
    </div>

    <p v-if="quick.custom" class="custom-schedule app-caption">
      <q-icon name="calendar_month" /> {{ t('expenses.quickEstimate.customSchedule') }}
    </p>
    <p class="estimate-summary app-caption">
      {{
        t(
          unit === 'monthly'
            ? 'expenses.quickEstimate.annualSummary'
            : 'expenses.quickEstimate.monthlySummary',
          {
            amount: formatCurrency(
              unit === 'monthly' ? quick.annualAmount : quick.annualAmount / 12,
            ),
          },
        )
      }}
    </p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { currencySymbol, formatCurrency } from '@/utils/formatters'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import {
  buildAnnualExpenseSchedule,
  buildMonthlyExpenseSchedule,
  describeExpenseQuickEstimate,
} from '../../../functions/shared/expenses/calculations.js'

const props = defineProps({
  modelValue: { type: Object, required: true },
  disabled: Boolean,
})
const emit = defineEmits(['update:modelValue', 'edit'])
const { t } = useI18n()
const unit = ref('monthly')

const quick = computed(
  () =>
    describeExpenseQuickEstimate(props.modelValue, unit.value) || {
      unit: unit.value,
      amount: 0,
      annualAmount: 0,
      distribution: 'spread',
      custom: false,
    },
)
const unitOptions = computed(() => [
  { value: 'monthly', label: t('expenses.quickEstimate.perMonth') },
  { value: 'yearly', label: t('expenses.quickEstimate.perYear') },
])
const distributionOptions = computed(() => [
  { value: 'spread', label: t('expenses.quickEstimate.spread') },
  ...CALENDAR_MONTH_IDS.map((month) => ({
    value: month,
    label: t('expenses.quickEstimate.payIn', { month: t(`income.months.${month}`) }),
  })),
])

watch(
  () => props.modelValue,
  (value) => {
    const description = describeExpenseQuickEstimate(value)
    if (description) unit.value = description.unit
  },
  { immediate: true },
)

function setAmount(value) {
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null) return
  if (unit.value === 'monthly') {
    update(
      { amount, frequency: 'monthly' },
      buildMonthlyExpenseSchedule({ amount, frequency: 'monthly' }),
    )
    return
  }
  const distribution = quick.value.distribution || 'spread'
  update(
    {
      amount,
      frequency: 'yearly',
      ...(distribution !== 'spread' ? { startMonth: distribution } : {}),
    },
    buildAnnualExpenseSchedule(amount, distribution),
  )
}

function setDistribution(distribution) {
  const amount = quick.value.annualAmount
  update(
    {
      amount,
      frequency: 'yearly',
      ...(distribution !== 'spread' ? { startMonth: distribution } : {}),
    },
    buildAnnualExpenseSchedule(amount, distribution),
  )
}

function update(estimate, monthlyAmounts) {
  emit('update:modelValue', { ...props.modelValue, estimate, monthlyAmounts })
}
</script>

<style scoped lang="scss">
.expense-estimate-input {
  display: grid;
  gap: var(--space-2);
}

.estimate-controls {
  display: grid;
  grid-template-columns: minmax(7rem, 1fr) minmax(7.5rem, auto) auto;
  gap: var(--space-2);
  align-items: center;
}

.touch-icon {
  min-width: var(--touch-target-min);
  min-height: var(--touch-target-min);
}

.distribution-field {
  display: grid;
  gap: var(--space-1);
}

.custom-schedule,
.estimate-summary {
  margin: 0;
}

.custom-schedule {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--color-primary);
}

@media (max-width: 390px) {
  .estimate-controls {
    grid-template-columns: minmax(0, 1fr) minmax(6.75rem, auto) auto;
  }
}
</style>
