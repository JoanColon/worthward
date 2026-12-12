<template>
  <AppFormDialog
    :title="income ? t('income.form.editTitle') : t(category.addLabelKey)"
    :subtitle="showsSubcategorySelect ? '' : contextSubtitle"
    :cancel-label="t('common.cancel')"
    width="42rem"
    :disabled="saving"
    @submit="submit"
    @cancel="requestCancel"
  >
    <q-tabs v-model="tab" dense align="left" no-caps class="financial-form-tabs">
      <q-tab name="overview" :label="t('financialForm.overviewTab')" />
      <q-tab
        name="monthly"
        :label="t('financialForm.monthlyTab')"
        :alert="allocationIncomplete ? 'warning' : false"
      />
      <q-tab name="settings" :label="t('financialForm.settingsTab')" />
    </q-tabs>
    <fieldset :disabled="saving" class="financial-form-fields">
      <div v-show="tab === 'overview'" class="financial-form-stack">
        <div v-if="showsSubcategorySelect" class="dialog-field">
          <label>{{ t('income.form.subcategory') }}</label>
          <q-select
            v-model="subcategoryId"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            emit-value
            map-options
            :options="subcategoryOptions"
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
            :rules="[(value) => Boolean(value) || t('income.form.nameRequired')]"
          />
        </div>

        <!-- Salary and rental: the calculation method also fixes the temporal distribution. -->
        <template v-if="isMethodForm">
          <div class="dialog-field">
            <label>{{ t('income.form.calculationMethod') }}</label>
            <q-option-group
              :model-value="method"
              type="radio"
              color="primary"
              class="financial-form-options"
              :options="methodOptions"
              @update:model-value="changeMethod"
            />
          </div>
          <div v-if="method === 'monthly'" class="financial-form-stack">
            <div class="dialog-field">
              <label>{{
                t(
                  isSalaryForm
                    ? 'income.form.baseMonthlySalary'
                    : 'income.form.monthlyRentalIncome',
                )
              }}</label>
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
            <div v-if="isSalaryForm" class="dialog-field">
              <label>{{ t('income.form.extraPayments') }}</label>
              <p class="app-caption financial-form-copy">
                {{ t('income.form.extraPaymentsHint') }}
              </p>
              <ExtraPaymentsField v-model="extrasByMonth" :suggested-amount="monthlyAmount" />
            </div>
            <div v-else class="dialog-field">
              <label>{{ t('income.form.rentalMonths') }}</label>
              <p class="app-caption financial-form-copy">{{ t('income.form.rentalMonthsHint') }}</p>
              <MonthChipSelector v-model="rentalMonths" :label="t('income.form.rentalMonths')" />
            </div>
          </div>
          <div v-else class="dialog-field">
            <label>{{
              t(isSalaryForm ? 'income.form.annualNetSalary' : 'income.form.annualRentalIncome')
            }}</label>
            <q-input
              v-model="methodAnnualAmount"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              type="number"
              min="0"
              step="0.01"
              :prefix="currencySymbol"
              :rules="[moneyRule]"
            />
            <p class="app-caption financial-form-copy">
              {{
                method === 'annual'
                  ? t('income.form.annualSalaryCopy')
                  : t(
                      isSalaryForm
                        ? 'income.form.irregularSalaryCopy'
                        : 'income.form.irregularRentalCopy',
                    )
              }}
            </p>
          </div>
          <section v-if="isSalaryForm && method === 'monthly'" class="financial-form-breakdown">
            <div class="financial-form-breakdown__row">
              <span class="app-caption">{{ t('income.form.baseSalary') }}</span>
              <strong class="app-row-value">{{ formatCurrency(salaryBaseAnnual) }}</strong>
            </div>
            <div class="financial-form-breakdown__row">
              <span class="app-caption">{{ t('income.form.extraPayments') }}</span>
              <strong class="app-row-value">{{ formatCurrency(salaryExtrasAnnual) }}</strong>
            </div>
            <div class="financial-form-breakdown__row">
              <span class="app-caption"
                ><q-icon name="calendar_month" /> {{ t('income.form.annualExpectedIncome') }}</span
              >
              <strong class="app-row-value">{{ formatCurrency(annualExpectedIncome) }}</strong>
            </div>
          </section>
          <div v-else class="financial-form-summary" aria-live="polite">
            <span class="app-caption"
              ><q-icon name="calendar_month" /> {{ t('income.form.annualExpectedIncome') }}</span
            >
            <strong class="app-row-value">{{ formatCurrency(annualExpectedIncome) }}</strong>
          </div>
        </template>

        <!-- Dividends: the annual amount (the linked portfolio supplies it only while sync is on),
             then how it is paid. The portfolio link itself lives in Settings > Linked items. -->
        <template v-else-if="isDividendIncome">
          <div v-if="isLinkedDividend" class="financial-form-linked">
            <q-icon name="account_balance_wallet" />
            <div>
              <strong class="app-row-title">{{ linkedPortfolio?.itemName }}</strong>
              <span class="app-caption">{{ t('income.form.linkedManaged') }}</span>
            </div>
            <strong class="app-row-value">{{ formatCurrency(annualExpectedIncome) }}</strong>
          </div>
          <div v-else class="dialog-field">
            <label>{{ t('income.form.annualDividendIncome') }}</label>
            <q-input
              v-model="recurringAmount"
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
            <label>{{ t('financialForm.paymentDistribution') }}</label>
            <q-select
              :model-value="distribution"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="yearlyDistributionOptions"
              @update:model-value="changeDistribution"
            />
          </div>
          <DividendAnnualSummary
            :annual="annualExpectedIncome"
            :reinvested="reinvestedAnnual"
            :disposable="disposableAnnual"
            :reinvested-percent="dividendReinvestmentPercentage"
          />
        </template>

        <!-- Any other income: a recurring amount on its frequency, or a one-time amount. -->
        <template v-else>
          <div v-if="showsCalculationMethod" class="dialog-field">
            <label>{{ t('income.form.calculationMethod') }}</label>
            <q-select
              :model-value="calculationMode"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="calculationModeOptions"
              @update:model-value="changeCalculationMode"
            />
          </div>
          <div v-if="calculationMode === 'recurring'" class="financial-form-grid">
            <div class="dialog-field">
              <label>{{
                isIrregular ? t('expenses.form.totalAnnualAmount') : t('income.form.amount')
              }}</label>
              <q-input
                v-model="recurringAmount"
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
              <label>{{ t('income.form.frequency') }}</label>
              <q-select
                :model-value="frequency"
                outlined
                :dense="$q.screen.lt.sm"
                hide-bottom-space
                emit-value
                map-options
                :options="frequencyOptions"
                @update:model-value="changeFrequency"
              />
            </div>
            <div v-if="frequency === 'yearly'" class="dialog-field full-row">
              <label>{{ t('financialForm.paymentDistribution') }}</label>
              <q-select
                :model-value="distribution"
                outlined
                :dense="$q.screen.lt.sm"
                hide-bottom-space
                emit-value
                map-options
                :options="yearlyDistributionOptions"
                @update:model-value="changeDistribution"
              />
            </div>
            <template v-else-if="frequency === 'quarterly'">
              <div class="dialog-field" :class="{ 'full-row': distribution !== 'frequency' }">
                <label>{{ t('financialForm.paymentDistribution') }}</label>
                <q-select
                  :model-value="distribution"
                  outlined
                  :dense="$q.screen.lt.sm"
                  hide-bottom-space
                  emit-value
                  map-options
                  :options="periodicDistributionOptions"
                  @update:model-value="changeDistribution"
                />
              </div>
              <div v-if="distribution === 'frequency'" class="dialog-field">
                <label>{{ t('expenses.form.startingMonth') }}</label>
                <q-select
                  v-model="startMonth"
                  outlined
                  :dense="$q.screen.lt.sm"
                  hide-bottom-space
                  emit-value
                  map-options
                  :options="monthOptions"
                />
              </div>
            </template>
          </div>
          <div v-else class="financial-form-grid">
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
          <div class="financial-form-summary" aria-live="polite">
            <span class="app-caption"
              ><q-icon name="calendar_month" /> {{ t('income.form.annualExpectedIncome') }}</span
            >
            <strong class="app-row-value"
              >{{ formatCurrency(annualExpectedIncome) }} / {{ t('dashboard.year') }}</strong
            >
          </div>
        </template>

        <div v-if="isIrregular" class="financial-form-notice" aria-live="polite">
          <q-icon :name="allocationIncomplete ? 'info' : 'check_circle'" />
          <div>
            <strong>{{ t('expenses.form.fillMonthlySchedule') }}</strong>
            <span>{{
              t('financialForm.allocation.summary', {
                allocated: formatCurrency(allocation.allocated),
                total: formatCurrency(allocation.annual),
              })
            }}</span>
          </div>
        </div>
        <FinancialLinkIndicator :draft="links" @manage="tab = 'settings'" />
      </div>

      <section v-show="tab === 'monthly'" class="form-section">
        <p class="app-caption financial-form-copy">{{ monthlyCopy }}</p>
        <MonthlyAmountsTable
          :amounts="tableAmounts"
          :amount-label="tableAmountLabel"
          :editable="monthlyEditable"
          :extra-columns="tableExtraColumns"
          :allocation="isIrregular ? allocation : null"
          :can-adopt-allocated="!isLinkedDividend"
          @update:month="setMonthAmount"
          @adopt-allocated="recurringAmount = $event"
        />
      </section>

      <section v-show="tab === 'settings'" class="form-section">
        <div class="financial-form-stack">
          <FinancialLinkedItems :draft="links" :disabled="saving" @open="openLinked" />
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
            <div class="financial-form-breakdown">
              <div class="financial-form-breakdown__row">
                <span class="app-caption">{{ t('income.form.reinvestedDividends') }}</span>
                <strong class="app-row-value">{{ formatCurrency(reinvestedAnnual) }}</strong>
              </div>
              <div class="financial-form-breakdown__row">
                <span class="app-caption">{{ t('income.form.disposableIncome') }}</span>
                <strong class="app-row-value">{{ formatCurrency(disposableAnnual) }}</strong>
              </div>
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
        </div>
        <div v-if="members.length > 1" class="financial-form-ownership">
          <h3 class="app-row-title">{{ t('income.ownership.label') }}</h3>
          <OwnershipEditor
            v-model="ownership"
            :members="members"
            hide-label
            @validity="ownershipValid = $event"
          />
        </div>
      </section>
    </fieldset>
    <template #actions>
      <FinancialFormFooter
        :menu-name="income ? t('income.form.editTitle') : t(category.addLabelKey)"
        :submit-label="income ? t('income.form.saveChanges') : t('income.form.addIncomeAction')"
        :saving="saving"
        :submit-disabled="!formValid"
        @cancel="requestCancel"
      >
        <template v-if="income" #menu>
          <q-item clickable v-close-popup class="text-negative" @click="$emit('delete')">
            <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
            <q-item-section>{{ t('common.delete') }}</q-item-section>
          </q-item>
        </template>
      </FinancialFormFooter>
    </template>
    <DiscardChangesDialog v-model="discardDialog" @confirm="confirmDiscard" />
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
import DiscardChangesDialog from '@/components/financial/DiscardChangesDialog.vue'
import FinancialFormFooter from '@/components/financial/FinancialFormFooter.vue'
import MonthChipSelector from '@/components/financial/MonthChipSelector.vue'
import MonthlyAmountsTable from '@/components/financial/MonthlyAmountsTable.vue'
import OwnershipEditor from '@/components/financial/OwnershipEditor.vue'
import DividendAnnualSummary from '@/components/income/DividendAnnualSummary.vue'
import ExtraPaymentsField from '@/components/income/ExtraPaymentsField.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { useDiscardGuard } from '@/composables/useDiscardGuard'
import FinancialLinkedItems from '@/components/financial/FinancialLinkedItems.vue'
import FinancialLinkIndicator from '@/components/financial/FinancialLinkIndicator.vue'
import { useRoute, useRouter } from 'vue-router'
import { useFinancialLinkDraft } from '@/composables/useFinancialLinkDraft'
import { linkedItemLocation } from '@/utils/financial-link-routes'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
import {
  DISTRIBUTION_IRREGULAR,
  DISTRIBUTION_SPREAD,
  isAnnualDistribution,
  scaleMonthlyPattern,
  spreadAnnualAmount,
  summarizeAllocation,
  sumMonthlyAmounts,
} from '../../../functions/shared/core/payment-schedule.js'
import {
  INCOME_FREQUENCY_DISTRIBUTION,
  RECURRING_INCOME_FREQUENCIES,
  calculateAnnualIncomeAmount,
  calculateIncomeMonthlySchedule,
  buildMonthlyRentCalculation,
  describeAnnualIncomeDistribution,
  describeRentalIncome,
  detectMonthlyPaymentPattern,
  normalizeDisposableIncomePercent,
  normalizeIncomeCalculationModel,
  splitIncomeByDisposablePercentage,
} from '../../../functions/shared/income/calculations.js'
import {
  normalizeNonNegativeMoneyOrNull,
  roundMoneyOrZero,
} from '../../../functions/shared/core/money.js'
import {
  cloneOwnershipAllocation,
  createEqualMemberOwnership,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { currencySymbol, formatCurrency } from '@/utils/formatters'
import { dividendAutomationEffective } from '../../../functions/shared/financial-links/index.js'

const props = defineProps({
  category: { type: Object, required: true },
  income: { type: Object, default: null },
  defaults: { type: Object, default: null },
  members: { type: Array, required: true },
  workspaceEntitlement: { type: Object, default: null },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['save', 'cancel', 'delete'])
const { t } = useI18n()
const tab = ref('overview')
const subcategoryId = ref('')
const itemName = ref('')
const notes = ref('')
const calculationMode = ref('recurring')
const annualAmount = ref('')
// Persisted by the annual-salary model; no longer asked for, but a stored value is preserved.
const paymentsPerYear = ref(12)
const monthlyAmount = ref('')
// Extra payments by month: a month is selected while it has an entry (amount or text being typed).
const extrasByMonth = ref({})
const recurringAmount = ref('')
// Rental: the method and the months that pay the monthly rent (calendar order).
const rentalMethod = ref('monthly')
const rentalMonths = ref([...CALENDAR_MONTH_IDS])
const frequency = ref('monthly')
// Temporal distribution of a recurring income (see income/calculations.js); `startMonth` anchors
// a periodic cycle and `monthlyWeights` holds the amounts of an irregular one.
const distribution = ref(DISTRIBUTION_SPREAD)
const startMonth = ref('january')
const monthlyWeights = ref(createZeroSchedule())
const oneTimeAmount = ref('')
const oneTimeMonth = ref('january')
const ownership = ref(createEqualMemberOwnership(props.members.map((member) => member.id)))
const ownershipValid = ref(true)
const lastAnnualValue = ref(0)
const dividendReinvestmentPercentage = ref(0)
const reinvestmentInfoOpen = ref(false)
const route = useRoute()
const router = useRouter()
// Rental income links to its properties and dividends to their portfolio through the shared
// "Linked items" section; the dividend sync is the draft's own, independent choice.
const links = useFinancialLinkDraft({
  section: 'income',
  getItem: () => props.income,
  getDraftItem: () => ({
    id: props.income?.id,
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
  }),
  getEntitlement: () => props.workspaceEntitlement,
  sync: {
    types: ['portfolio_dividends'],
    preview: (type, row) => ({
      from: annualExpectedIncome.value,
      to: portfolioAnnualDividend(row.item),
    }),
    onChange: (type, row, enabled) => {
      if (enabled) applyLinkedPortfolio(row.item)
    },
  },
})
const { discardDialog, snapshot, requestCancel, requestLeave, confirmDiscard } = useDiscardGuard({
  getState: formState,
  isLocked: () => props.saving,
  onCancel: () => emit('cancel'),
})

// The subcategory is only chosen when creating and nothing in the context determines it.
const showsSubcategorySelect = computed(
  () => !props.income && props.category.subcategories.length > 1,
)
const contextSubtitle = computed(() =>
  [t(props.category.nameKey), subcategoryId.value && t(`income.subtypes.${subcategoryId.value}`)]
    .filter(Boolean)
    .join(' · '),
)
const subcategoryOptions = computed(() =>
  props.category.subcategories.map((value) => ({ value, label: t(`income.subtypes.${value}`) })),
)
// Salaries (employment, pensions and benefits) choose among three methods that also fix their
// distribution; dividends start from an annual amount; the rest is a recurring or one-time amount.
const isSalaryForm = computed(() => props.category.calculationModes.includes('monthly_schedule'))
const isRentalForm = computed(() => props.category.id === 'rental')
const isMethodForm = computed(() => isSalaryForm.value || isRentalForm.value)
const isDividendIncome = computed(
  () => props.category.id === 'investments' && subcategoryId.value === 'dividends',
)
const SALARY_METHOD_MODES = {
  annual: 'annual_salary',
  monthly: 'monthly_schedule',
  irregular: 'recurring',
}
const salaryMethod = computed(
  () =>
    Object.keys(SALARY_METHOD_MODES).find(
      (method) => SALARY_METHOD_MODES[method] === calculationMode.value,
    ) || 'annual',
)
const method = computed(() => (isRentalForm.value ? rentalMethod.value : salaryMethod.value))
const methodOptions = computed(() =>
  ['annual', 'monthly', 'irregular'].map((value) => ({
    value,
    label: t(`income.${isRentalForm.value ? 'rentalMethods' : 'salaryMethods'}.${value}`),
  })),
)
// The annual field of the annual and irregular methods: a salary stores its annual salary apart.
const methodAnnualAmount = computed({
  get: () =>
    isSalaryForm.value && salaryMethod.value === 'annual'
      ? annualAmount.value
      : recurringAmount.value,
  set: (value) => {
    if (isSalaryForm.value && salaryMethod.value === 'annual') annualAmount.value = value
    else recurringAmount.value = value
  },
})
const genericModes = computed(() =>
  props.category.calculationModes.filter((mode) => mode === 'recurring' || mode === 'one_time'),
)
const calculationModeOptions = computed(() =>
  genericModes.value.map((value) => ({ value, label: t(`income.calculationModes.${value}`) })),
)
const showsCalculationMethod = computed(() => genericModes.value.length > 1)
const frequencyOptions = computed(() =>
  RECURRING_INCOME_FREQUENCIES.map((value) => ({ value, label: t(`income.frequencies.${value}`) })),
)
const monthOptions = computed(() =>
  CALENDAR_MONTH_IDS.map((value) => ({ value, label: t(`income.months.${value}`) })),
)
const yearlyDistributionOptions = computed(() => [
  { value: DISTRIBUTION_SPREAD, label: t('financialForm.spread') },
  { value: DISTRIBUTION_IRREGULAR, label: t('financialForm.irregular') },
  ...monthOptions.value,
])
const periodicDistributionOptions = computed(() => [
  { value: INCOME_FREQUENCY_DISTRIBUTION, label: t('income.form.distributionByPayment') },
  { value: DISTRIBUTION_SPREAD, label: t('financialForm.spread') },
])
// The portfolio of the draft link; the draft owns whether its sync is on.
const linkedPortfolio = computed(() => links.rows('portfolio_dividends')[0]?.item || null)
const linkedPortfolioId = computed(() => linkedPortfolio.value?.id || null)
const portfolioSyncOn = computed(() => links.syncEnabled('portfolio_dividends'))
// The amount is the portfolio's only while its sync is on and still effective (source + Pro).
const isLinkedDividend = computed(
  () =>
    isDividendIncome.value &&
    portfolioSyncOn.value &&
    dividendAutomationEffective(
      { portfolioAssetId: linkedPortfolioId.value, portfolioIncomeSync: true },
      linkedPortfolio.value,
      props.workspaceEntitlement,
    ),
)

const calculation = computed(() => {
  if (isRentalForm.value) return rentalCalculation()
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
  return {
    mode: 'recurring',
    amount: recurringAmount.value,
    frequency: frequency.value,
    ...recurringDistributionFields(),
  }
})
const normalizedCalculation = computed(() => normalizeIncomeCalculationModel(calculation.value))
const isIrregular = computed(
  () =>
    (isRentalForm.value ? rentalMethod.value === 'irregular' : true) &&
    calculationMode.value === 'recurring' &&
    frequency.value === 'yearly' &&
    distribution.value === DISTRIBUTION_IRREGULAR,
)
const annualExpectedIncome = computed(() => calculateAnnualIncomeAmount(calculation.value) || 0)
const allocation = computed(() =>
  isIrregular.value ? summarizeAllocation(monthlyWeights.value, annualExpectedIncome.value) : null,
)
// A linked dividend that imports zero keeps its pattern: nothing needs allocating until it recovers.
const linkedAtZero = computed(() => isLinkedDividend.value && annualExpectedIncome.value === 0)
const allocationIncomplete = computed(
  () => isIrregular.value && allocation.value?.status !== 'complete' && !linkedAtZero.value,
)
const overviewValid = computed(
  () =>
    Boolean(subcategoryId.value) &&
    Boolean(itemName.value.trim()) &&
    Boolean(normalizedCalculation.value),
)
const formValid = computed(
  () => overviewValid.value && !allocationIncomplete.value && ownershipValid.value,
)

// What the Monthly tab shows. An irregular distribution displays the amounts being entered (zero
// while a linked dividend imports nothing), the other ones the schedule the engine derives.
const effectiveSchedule = computed(() => calculateIncomeMonthlySchedule(calculation.value))
const tableAmounts = computed(() => {
  if (isIrregular.value) return linkedAtZero.value ? createZeroSchedule() : monthlyWeights.value
  return effectiveSchedule.value || createZeroSchedule()
})
const tableAmountLabel = computed(() => {
  if (isSalaryForm.value && salaryMethod.value === 'monthly') return t('financialForm.total')
  if (isRentalForm.value) return t('income.form.rentalIncome')
  return t(isDividendIncome.value ? 'income.form.monthlyDividends' : 'income.form.monthlyAmount')
})
const monthlyEditable = computed(() => isIrregular.value && !linkedAtZero.value)
const monthlyCopy = computed(() => {
  if (isSalaryForm.value && salaryMethod.value === 'monthly')
    return t('income.form.monthlySalaryCopy')
  if (linkedAtZero.value) return t('income.form.linkedZeroCopy')
  return t(isIrregular.value ? 'income.form.irregularCopy' : 'income.form.automaticCopy')
})

// Monthly salary: the base and the extra payments are separate figures that add up per month.
const extraAmountsByMonth = computed(() =>
  Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month) => [
      month,
      normalizeNonNegativeMoneyOrNull(extrasByMonth.value[month]) || 0,
    ]),
  ),
)
const baseAmountsByMonth = computed(() =>
  Object.fromEntries(
    CALENDAR_MONTH_IDS.map((month) => [
      month,
      normalizeNonNegativeMoneyOrNull(monthlyAmount.value) || 0,
    ]),
  ),
)
const salaryBaseAnnual = computed(() => sumMonthlyAmounts(baseAmountsByMonth.value) ?? 0)
const salaryExtrasAnnual = computed(() => sumMonthlyAmounts(extraAmountsByMonth.value) ?? 0)

