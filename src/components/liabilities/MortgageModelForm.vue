<template>
  <q-form ref="formElement" @submit.prevent="emit('submit')">
    <div class="financial-form-grid">
      <div class="dialog-field">
        <label>{{ t('liabilities.mortgage.originalPrincipal') }}</label>
        <q-input
          v-model="form.originalPrincipal"
          outlined
          type="number"
          min="0"
          step="0.01"
          :prefix="currencySymbol"
          lazy-rules
          :rules="[nonNegativeMoneyRule]"
        />
      </div>
      <div class="dialog-field">
        <label>{{ t('liabilities.mortgage.currentBalance') }}</label>
        <q-input
          v-model="form.currentBalance"
          outlined
          type="number"
          min="0"
          step="0.01"
          :prefix="currencySymbol"
          lazy-rules
          :rules="[currentBalanceRule]"
        />
      </div>
      <div class="dialog-field">
        <label>{{ t('liabilities.mortgage.annualInterestRate') }}</label>
        <q-input
          v-model="form.annualInterestRate"
          outlined
          type="number"
          min="0"
          max="100"
          step="0.01"
          suffix="%"
          lazy-rules
          :rules="[percentageRule]"
        />
      </div>
      <div class="dialog-field">
        <label>{{ t('liabilities.mortgage.monthlyPayment') }}</label>
        <q-input
          v-model="form.monthlyPayment"
          outlined
          type="number"
          min="0"
          step="0.01"
          :prefix="currencySymbol"
          :hint="t('liabilities.mortgage.monthlyPaymentHint')"
          lazy-rules
          :rules="[optionalPositiveMoneyRule]"
        />
      </div>
      <div class="dialog-field">
        <label>{{ t('liabilities.mortgage.startDate') }}</label>
        <q-input
          v-model="form.startDate"
          outlined
          type="date"
          lazy-rules
          :rules="[(value) => isCanonicalDate(value) || t('liabilities.mortgage.invalidDate')]"
        />
      </div>
      <div class="mortgage-form__term">
        <div class="dialog-field">
          <label>{{ t('liabilities.mortgage.termYears') }}</label>
          <q-input
            v-model="form.termYears"
            outlined
            type="number"
            min="0"
            max="100"
            step="1"
            lazy-rules
            :rules="[termPartRule]"
          />
        </div>
        <div class="dialog-field">
          <label>{{ t('liabilities.mortgage.termExtraMonths') }}</label>
          <q-input
            v-model="form.termExtraMonths"
            outlined
            type="number"
            min="0"
            max="11"
            step="1"
            lazy-rules
            :rules="[monthPartRule]"
          />
        </div>
      </div>
      <FinancialLinkedItems
        class="full-row"
        :draft="links"
        :disabled="saving"
        :read-only="readOnly"
        @open="emit('openLinked', $event)"
      />
    </div>

    <div class="financial-form-actions">
      <q-btn v-if="cancellable" flat no-caps :label="t('common.cancel')" @click="emit('cancel')" />
      <q-btn
        unelevated
        no-caps
        color="primary"
        type="submit"
        :label="t('common.save')"
        :loading="saving"
      />
    </div>
  </q-form>
</template>

<script setup>
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import FinancialLinkedItems from '@/components/financial/FinancialLinkedItems.vue'
import { isCanonicalDate } from '../../../functions/shared/core/dates.js'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import { currencySymbol } from '@/utils/formatters'

// Loan terms of the setup and parameters cards of MortgageDetailPage, which owns the draft and saves it.
defineProps({
  links: { type: Object, required: true },
  readOnly: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  cancellable: { type: Boolean, default: false },
})

const form = defineModel({ type: Object, required: true })
const emit = defineEmits(['submit', 'cancel', 'openLinked'])
const { t } = useI18n()
const formElement = ref(null)

defineExpose({ validate: () => formElement.value?.validate() })

function nonNegativeMoneyRule(value) {
  return normalizeNonNegativeMoneyOrNull(value) !== null || t('liabilities.mortgage.invalidAmount')
}

function currentBalanceRule(value) {
  const balance = normalizeNonNegativeMoneyOrNull(value)
  const principal = normalizeNonNegativeMoneyOrNull(form.value.originalPrincipal)
  return (
    (balance !== null && principal !== null && balance <= principal) ||
    t('liabilities.mortgage.invalidBalance')
  )
}

function optionalPositiveMoneyRule(value) {
  if (value === '' || value == null) return true
  const amount = normalizeNonNegativeMoneyOrNull(value)
  return (amount !== null && amount > 0) || t('liabilities.mortgage.invalidPayment')
}

function percentageRule(value) {
  const number = Number(value)
  return (
    (value !== '' && Number.isFinite(number) && number >= 0 && number <= 100) ||
    t('liabilities.mortgage.invalidRate')
  )
}

function termPartRule(value) {
  const number = Number(value)
  const total = number * 12 + Number(form.value.termExtraMonths)
  return (
    (Number.isInteger(number) && number >= 0 && number <= 100 && total > 0) ||
    t('liabilities.mortgage.invalidTerm')
  )
}

function monthPartRule(value) {
  const number = Number(value)
  const total = Number(form.value.termYears) * 12 + number
  return (
    (Number.isInteger(number) && number >= 0 && number <= 11 && total > 0) ||
    t('liabilities.mortgage.invalidTerm')
  )
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.dialog-field {
  @include financial-dialog-field;
  margin-bottom: 0;
}

.mortgage-form__term {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
  gap: var(--space-3);
}
</style>
