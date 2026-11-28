<template>
  <AppFormDialog
    :title="income ? t('income.form.editTitle') : t(category.addLabelKey)"
    :cancel-label="t('common.cancel')"
    width="42rem"
    :disabled="saving"
    @submit="submit"
    @cancel="$emit('cancel')"
  >
    <div class="income-form">
      <div class="dialog-field">
        <label>{{ t('income.form.subcategory') }}</label>
        <q-select
          v-model="subcategoryId"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          emit-value
          map-options
          :options="subcategoryOptions"
          :disable="Boolean(income)"
        >
          <template #prepend><q-icon :name="category.icon" /></template>
        </q-select>
      </div>
      <div class="dialog-field">
        <label>{{ t('income.form.itemName') }}</label>
        <q-input
          v-model.trim="itemName"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          autofocus
          maxlength="80"
        />
      </div>
      <div v-if="isDividendIncome" class="dialog-field">
        <label>{{ t('income.form.linkPortfolio') }}</label>
        <q-select
          v-model="linkedPortfolioId"
          outlined
          clearable
          :dense="$q.screen.lt.sm"
          emit-value
          map-options
          :options="portfolioOptions"
          :disable="Boolean(income?.portfolioAssetId)"
          :hint="
            portfolioOptions.length
              ? t('income.form.linkPortfolioHint')
              : t('income.form.noPortfolios')
          "
          @update:model-value="applyLinkedPortfolio"
        >
          <template #prepend><q-icon name="account_balance_wallet" /></template>
        </q-select>
      </div>
      <div v-if="isDividendIncome" class="dialog-field dividend-reinvestment-field">
        <div class="reinvestment-label">
          <span>{{ t('income.form.dividendReinvestment') }}</span>
          <q-btn
            flat
            round
            dense
            type="button"
            icon="info_outline"
            class="reinvestment-info-button"
            :aria-label="t('income.form.dividendReinvestmentHint')"
            @click="reinvestmentInfoOpen = true"
          />
        </div>
        <div class="reinvestment-selector">
          <q-slider
            v-model="dividendReinvestmentPercentage"
            :min="0"
            :max="100"
            :step="5"
            color="primary"
            label
            :label-value="`${dividendReinvestmentPercentage}%`"
            :aria-label="t('income.form.dividendReinvestment')"
          />
          <strong>{{ dividendReinvestmentPercentage }}%</strong>
        </div>
      </div>
      <div class="dialog-field">
        <label>{{ t('income.form.notes') }}</label>
        <q-input
          v-model="notes"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          autogrow
          type="textarea"
          :placeholder="t('income.form.notesPlaceholder')"
        />
      </div>
      <div class="dialog-field calculation-method">
        <label>{{ t('income.form.calculationMethod') }}</label>
        <q-option-group
          v-if="category.id === 'employment'"
          v-model="calculationMode"
          inline
          :dense="$q.screen.lt.sm"
          type="radio"
          color="primary"
          :options="calculationModeOptions"
          :disable="portfolioControlsIncome"
          @update:model-value="changeCalculationMode"
        />
        <q-select
          v-else
          v-model="calculationMode"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          emit-value
          map-options
          :options="calculationModeOptions"
          :disable="portfolioControlsIncome"
          @update:model-value="changeCalculationMode"
        />
      </div>

      <template v-if="calculationMode === 'annual_salary'">
        <div class="amount-frequency">
          <div class="dialog-field">
            <label>{{ t('income.form.annualIncome') }}</label>
            <q-input
              v-model="annualAmount"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              type="number"
              min="0"
              step="0.01"
              :prefix="currencySymbol"
              :disable="portfolioControlsIncome"
              :rules="[moneyRule]"
            />
          </div>
          <div class="dialog-field">
            <label>{{ t('income.form.paymentsPerYear') }}</label>
            <q-input
              v-model="paymentsPerYear"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              type="number"
              min="1"
              step="1"
              :rules="[positiveIntegerRule]"
            />
          </div>
        </div>
      </template>

      <template v-else-if="calculationMode === 'monthly_schedule'">
        <div class="dialog-field">
          <label>{{ t('income.form.monthlyNetSalary') }}</label>
          <q-input
            v-model="monthlyAmount"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            type="number"
            min="0"
            step="0.01"
            :prefix="currencySymbol"
            :rules="[moneyRule]"
          />
        </div>
        <q-expansion-item
          icon="calendar_month"
          :label="t('income.form.yearBreakdown')"
          class="year-breakdown"
        >
          <q-markup-table flat bordered dense class="monthly-schedule">
            <thead>
              <tr>
                <th class="month-column text-left">{{ t('income.form.month') }}</th>
                <th class="salary-column text-center">
                  <span class="header-line">{{ t('income.form.monthlyNet') }}</span>
                  <span class="header-line">{{ t('income.form.salary') }}</span>
                </th>
                <th class="extra-column text-center">
                  <span class="header-line">{{ t('income.form.extra') }}</span>
                  <span class="header-line">{{ t('income.form.payment') }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="month in CALENDAR_MONTH_IDS" :key="month">
                <td>{{ t(`income.months.${month}`) }}</td>
                <td class="text-right">{{ formatCurrency(normalizedMonthlyAmount) }}</td>
                <td class="extra-payment-cell">
                  <q-btn
                    flat
                    dense
                    no-caps
                    class="extra-payment-value"
                    :class="{ empty: normalizedExtra(month) === 0 }"
                    :label="
                      normalizedExtra(month) > 0 ? formatCurrency(normalizedExtra(month)) : '—'
                    "
                    :aria-label="
                      t('income.form.extraForMonth', {
                        month: t(`income.months.${month}`),
                      })
                    "
                  >
                    <q-popup-edit
                      v-model="extrasByMonth[month]"
                      buttons
                      :label-set="t('common.save')"
                      :label-cancel="t('common.cancel')"
                      #default="scope"
                    >
                      <q-input
                        v-model="scope.value"
                        autofocus
                        dense
                        type="number"
                        min="0"
                        step="0.01"
                        :prefix="currencySymbol"
                        :label="
                          t('income.form.extraForMonth', {
                            month: t(`income.months.${month}`),
                          })
                        "
                        :rules="[moneyRule]"
                        @keyup.enter="scope.set"
                      />
                    </q-popup-edit>
                  </q-btn>
                </td>
              </tr>
            </tbody>
          </q-markup-table>
        </q-expansion-item>
      </template>

      <template v-else-if="calculationMode === 'recurring'">
        <div class="amount-frequency">
          <div class="dialog-field">
            <label>{{ t('income.form.amount') }}</label>
            <q-input
              v-model="recurringAmount"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              type="number"
              min="0"
              step="0.01"
              :prefix="currencySymbol"
              :disable="portfolioControlsIncome"
              :rules="[moneyRule]"
            />
          </div>
          <div class="dialog-field">
            <label>{{ t('income.form.frequency') }}</label>
            <q-select
              v-model="frequency"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="frequencyOptions"
              :disable="portfolioControlsIncome"
            />
          </div>
        </div>
      </template>

      <div v-else class="amount-frequency">
        <div class="dialog-field">
          <label>{{ t('income.form.oneTimeAmount') }}</label>
          <q-input
            v-model="oneTimeAmount"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            type="number"
            min="0"
            step="0.01"
            :prefix="currencySymbol"
            :rules="[moneyRule]"
          />
        </div>
        <div class="dialog-field">
          <label>{{ t('income.form.recognitionMonth') }}</label>
          <q-select
            v-model="oneTimeMonth"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            emit-value
            map-options
            :options="monthOptions"
          />
        </div>
      </div>

      <div v-if="members.length > 1" class="ownership-section">
        <h3>{{ t('income.ownership.label') }}</h3>
        <OwnershipEditor
          v-model="ownership"
          :members="members"
          hide-label
          @validity="ownershipValid = $event"
        />
      </div>
    </div>
    <template #actions>
      <q-btn
        v-if="income"
        flat
        no-caps
        color="negative"
        icon="delete_outline"
        :label="t('common.delete')"
        :disable="saving"
        @click="$emit('delete')"
      />
      <div class="primary-actions">
        <q-btn
          outline
          no-caps
          :label="t('common.cancel')"
          :disable="saving"
          @click="$emit('cancel')"
        />
        <q-btn
          unelevated
          no-caps
          color="primary"
          type="submit"
          :label="t('common.save')"
          :loading="saving"
          :disable="!formValid"
        />
      </div>
    </template>
  </AppFormDialog>

  <q-dialog v-model="reinvestmentInfoOpen" :position="$q.screen.lt.sm ? 'bottom' : undefined">
    <q-card class="reinvestment-info-card responsive-info-card">
      <span class="info-sheet-handle" aria-hidden="true" />
      <q-card-section>
        <div class="reinvestment-info-heading">
          <h2>{{ t('income.form.dividendReinvestmentInfoTitle') }}</h2>
          <q-btn flat round dense icon="close" :aria-label="t('common.close')" v-close-popup />
        </div>
        <p>{{ t('income.form.dividendReinvestmentHint') }}</p>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn unelevated no-caps color="primary" :label="t('common.close')" v-close-popup />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import OwnershipEditor from '@/components/financial/OwnershipEditor.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
import {
  calculateIncomeBreakdown,
  normalizeDisposableIncomePercent,
  normalizeIncomeCalculationModel,
  RECURRING_INCOME_FREQUENCIES,
} from '../../../functions/shared/income/calculations.js'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import {
  cloneOwnershipAllocation,
  createEqualMemberOwnership,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { currencySymbol, formatCurrency } from '@/utils/formatters'
import { resolveModelValueSource } from '../../../functions/shared/billing/model-management.js'

const props = defineProps({
  category: { type: Object, required: true },
  income: { type: Object, default: null },
  defaults: { type: Object, default: null },
  members: { type: Array, required: true },
  portfolios: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['save', 'cancel', 'delete'])
const { t } = useI18n()
const subcategoryId = ref('')
const itemName = ref('')
const notes = ref('')
const calculationMode = ref('recurring')
const annualAmount = ref('')
const paymentsPerYear = ref(12)
const monthlyAmount = ref('')
const extrasByMonth = ref(createEmptyExtras())
const recurringAmount = ref('')
const frequency = ref('monthly')
const oneTimeAmount = ref('')
const oneTimeMonth = ref('january')
const ownership = ref(createEqualMemberOwnership(props.members.map((member) => member.id)))
const ownershipValid = ref(true)
const lastAnnualValue = ref(0)
const linkedPortfolioId = ref(null)
const dividendReinvestmentPercentage = ref(0)
const reinvestmentInfoOpen = ref(false)

const subcategoryOptions = computed(() =>
  props.category.subcategories.map((value) => ({ value, label: t(`income.subtypes.${value}`) })),
)
const calculationModeOptions = computed(() =>
  props.category.calculationModes.map((value) => ({
    value,
    label: t(`income.calculationModes.${value}`),
  })),
)
const frequencyOptions = computed(() =>
  RECURRING_INCOME_FREQUENCIES.map((value) => ({ value, label: t(`income.frequencies.${value}`) })),
)
const monthOptions = computed(() =>
  CALENDAR_MONTH_IDS.map((value) => ({ value, label: t(`income.months.${value}`) })),
)
const isDividendIncome = computed(
  () => props.category.id === 'investments' && subcategoryId.value === 'dividends',
)
const portfolioOptions = computed(() =>
  props.portfolios.map((portfolio) => ({
    label: portfolio.itemName,
    value: portfolio.id,
    disable: !Number.isFinite(Number(portfolio.annualDividendIncome)),
  })),
)
const linkedPortfolio = computed(
  () => props.portfolios.find((portfolio) => portfolio.id === linkedPortfolioId.value) || null,
)
const portfolioControlsIncome = computed(
  () =>
    Boolean(linkedPortfolioId.value) &&
    (!linkedPortfolio.value ||
      resolveModelValueSource({
        hasModel: true,
        valueSource: linkedPortfolio.value.valueSource,
      }) === 'model'),
)
const calculation = computed(() => {
  if (calculationMode.value === 'annual_salary')
    return {
      mode: 'annual_salary',
      annualAmount: annualAmount.value,
      paymentsPerYear: paymentsPerYear.value,
    }
  if (calculationMode.value === 'monthly_schedule')
    return {
      mode: 'monthly_schedule',
      monthlyAmount: monthlyAmount.value,
      extrasByMonth: extrasByMonth.value,
    }
  if (calculationMode.value === 'one_time') {
    return { mode: 'one_time', amount: oneTimeAmount.value, month: oneTimeMonth.value }
  }
  return { mode: 'recurring', amount: recurringAmount.value, frequency: frequency.value }
})
const normalizedCalculation = computed(() => normalizeIncomeCalculationModel(calculation.value))
const formValid = computed(
  () =>
    Boolean(subcategoryId.value) &&
    Boolean(itemName.value.trim()) &&
    Boolean(normalizedCalculation.value) &&
    (!linkedPortfolioId.value || Boolean(linkedPortfolio.value)) &&
    ownershipValid.value,
)
const breakdown = computed(() => calculateIncomeBreakdown(calculation.value))
const normalizedMonthlyAmount = computed(
  () => normalizeNonNegativeMoneyOrNull(monthlyAmount.value) || 0,
)

watch(breakdown, (value) => {
  if (value) lastAnnualValue.value = value.annualValue
})
watch(() => [props.income, props.defaults, props.category.id], reset, { immediate: true })
watch(subcategoryId, (value) => {
  if (value !== 'dividends') linkedPortfolioId.value = null
})

function reset() {
  const initial = props.income || props.defaults
  subcategoryId.value = initial?.subcategoryId || props.category.subcategories[0]
  itemName.value = initial?.itemName || ''
  notes.value = initial?.notes || ''
  linkedPortfolioId.value = initial?.portfolioAssetId || null
  const disposablePercentage = normalizeDisposableIncomePercent(initial?.disposablePercentage, 100)
  dividendReinvestmentPercentage.value = 100 - (disposablePercentage ?? 100)
  ownership.value = initial?.ownership
    ? cloneOwnershipAllocation(initial.ownership)
    : createEqualMemberOwnership(props.members.map((member) => member.id))
  ownershipValid.value = isValidOwnershipAllocation(
    ownership.value,
    props.members.map((member) => member.id),
  )
  setCalculation(initial?.calculation || defaultCalculation(props.category.calculationModes[0], 0))
  if (portfolioControlsIncome.value) applyLinkedPortfolio(linkedPortfolioId.value)
}

function applyLinkedPortfolio(portfolioId) {
  if (!portfolioId) return
  const portfolio = props.portfolios.find((candidate) => candidate.id === portfolioId)
  if (
    portfolio &&
    resolveModelValueSource({ hasModel: true, valueSource: portfolio.valueSource }) === 'manual'
  ) {
    return
  }
  const annualDividendIncome = normalizeNonNegativeMoneyOrNull(portfolio?.annualDividendIncome)
  if (!portfolio || annualDividendIncome === null) return

  calculationMode.value = 'recurring'
  recurringAmount.value = annualDividendIncome
  frequency.value = 'yearly'
  lastAnnualValue.value = annualDividendIncome
}

function setCalculation(value) {
  calculationMode.value = value.mode
  if (value.mode === 'annual_salary') {
    annualAmount.value = value.annualAmount
    paymentsPerYear.value = value.paymentsPerYear
  } else if (value.mode === 'monthly_schedule') {
    monthlyAmount.value = value.monthlyAmount
    extrasByMonth.value = { ...createEmptyExtras(), ...value.extrasByMonth }
  } else if (value.mode === 'one_time') {
    oneTimeAmount.value = value.amount
    oneTimeMonth.value = value.month || 'january'
  } else {
    recurringAmount.value = value.amount
    frequency.value = value.frequency
  }
}

function changeCalculationMode(mode) {
  setCalculation(defaultCalculation(mode, lastAnnualValue.value))
}

function defaultCalculation(mode, annualSeed) {
  if (mode === 'annual_salary') return { mode, annualAmount: annualSeed, paymentsPerYear: 12 }
  if (mode === 'monthly_schedule')
    return {
      mode,
      monthlyAmount: normalizeNonNegativeMoneyOrNull(annualSeed / 12) || 0,
      extrasByMonth: {},
    }
  if (mode === 'one_time') return { mode, amount: annualSeed, month: 'january' }
  return { mode: 'recurring', amount: annualSeed, frequency: 'yearly' }
}

const moneyRule = (value) =>
  normalizeNonNegativeMoneyOrNull(value) !== null || t('income.form.valueInvalid')
const positiveIntegerRule = (value) =>
  (Number.isInteger(Number(value)) && Number(value) > 0) || t('income.form.integerInvalid')
function normalizedExtra(month) {
  return normalizeNonNegativeMoneyOrNull(extrasByMonth.value[month]) || 0
}

function createEmptyExtras() {
  return Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 0]))
}