const disposableSplit = computed(() =>
  isDividendIncome.value
    ? splitIncomeByDisposablePercentage(
        tableAmounts.value,
        100 - dividendReinvestmentPercentage.value,
      )
    : null,
)
const tableExtraColumns = computed(() => {
  if (isSalaryForm.value && salaryMethod.value === 'monthly') {
    return [
      { key: 'base', label: t('income.form.base'), amounts: baseAmountsByMonth.value },
      { key: 'extra', label: t('income.form.extra'), amounts: extraAmountsByMonth.value },
    ]
  }
  if (!disposableSplit.value) return []
  return [
    {
      key: 'reinvested',
      label: t('income.form.reinvestedShort'),
      amounts: disposableSplit.value.reinvested,
      after: true,
    },
    {
      key: 'disposable',
      label: t('income.form.disposableShort'),
      amounts: disposableSplit.value.disposable,
      after: true,
    },
  ]
})
const disposableAnnual = computed(() => sumMonthlyAmounts(disposableSplit.value?.disposable) ?? 0)
const reinvestedAnnual = computed(() => sumMonthlyAmounts(disposableSplit.value?.reinvested) ?? 0)

watch(
  () => calculateAnnualIncomeAmount(calculation.value),
  (value) => {
    if (value != null) lastAnnualValue.value = value
  },
)
watch(() => [props.income, props.defaults, props.category.id], reset, { immediate: true })
watch(subcategoryId, (value) => {
  if (value === 'dividends' && props.category.id === 'investments') conformToDividend()
})

