<template>
  <div class="extra-payments">
    <MonthChipSelector
      :model-value="selectedMonths"
      :label="t('income.form.extraPayments')"
      @toggle="toggle"
    />
    <div v-if="selectedMonths.length" class="financial-form-grid">
      <div v-for="month in selectedMonths" :key="month" class="dialog-field">
        <label>{{
          t('income.form.extraPaymentFor', { month: t(`income.months.${month}`) })
        }}</label>
        <q-input
          :model-value="modelValue[month]"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          type="number"
          min="0"
          step="0.01"
          :prefix="currencySymbol"
          :rules="[moneyRule]"
          @update:model-value="setAmount(month, $event)"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import MonthChipSelector from '@/components/financial/MonthChipSelector.vue'
import { currencySymbol } from '@/utils/formatters'

/**
 * Month selector plus one independent amount per selected month. A month is selected while it has
 * an entry in the model, so a bonus and a full extra salary can coexist; the parent owns the data
 * and the salary arithmetic.
 */
const props = defineProps({
  // Amount (or the text being typed) of each selected month.
  modelValue: { type: Object, required: true },
  // Amount suggested when a month is selected.
  suggestedAmount: { type: [Number, String], default: '' },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()

const selectedMonths = computed(() =>
  CALENDAR_MONTH_IDS.filter((month) => month in props.modelValue),
)
const moneyRule = (value) =>
  normalizeNonNegativeMoneyOrNull(value) !== null || t('income.form.valueInvalid')

function toggle({ month, selected }) {
  const next = { ...props.modelValue }
  if (!selected) delete next[month]
  else next[month] = normalizeNonNegativeMoneyOrNull(props.suggestedAmount) ?? ''
  emit('update:modelValue', next)
}

function setAmount(month, value) {
  emit('update:modelValue', { ...props.modelValue, [month]: value })
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.dialog-field {
  @include financial-dialog-field;
}
</style>