function submit() {
  if (!formValid.value) return
  emit('save', {
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
    itemName: itemName.value.trim(),
    notes: notes.value.trim(),
    calculation: normalizedCalculation.value,
    ownership: cloneOwnershipAllocation(ownership.value),
    disposablePercentage: isDividendIncome.value ? 100 - dividendReinvestmentPercentage.value : 100,
    portfolioAssetId: isDividendIncome.value ? linkedPortfolioId.value : null,
  })
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.income-form {
  display: grid;
  gap: 0.85rem;
}

.dialog-field {
  @include financial-dialog-field;
  margin-bottom: 0;
}

.reinvestment-label {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--color-copy);
  font-size: 0.86rem;
  font-weight: 700;
}

.reinvestment-info-button {
  color: var(--color-copy);
  font-size: 0.75rem;
}

.reinvestment-selector {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 3.5rem;
  align-items: center;
  gap: 1rem;
  min-height: 3.5rem;
  padding: 0 1rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-button);
}

.reinvestment-selector strong {
  text-align: right;
}

.reinvestment-info-card {
  width: min(28rem, calc(100vw - 2rem));
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-dialog);
}

.reinvestment-info-card > .q-card__section {
  padding: 1.5rem 1.75rem 1rem;
}

.reinvestment-info-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.reinvestment-info-heading h2,
.reinvestment-info-card p {
  margin: 0;
}