function createZeroSchedule() {
  return Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, 0]))
}

function rentalCalculation() {
  if (rentalMethod.value === 'monthly') {
    return buildMonthlyRentCalculation(monthlyAmount.value, rentalMonths.value)
  }
  return {
    mode: 'recurring',
    amount: recurringAmount.value,
    frequency: 'yearly',
    ...(rentalMethod.value === 'irregular'
      ? { distribution: DISTRIBUTION_IRREGULAR, monthlyWeights: monthlyWeights.value }
      : { distribution: DISTRIBUTION_SPREAD }),
  }
}

function recurringDistributionFields() {
  if (frequency.value === 'yearly') {
    return {
      distribution: distribution.value,
      ...(distribution.value === DISTRIBUTION_IRREGULAR
        ? { monthlyWeights: monthlyWeights.value }
        : {}),
    }
  }
  if (frequency.value === 'quarterly') {
    return distribution.value === INCOME_FREQUENCY_DISTRIBUTION
      ? { distribution: INCOME_FREQUENCY_DISTRIBUTION, startMonth: startMonth.value }
      : { distribution: DISTRIBUTION_SPREAD }
  }
  return {}
}

/**
 * Expresses a stored salary under the three salary methods without altering its monthly figures:
 * annual and monthly models are native, an evenly spread amount is an annual salary and anything
 * else keeps its schedule as an irregular distribution.
 */
