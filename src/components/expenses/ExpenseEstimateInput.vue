<template>
  <div class="expense-estimate-input" :class="{ 'expense-estimate-input--compact': compact }">
    <div class="estimate-controls" :class="{ 'estimate-controls--compact': compact }">
      <div class="estimate-field">
        <q-input
          :model-value="quick.amount"
          type="number"
          min="0"
          step="0.01"
          outlined
          hide-bottom-space
          :prefix="currencySymbol"
          :disable="disabled || quick.custom"
          :error="blank"
          :error-message="t('expenses.quickEdit.invalid')"
          :aria-label="t('expenses.quickEstimate.amount')"
          @update:model-value="setAmount"
        />
      </div>
      <div class="estimate-field">
        <q-select
          :model-value="unit"
          outlined
          emit-value
          map-options
          hide-bottom-space
          :options="unitOptions"
          :disable="disabled"
          :aria-label="t('expenses.quickEstimate.unit')"
          @update:model-value="setUnit"
        />
      </div>
      <q-btn
        v-if="!compact"
        flat
        round
        icon="edit"
        :disable="disabled"
        :aria-label="t('common.edit')"
        @click="$emit('edit')"
      />
    </div>

    <div v-if="!compact && unit === 'yearly' && !quick.custom" class="estimate-field">
      <label :for="distributionId">{{ t('expenses.quickEstimate.distribution') }}</label>
      <q-select
        :for="distributionId"
        :model-value="quick.distribution || 'spread'"
        outlined
        emit-value
        map-options
        hide-bottom-space
        :options="distributionOptions"
        :disable="disabled"
        @update:model-value="setDistribution"
      />
    </div>

    <p v-if="!compact && quick.custom" class="estimate-note app-caption">
      <q-icon name="calendar_month" /> {{ t('expenses.quickEstimate.customSchedule') }}
    </p>
    <p v-if="!compact" class="estimate-note app-caption">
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
import { computed, ref, useId, watch } from 'vue'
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
  compact: Boolean,
})
const emit = defineEmits(['update:modelValue', 'edit'])
const { t } = useI18n()
const unit = ref('monthly')
// The amount field holds something that is not a valid amount.
const blank = ref(false)
const distributionId = useId()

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
  // An empty or invalid entry keeps the stored amount: say so instead of looking accepted.
  blank.value = amount === null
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

function setUnit(value) {
  if (!props.compact) {
    unit.value = value
    return
  }
  const annualAmount = quick.value.annualAmount
  unit.value = value
  if (value === 'monthly') {
    const estimate = { amount: annualAmount / 12, frequency: 'monthly' }
    update(estimate, buildMonthlyExpenseSchedule(estimate))
    return
  }
  const estimate = { amount: annualAmount, frequency: 'yearly' }
  update(estimate, buildAnnualExpenseSchedule(annualAmount, 'spread'))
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
@use '@/css/mixins' as *;

.expense-estimate-input {
  display: grid;
  gap: var(--space-2);
}

.estimate-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(6.75rem, auto) auto;
  gap: var(--space-2);
  align-items: center;
}

.estimate-controls--compact {
  grid-template-columns: minmax(0, 1fr) minmax(6.75rem, auto);
}

// Same field geometry as ExpenseForm, so both views of the configurator match.
.estimate-field {
  @include financial-dialog-field;
  margin-bottom: 0;
}

.estimate-note {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  margin: 0;
}
</style>