.reinvestment-info-heading h2 {
  color: var(--color-ink);
  font-size: 1.35rem;
  line-height: 1.2;
}

.reinvestment-info-card p {
  margin-top: 0.75rem;
  color: var(--color-copy);
  line-height: 1.55;
}

.reinvestment-info-card > .q-card__actions {
  padding: 0.5rem 1.75rem 1.5rem;
}

.calculation-method :deep(.q-option-group) {
  display: flex;
  min-height: 3.5rem;
  align-items: center;
  padding: 0.35rem 0.65rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-button);
}

.amount-frequency {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}
.monthly-schedule {
  margin-top: 0.5rem;
  overflow: visible;
}
.year-breakdown {
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.year-breakdown :deep(.q-item) {
  min-height: 4.25rem;
  padding: 0.75rem 1rem;
  color: var(--color-ink);
  font-weight: 700;
}

.year-breakdown :deep(.q-expansion-item__content) {
  padding: 0 1rem 1rem;
}
.extra-payment-cell {
  width: 8rem;
  text-align: right;
}
.extra-payment-value {
  min-width: 6.5rem;
  color: var(--color-ink);
  font-weight: 600;
}
.extra-payment-value.empty {
  color: var(--color-copy);
  font-weight: 400;
}
.extra-payment-value :deep(.q-btn__content) {
  justify-content: flex-end;
  width: 100%;
}
.header-line + .header-line {
  margin-left: 0.25em;
}
.ownership-section {
  margin-top: 0.4rem;
}
.ownership-section h3 {
  margin: 0 0 0.75rem;
  font-size: 1rem;
  line-height: 1.2;
}

@media (max-width: 599px) {
  .reinvestment-info-card {
    width: 100vw;
    max-width: none;
    border-width: 1px 0 0;
    border-radius: 1.8rem 1.8rem 0 0;
    padding-bottom: env(safe-area-inset-bottom);
  }

  .reinvestment-info-card > .q-card__section {
    padding: 1rem 1.25rem 0.75rem;
  }

  .reinvestment-info-card > .q-card__actions {
    padding: 0.5rem 1.25rem 1rem;
  }

  .reinvestment-info-card > .q-card__actions .q-btn {
    width: 100%;
  }
}

@media (max-width: 520px) {
  .calculation-method :deep(.q-option-group) {
    min-height: 2.75rem;
    padding: 0.2rem 0.4rem;
  }

  .amount-frequency {
    grid-template-columns: 1fr;
  }

  .year-breakdown :deep(.q-item) {
    padding-right: 0.75rem;
    padding-left: 0.75rem;
  }

  .year-breakdown :deep(.q-expansion-item__content) {
    padding: 0 0.65rem 0.65rem;
  }

  .monthly-schedule {
    width: 100%;
    overflow: hidden;
    font-size: 0.72rem;
  }

  .monthly-schedule :deep(table) {
    width: 100%;
    table-layout: fixed;
  }

  .monthly-schedule :deep(th),
  .monthly-schedule :deep(td) {
    height: auto;
    padding: 0.55rem 0.35rem;
  }

  .monthly-schedule :deep(th) {
    overflow-wrap: anywhere;
    line-height: 1.2;
    white-space: normal;
  }

  .header-line {
    display: block;
    margin-left: 0;
    text-align: center;
  }

  .monthly-schedule :deep(.month-column) {
    width: 29%;
  }

  .monthly-schedule :deep(.salary-column) {
    width: 35%;
  }

  .monthly-schedule :deep(.extra-column) {
    width: 36%;
  }

  .extra-payment-cell {
    width: auto;
  }

  .extra-payment-value {
    width: 100%;
    min-width: 0;
    padding: 0;
    font-size: 0.72rem;
  }
}
</style>