function asSalaryCalculation(stored) {
  if (stored.mode === 'annual_salary' || stored.mode === 'monthly_schedule') return stored
  if (
    stored.mode === 'recurring' &&
    stored.frequency === 'yearly' &&
    stored.distribution === DISTRIBUTION_IRREGULAR
  ) {
    return stored
  }
  const described = describeAnnualIncomeDistribution(stored)
  if (!described) return defaultCalculation('annual_salary', 0)
  if (described.distribution === DISTRIBUTION_SPREAD) {
    return { mode: 'annual_salary', annualAmount: described.annualAmount, paymentsPerYear: 12 }
  }
  return {
    mode: 'recurring',
    amount: described.annualAmount,
    frequency: 'yearly',
    distribution: DISTRIBUTION_IRREGULAR,
    monthlyWeights: described.monthlyWeights || calculateIncomeMonthlySchedule(stored),
  }
}

/** Expresses a stored dividend as a yearly amount with its distribution, schedule unchanged. */
function asDividendCalculation(stored) {
  const described = describeAnnualIncomeDistribution(stored)
  if (!described) return stored
  return {
    mode: 'recurring',
    amount: described.annualAmount,
    frequency: 'yearly',
    distribution: described.distribution,
    ...(described.monthlyWeights ? { monthlyWeights: described.monthlyWeights } : {}),
  }
}

function conformToDividend() {
  if (calculationMode.value === 'recurring' && frequency.value === 'yearly') return
  const next = asDividendCalculation(calculation.value)
  setCalculation(
    next.mode === 'recurring' && next.frequency === 'yearly'
      ? next
      : defaultCalculation('recurring', lastAnnualValue.value),
  )
}

function reset() {
  tab.value = 'overview'
  const initial = props.income || props.defaults
  subcategoryId.value = initial?.subcategoryId || props.category.subcategories[0]
  itemName.value = initial?.itemName || ''
  notes.value = initial?.notes || ''
  const disposablePercentage = normalizeDisposableIncomePercent(initial?.disposablePercentage, 100)
  dividendReinvestmentPercentage.value = 100 - (disposablePercentage ?? 100)
  ownership.value = initial?.ownership
    ? cloneOwnershipAllocation(initial.ownership)
    : createEqualMemberOwnership(props.members.map((member) => member.id))
  ownershipValid.value = isValidOwnershipAllocation(
    ownership.value,
    props.members.map((member) => member.id),
  )
  if (isRentalForm.value) setRental(openedRental(initial))
  else setCalculation(openedCalculation(initial))
  links.reset()
  // An automated dividend opens showing the amount its portfolio supplies.
  if (isLinkedDividend.value) applyLinkedPortfolio(linkedPortfolio.value)
  snapshot()
}

function openedRental(initial) {
  return (
    (initial?.calculation && describeRentalIncome(initial.calculation)) || {
      method: 'monthly',
      monthlyAmount: 0,
      months: [...CALENDAR_MONTH_IDS],
      annualAmount: 0,
    }
  )
}

function setRental(described) {
  rentalMethod.value = described.method
  calculationMode.value = 'recurring'
  frequency.value = 'yearly'
  distribution.value =
    described.method === 'irregular' ? DISTRIBUTION_IRREGULAR : DISTRIBUTION_SPREAD
  monthlyAmount.value = described.monthlyAmount ?? ''
  rentalMonths.value = described.months ? [...described.months] : [...CALENDAR_MONTH_IDS]
  recurringAmount.value = described.annualAmount
  monthlyWeights.value = { ...createZeroSchedule(), ...described.monthlyWeights }
}

function openedCalculation(initial) {
  const stored = initial?.calculation
  if (!stored) return defaultCalculation(props.category.calculationModes[0], 0)
  if (isSalaryForm.value) return asSalaryCalculation(stored)
  if (props.category.id === 'investments' && initial.subcategoryId === 'dividends') {
    return asDividendCalculation(stored)
  }
  return stored
}

function portfolioAnnualDividend(portfolio) {
  return normalizeNonNegativeMoneyOrNull(
    portfolio?.detail?.portfolio?.summary?.annualDividendIncome,
  )
}

function applyLinkedPortfolio(portfolio) {
  const annualDividendIncome = portfolioAnnualDividend(portfolio)
  if (!portfolio || annualDividendIncome === null) return

  // The sheet provides the annual amount only: the distribution stays the income's own. An
  // irregular pattern is rescaled so the allocation keeps matching the imported amount.
  const keepsPattern =
    calculationMode.value === 'recurring' && distribution.value === DISTRIBUTION_IRREGULAR
  const rescaled =
    keepsPattern && annualDividendIncome > 0
      ? scaleMonthlyPattern(monthlyWeights.value, annualDividendIncome)
      : null
  calculationMode.value = 'recurring'
  recurringAmount.value = annualDividendIncome
  frequency.value = 'yearly'
  if (!isAnnualDistribution(distribution.value)) distribution.value = DISTRIBUTION_SPREAD
  if (rescaled) monthlyWeights.value = rescaled
  lastAnnualValue.value = annualDividendIncome
}

function setCalculation(value) {
  calculationMode.value = value.mode
  if (value.mode === 'annual_salary') {
    annualAmount.value = value.annualAmount
    paymentsPerYear.value = value.paymentsPerYear
  } else if (value.mode === 'monthly_schedule') {
    monthlyAmount.value = value.monthlyAmount
    extrasByMonth.value = { ...value.extrasByMonth }
  } else if (value.mode === 'one_time') {
    oneTimeAmount.value = value.amount
    oneTimeMonth.value = value.month || 'january'
  } else {
    recurringAmount.value = value.amount
    frequency.value = value.frequency
    // An income stored without a distribution keeps its legacy even spread.
    distribution.value = value.distribution || DISTRIBUTION_SPREAD
    startMonth.value = value.startMonth || 'january'
    monthlyWeights.value = value.monthlyWeights
      ? { ...createZeroSchedule(), ...value.monthlyWeights }
      : createZeroSchedule()
  }
}

function changeCalculationMode(mode) {
  setCalculation(defaultCalculation(mode, lastAnnualValue.value))
}

/**
 * Moves a salary between its methods keeping what the user already has: the annual amount carries
 * over, and Irregular starts from the monthly calendar currently in force.
 */
function changeSalaryMethod(method) {
  if (method === salaryMethod.value) return
  const annual = roundMoneyOrZero(annualExpectedIncome.value)
  if (method === 'annual') {
    calculationMode.value = 'annual_salary'
    annualAmount.value = annual
  } else if (method === 'monthly') {
    calculationMode.value = 'monthly_schedule'
    monthlyAmount.value = roundMoneyOrZero(annual / 12)
    extrasByMonth.value = {}
  } else {
    const schedule = effectiveSchedule.value || spreadAnnualAmount(annual)
    calculationMode.value = 'recurring'
    frequency.value = 'yearly'
    distribution.value = DISTRIBUTION_IRREGULAR
    recurringAmount.value = annual
    monthlyWeights.value = { ...createZeroSchedule(), ...schedule }
  }
}

function changeMethod(next) {
  if (isRentalForm.value) changeRentalMethod(next)
  else changeSalaryMethod(next)
}

/**
 * Moves a rental between its methods keeping the calendar in force: Irregular starts from the
 * current monthly amounts and Monthly rent recovers a same-amount pattern when there is one.
 */
function changeRentalMethod(next) {
  if (next === rentalMethod.value) return
  const annual = roundMoneyOrZero(annualExpectedIncome.value)
  const schedule = effectiveSchedule.value || spreadAnnualAmount(annual)
  if (next === 'monthly') {
    const pattern = detectMonthlyPaymentPattern(schedule)
    monthlyAmount.value = pattern ? pattern.monthlyAmount : roundMoneyOrZero(annual / 12)
    rentalMonths.value = pattern ? pattern.months : [...CALENDAR_MONTH_IDS]
  } else {
    recurringAmount.value = annual
    if (next === 'irregular') monthlyWeights.value = { ...createZeroSchedule(), ...schedule }
  }
  distribution.value = next === 'irregular' ? DISTRIBUTION_IRREGULAR : DISTRIBUTION_SPREAD
  rentalMethod.value = next
}

function changeFrequency(next) {
  const wasIrregular = isIrregular.value
  frequency.value = next
  // A new frequency starts from its natural distribution; leaving irregular drops the manual amounts.
  distribution.value = next === 'quarterly' ? INCOME_FREQUENCY_DISTRIBUTION : DISTRIBUTION_SPREAD
  if (wasIrregular) monthlyWeights.value = createZeroSchedule()
}

function changeDistribution(next) {
  if (next === DISTRIBUTION_IRREGULAR && distribution.value !== DISTRIBUTION_IRREGULAR) {
    // Entering the manual distribution keeps the calendar the income already had.
    monthlyWeights.value = { ...createZeroSchedule(), ...(effectiveSchedule.value || {}) }
  } else if (next !== DISTRIBUTION_IRREGULAR) {
    monthlyWeights.value = createZeroSchedule()
  }
  distribution.value = next
}

function setMonthAmount({ month, value }) {
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null) return
  monthlyWeights.value = { ...monthlyWeights.value, [month]: amount }
}

function defaultCalculation(mode, annualSeed) {
  if (mode === 'annual_salary') return { mode, annualAmount: annualSeed, paymentsPerYear: 12 }
  if (mode === 'one_time') return { mode, amount: annualSeed, month: 'january' }
  return {
    mode: 'recurring',
    amount: annualSeed,
    frequency: 'yearly',
    distribution: DISTRIBUTION_SPREAD,
  }
}

const moneyRule = (value) =>
  normalizeNonNegativeMoneyOrNull(value) !== null || t('income.form.valueInvalid')

// Every draft field, including those of tabs that are not visible, so no edit escapes the guard.
function formState() {
  return JSON.stringify([
    subcategoryId.value,
    itemName.value,
    notes.value,
    calculation.value,
    rentalMethod.value,
    rentalMonths.value,
    ownership.value,
    dividendReinvestmentPercentage.value,
    links.state(),
  ])
}

function openLinked(row) {
  requestLeave(() =>
    router.push(linkedItemLocation(String(route.params.workspaceId), row.section, row.item)),
  )
}

function submit() {
  if (!overviewValid.value) tab.value = 'overview'
  else if (allocationIncomplete.value) tab.value = 'monthly'
  else if (!ownershipValid.value) tab.value = 'settings'
  if (!formValid.value) return
  emit('save', {
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
    itemName: itemName.value.trim(),
    notes: notes.value.trim(),
    calculation: normalizedCalculation.value,
    ownership: cloneOwnershipAllocation(ownership.value),
    disposablePercentage: isDividendIncome.value ? 100 - dividendReinvestmentPercentage.value : 100,
    // Links and the dividend sync come from the shared draft (own fields only).
    portfolioAssetId: null,
    ...links.changes().fields,
  })
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.dialog-field {
  @include financial-dialog-field;
}

.reinvestment-label {
  display: flex;
  align-items: center;
  gap: var(--space-1);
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
  gap: var(--space-4);
  min-height: 3.5rem;
  padding: 0 var(--space-4);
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

@media (max-width: bp.$xs-max) {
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
</style>
