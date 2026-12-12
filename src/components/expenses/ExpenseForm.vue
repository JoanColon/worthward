<template>
  <AppFormDialog
    :title="formTitle"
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
    <p v-if="warning" class="app-body financial-form-copy" role="note">{{ warning }}</p>
    <fieldset :disabled="formLocked" :inert="formLocked || undefined" class="financial-form-fields">
      <div v-show="tab === 'overview'">
        <div v-if="showsSubcategorySelect" class="dialog-field">
          <label>{{ t('expenses.form.subcategory') }}</label>
          <q-select
            v-model="subcategoryId"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            emit-value
            map-options
            :options="subcategoryOptions"
            :rules="[(value) => Boolean(value) || t('expenses.validation.typeRequired')]"
            @update:model-value="applySuggestion"
          >
            <template #prepend>
              <q-icon :name="suggestionIcon" />
            </template>
          </q-select>
        </div>

        <div v-if="!estimateIdentity" class="dialog-field">
          <label>{{ t('expenses.form.expenseName') }}</label>
          <q-input
            v-model="itemName"
            :readonly="fixedItemName"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            :placeholder="t('expenses.form.expenseNamePlaceholder')"
            :rules="[
              (value) => Boolean(value?.trim()) || t('expenses.validation.itemNameRequired'),
            ]"
          />
        </div>

        <div class="financial-form-grid">
          <div class="dialog-field">
            <label>{{
              isIrregular ? t('expenses.form.totalAnnualAmount') : t('expenses.form.amount')
            }}</label>
            <q-input
              v-model.number="amount"
              type="number"
              min="0"
              step="0.01"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              :prefix="currencySymbol"
              :disable="managedByMortgage"
              :rules="[(value) => value >= 0 || t('expenses.validation.amount')]"
            />
          </div>
          <div class="dialog-field">
            <label>{{ t('expenses.form.frequency') }}</label>
            <q-select
              v-model="frequency"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="frequencyOptions"
              :disable="managedByMortgage"
            />
          </div>
          <div v-if="showsMonthSelector" class="dialog-field full-row">
            <label>{{ monthSelectorLabel }}</label>
            <q-select
              v-model="startMonth"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="monthOptions"
              :disable="managedByMortgage"
            />
          </div>
        </div>

        <div class="financial-form-summary" aria-live="polite">
          <span class="app-caption"
            ><q-icon name="calendar_month" /> {{ t('expenses.form.annualExpectedCost') }}</span
          >
          <strong class="app-row-value"
            >{{ formatCurrency(annualExpectedCost) }} / {{ t('dashboard.year') }}</strong
          >
        </div>
        <p
          v-if="siblingExpenses.length && !expense"
          class="app-body financial-form-copy"
          aria-live="polite"
        >
          {{
            t('expenses.planning.newGroupTotal', { amount: formatCurrency(projectedGroupTotal) })
          }}
        </p>

        <div v-if="isIrregular" class="financial-form-notice" aria-live="polite">
          <q-icon :name="allocationIncomplete ? 'info' : 'check_circle'" />
          <div>
            <strong>{{ t('expenses.form.fillMonthlySchedule') }}</strong>
            <span>
              {{
                t('financialForm.allocation.summary', {
                  allocated: formatCurrency(allocation.allocated),
                  total: formatCurrency(allocation.annual),
                })
              }}
            </span>
          </div>
        </div>

        <div v-if="managedByMortgage" class="financial-form-notice">
          <q-icon name="account_balance" />
          <div>
            <strong>{{ t('expenses.form.managedByMortgage') }}</strong>
            <span>{{
              linkedMortgage?.itemName || t('expenses.form.linkedMortgageUnavailable')
            }}</span>
          </div>
        </div>
        <FinancialLinkIndicator v-else :draft="links" @manage="tab = 'settings'" />
      </div>

      <section v-if="monthlyAmounts" v-show="tab === 'monthly'" class="form-section">
        <p class="app-row-title form-section__title">{{ monthlyScheduleSummary }}</p>
        <p class="app-caption financial-form-copy">{{ t('expenses.planning.currentPlanCopy') }}</p>
        <MonthlyAmountsTable
          :amounts="monthlyAmounts"
          :amount-label="t('expenses.form.modelAmount')"
          :editable="monthlyEditable"
          :allocation="isIrregular ? allocation : null"
          :can-adopt-allocated="!managedByMortgage"
          @update:month="setMonthAmount"
          @adopt-allocated="amount = $event"
        />
      </section>

      <section v-show="tab === 'settings'" class="form-section">
        <div class="financial-form-stack">
          <FinancialLinkedItems :draft="links" :read-only="formLocked" @open="openLinked" />
          <div class="dialog-field">
            <label>{{ t('expenses.form.variability') }}</label>
            <q-select
              v-model="variability"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="variabilityOptions"
              :disable="managedByMortgage"
            />
          </div>
          <div class="dialog-field">
            <label>{{ t('expenses.form.recurrence') }}</label>
            <q-select
              v-model="recurrence"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="recurrenceOptions"
              :disable="managedByMortgage"
            />
          </div>
          <div class="dialog-field">
            <label>{{ t('expenses.form.necessity') }}</label>
            <q-select
              v-model="necessity"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              emit-value
              map-options
              :options="necessityOptions"
              :rules="[(value) => Boolean(value) || t('expenses.validation.necessityRequired')]"
              @update:model-value="necessityChosen = true"
            />
          </div>
          <div class="dialog-field">
            <label>{{ t('expenses.form.notes') }}</label>
            <q-input
              v-model="notes"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              autogrow
              type="textarea"
              :placeholder="t('expenses.form.notesPlaceholder')"
            />
          </div>
        </div>

        <div v-if="members.length > 1" class="financial-form-ownership">
          <h3 class="app-row-title">{{ t('expenses.ownership.label') }}</h3>
          <OwnershipEditor
            v-model="ownership"
            :members="members"
            hide-label
            @validity="ownershipValid = $event"
          />
        </div>

        <p v-if="showsLifecycleActions" class="app-caption financial-form-lifecycle">
          {{
            t(expense.archived ? 'expenses.planning.restoreCopy' : 'expenses.planning.archiveCopy')
          }}
          {{ t('expenses.planning.deleteHint') }}
        </p>
      </section>
    </fieldset>
    <template #actions>
      <FinancialFormFooter
        :menu-name="formTitle"
        :submit-label="submitLabel"
        :saving="saving"
        :submit-disabled="!formValid"
        :show-submit="!readOnly && !expense?.archived"
        @cancel="requestCancel"
      >
        <template v-if="showsLifecycleActions" #menu>
          <q-item
            clickable
            v-close-popup
            :disable="Boolean(expense.liabilityId)"
            @click="$emit(expense.archived ? 'restore' : 'archive')"
          >
            <q-item-section avatar
              ><q-icon :name="expense.archived ? 'unarchive' : 'archive'"
            /></q-item-section>
            <q-item-section>{{
              t(expense.archived ? 'expenses.planning.restore' : 'expenses.planning.archive')
            }}</q-item-section>
          </q-item>
          <q-item clickable v-close-popup class="text-negative" @click="$emit('delete')">
            <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
            <q-item-section>{{ t('common.delete') }}</q-item-section>
          </q-item>
        </template>
      </FinancialFormFooter>
    </template>
    <DiscardChangesDialog v-model="discardDialog" @confirm="confirmDiscard" />
  </AppFormDialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import OwnershipEditor from '@/components/financial/OwnershipEditor.vue'
import DiscardChangesDialog from '@/components/financial/DiscardChangesDialog.vue'
import FinancialFormFooter from '@/components/financial/FinancialFormFooter.vue'
import FinancialLinkedItems from '@/components/financial/FinancialLinkedItems.vue'
import FinancialLinkIndicator from '@/components/financial/FinancialLinkIndicator.vue'
import { useFinancialLinkDraft } from '@/composables/useFinancialLinkDraft'
import { linkedItemLocation } from '@/utils/financial-link-routes'
import { useRoute, useRouter } from 'vue-router'
import {
  FINANCIAL_LINK_TYPES,
  mortgageAutomationEffective,
} from '../../../functions/shared/financial-links/index.js'
import MonthlyAmountsTable from '@/components/financial/MonthlyAmountsTable.vue'
import { useDiscardGuard } from '@/composables/useDiscardGuard'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { defaultExpenseNecessity } from '@/config/expense-categories'
import {
  EXPENSE_NECESSITIES,
  EXPENSE_RECURRENCES,
  EXPENSE_VARIABILITIES,
  buildAnnualExpenseSchedule,
  buildMonthlyExpenseSchedule,
  calculateAnnualExpenseScheduleAmount,
  normalizeExpenseClassification,
  normalizeExpenseEstimateModel,
  normalizeMonthlyExpenseSchedule,
  EXPENSE_FREQUENCIES,
  EXPENSE_START_MONTH_FREQUENCIES,
  updateMonthlyExpenseSchedule,
} from '../../../functions/shared/expenses/calculations.js'
import { summarizeAllocation } from '../../../functions/shared/core/payment-schedule.js'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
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
import { expensePlanningAnnualAmount } from '../../../functions/shared/expenses/planning.js'

const props = defineProps({
  category: { type: Object, required: true },
  expense: { type: Object, default: null },
  defaults: { type: Object, default: null },
  members: { type: Array, required: true },
  saving: Boolean,
  readOnly: Boolean,
  warning: { type: String, default: '' },
  siblingExpenses: { type: Array, default: () => [] },
  fixedSubcategory: Boolean,
  hideSubcategory: Boolean,
  fixedItemName: Boolean,
  hideIdentity: Boolean,
  draftMode: Boolean,
  workspaceEntitlement: { type: Object, default: null },
  // Draft item not yet accepted into the configurator: titled as a new expense.
  creating: Boolean,
})
const emit = defineEmits(['save', 'cancel', 'delete', 'archive', 'restore'])
const { t } = useI18n()
const tab = ref('overview')
// Generic, residual and simple estimates keep their stored name and ID but never show them.
const estimateIdentity = computed(
  () =>
    props.hideIdentity ||
    props.expense?.entryMode === 'simple' ||
    props.expense?.isUnclassified === true ||
    props.expense?.itemName?.toLowerCase() === 'general',
)
// The subcategory is only chosen when nothing in the context determines it.
const showsSubcategorySelect = computed(
  () => !props.expense && !props.fixedSubcategory && !props.hideSubcategory,
)
const formTitle = computed(() => {
  if (props.expense && estimateIdentity.value) return t('expenses.categoryDetail.editEstimate')
  if (props.expense && !props.creating) return t('expenses.form.editTitle')
  return t('expenses.form.addTitle')
})
const contextSubtitle = computed(() => {
  const categoryName = t(props.category.nameKey)
  if (props.expense?.entryMode === 'simple') return categoryName
  const subcategory = subcategoryOptions.value.find(({ value }) => value === subcategoryId.value)
  const parts = [categoryName, subcategory?.label]
  if (props.expense?.isUnclassified) parts.push(t('expenses.planning.unclassified'))
  return parts.filter(Boolean).join(' · ')
})
// Archive/Restore and Delete live at the footer start, as Delete does in IncomeForm; grouped in
// the shared row menu because both labels do not fit next to Cancel and Save (560 px dialog).
const showsLifecycleActions = computed(
  () => Boolean(props.expense) && !props.readOnly && !props.draftMode,
)
const formLocked = computed(
  () => props.readOnly || props.saving || props.expense?.archived === true,
)
const subcategoryId = ref(null)
const itemName = ref('')
const notes = ref('')
const amount = ref(0)
const frequency = ref('monthly')
const startMonth = ref('january')
const variability = ref('fixed')
const recurrence = ref('recurring')
const necessity = ref(null)
const ownership = ref(createEqualMemberOwnership(props.members.map((member) => member.id)))
const ownershipValid = ref(true)
const monthlyAmounts = ref(null)
let seeding = false
let necessityChosen = false
// UI-only payment distribution of a yearly amount; monthlyAmounts stays authoritative. A yearly
// amount paid irregularly persists as the existing `irregular` frequency, so stored data is unchanged.
const SPREAD = 'spread'
const IRREGULAR = 'irregular'
const route = useRoute()
const router = useRouter()
// The mortgage link of this payment, edited as a draft and saved with the expense.
const links = useFinancialLinkDraft({
  section: 'expenses',
  getItem: () => props.expense,
  getDraftItem: () => ({
    id: props.expense?.id,
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
  }),
  getEntitlement: () => props.workspaceEntitlement,
  // The sync of the mortgage payment is edited here only; the mortgage shows its state.
  sync: {
    types: [FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT],
    preview: (type, row) => ({
      from: annualExpectedCost.value,
      to: roundMoneyOrZero(mortgageMonthlyPayment(row.item) * 12),
    }),
    onChange: (type, row, enabled) => {
      if (enabled) applyMortgagePayment(row.item)
    },
  },
})
const { discardDialog, snapshot, requestCancel, requestLeave, confirmDiscard } = useDiscardGuard({
  getState: formState,
  isLocked: () => props.saving || props.readOnly,
  onCancel: () => emit('cancel'),
})

const option = (namespace) => (value) => ({ value, label: t(`expenses.${namespace}.${value}`) })
const frequencyOptions = computed(() =>
  EXPENSE_FREQUENCIES.filter((value) => value !== 'irregular').map((value) => ({
    value,
    label: t(`expenses.form.frequencyOptions.${value}`),
  })),
)
const monthOptions = computed(() => [
  ...(frequency.value === 'yearly'
    ? [
        { value: SPREAD, label: t('financialForm.spread') },
        { value: IRREGULAR, label: t('financialForm.irregular') },
      ]
    : []),
  ...CALENDAR_MONTH_IDS.map((value) => ({ value, label: t(`income.months.${value}`) })),
])
const variabilityOptions = computed(() => EXPENSE_VARIABILITIES.map(option('variabilities')))
const recurrenceOptions = computed(() => EXPENSE_RECURRENCES.map(option('recurrences')))
const necessityOptions = computed(() => EXPENSE_NECESSITIES.map(option('necessities')))
const subcategoryOptions = computed(() =>
  props.category.suggestions.map((item) => ({ value: item.id, label: t(item.nameKey) })),
)
const linkedMortgage = computed(
  () => links.rows(FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT)[0]?.item || null,
)
// The mortgage model controls the amount only while the draft keeps the sync on and it can act
// (model active, Pro in force). A paused automation leaves every field editable.
const managedByMortgage = computed(
  () =>
    links.syncEnabled(FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT) &&
    mortgageAutomationEffective(
      { liabilityId: linkedMortgage.value?.id, mortgagePaymentSync: true },
      linkedMortgage.value,
      props.workspaceEntitlement,
    ),
)
const suggestionIcon = computed(
  () =>
    expenseTrackingCategories.find(({ id }) => id === subcategoryId.value)?.icon ||
    props.category.icon ||
    'category',
)
const isIrregular = computed(() => frequency.value === 'yearly' && startMonth.value === IRREGULAR)
const showsMonthSelector = computed(() => EXPENSE_START_MONTH_FREQUENCIES.includes(frequency.value))
const monthSelectorLabel = computed(() =>
  frequency.value === 'yearly'
    ? t('financialForm.paymentDistribution')
    : t('expenses.form.startingMonth'),
)
const normalizedEstimate = computed(() =>
  normalizeExpenseEstimateModel(persistedEstimate(amount.value, frequency.value, startMonth.value)),
)
const submitLabel = computed(() => {
  if (props.draftMode) return t('common.done')
  return props.expense ? t('expenses.form.saveChanges') : t('expenses.form.addExpenseAction')
})
const monthlyEditable = computed(
  () =>
    isIrregular.value && !props.readOnly && !props.expense?.archived && !managedByMortgage.value,
)
const allocation = computed(() =>
  summarizeAllocation(monthlyAmounts.value, normalizedEstimate.value?.amount ?? 0),
)
const allocationIncomplete = computed(
  () => isIrregular.value && allocation.value?.status !== 'complete',
)
const normalizedAttributes = computed(() =>
  normalizeExpenseClassification({
    variability: variability.value,
    recurrence: recurrence.value,
    necessity: necessity.value,
  }),
)
const scheduleTotal = computed(
  () => calculateAnnualExpenseScheduleAmount(monthlyAmounts.value) || 0,
)
const annualExpectedCost = computed(() =>
  isIrregular.value ? normalizedEstimate.value?.amount || 0 : scheduleTotal.value,
)
const projectedGroupTotal = computed(() =>
  expensePlanningAnnualAmount([
    ...props.siblingExpenses,
    { monthlyAmounts: monthlyAmounts.value, ownership: ownership.value },
  ]),
)
const baselineSchedule = computed(
  () =>
    normalizedEstimate.value &&
    baselineFor(persistedEstimate(amount.value, frequency.value, startMonth.value)),
)
const hasCustomMonthlySchedule = computed(() => {
  const schedule = normalizeMonthlyExpenseSchedule(monthlyAmounts.value)
  if (!schedule || !baselineSchedule.value) return false
  return CALENDAR_MONTH_IDS.some((month) => schedule[month] !== baselineSchedule.value[month])
})
const monthlyScheduleSummary = computed(() => {
  if (isIrregular.value) {
    return allocationIncomplete.value
      ? t('expenses.form.scheduleSummaries.irregular')
      : t('expenses.form.scheduleSummaries.irregularComplete')
  }
  if (hasCustomMonthlySchedule.value) return t('expenses.form.scheduleSummaries.custom')
  if (frequency.value === 'yearly' && startMonth.value === SPREAD) {
    return t('expenses.quickEstimate.spread')
  }
  return t(`expenses.form.scheduleSummaries.${frequency.value}`)
})
const formValid = computed(
  () =>
    EXPENSE_NECESSITIES.includes(necessity.value) &&
    Boolean(subcategoryId.value) &&
    Boolean(itemName.value.trim()) &&
    Boolean(normalizedEstimate.value) &&
    Boolean(normalizedAttributes.value) &&
    !allocationIncomplete.value &&
    ownershipValid.value,
)

watch(
  [amount, frequency, startMonth],
  (
    [nextAmount, nextFrequency, nextStartMonth],
    [previousAmount, previousFrequency, previousStartMonth],
  ) => {
    if (seeding) return
    monthlyAmounts.value = updateMonthlyExpenseSchedule(
      monthlyAmounts.value,
      persistedEstimate(previousAmount, previousFrequency, previousStartMonth),
      persistedEstimate(nextAmount, nextFrequency, nextStartMonth),
      baselineFor,
    )
    if (nextFrequency !== 'yearly' && [SPREAD, IRREGULAR].includes(nextStartMonth)) {
      seeding = true
      startMonth.value = 'january'
      seeding = false
    }
  },
  { flush: 'sync' },
)
watch(() => [props.expense, props.defaults], seed, { immediate: true, deep: true })

function seed() {
  seeding = true
  tab.value = 'overview'
  const initial = props.expense || props.defaults || {}
  subcategoryId.value = initial.subcategoryId || subcategoryOptions.value[0]?.value || null
  const suggestion = props.category.suggestions.find(({ id }) => id === subcategoryId.value)
  itemName.value = initial.itemName || ''
  notes.value = initial.notes || ''
  amount.value = initial.estimate?.amount ?? 0
  const storedFrequency = initial.estimate?.frequency || suggestion?.defaults.frequency || 'monthly'
  // `irregular` is persisted as a frequency but presented as an irregular yearly distribution.
  frequency.value = storedFrequency === 'irregular' ? 'yearly' : storedFrequency
  startMonth.value =
    storedFrequency === 'irregular' ? IRREGULAR : initial.estimate?.startMonth || 'january'
  monthlyAmounts.value =
    normalizeMonthlyExpenseSchedule(initial.monthlyAmounts) ||
    buildMonthlyExpenseSchedule(initial.estimate || { amount: 0, frequency: frequency.value })
  if (
    frequency.value === 'yearly' &&
    storedFrequency !== 'irregular' &&
    !initial.estimate?.startMonth &&
    sameSchedule(monthlyAmounts.value, buildAnnualExpenseSchedule(amount.value, SPREAD))
  ) {
    startMonth.value = SPREAD
  }
  variability.value = initial.variability || suggestion?.defaults.variability || 'fixed'
  recurrence.value = initial.recurrence || suggestion?.defaults.recurrence || 'recurring'
  // A valid stored choice is kept; a new or unclassified expense starts from the taxonomy default.
  necessity.value = EXPENSE_NECESSITIES.includes(initial.necessity)
    ? initial.necessity
    : defaultExpenseNecessity(props.category.id, subcategoryId.value)
  necessityChosen = false
  ownership.value = initial.ownership
    ? cloneOwnershipAllocation(initial.ownership)
    : createEqualMemberOwnership(props.members.map((member) => member.id))
  ownershipValid.value = isValidOwnershipAllocation(
    ownership.value,
    props.members.map((member) => member.id),
  )
  links.reset()
  seeding = false
  snapshot()
}

function formState() {
  return JSON.stringify([
    subcategoryId.value,
    itemName.value,
    notes.value,
    amount.value,
    frequency.value,
    startMonth.value,
    monthlyAmounts.value,
    variability.value,
    recurrence.value,
    necessity.value,
    ownership.value,
    links.state(),
  ])
}

function openLinked(row) {
  requestLeave(() =>
    router.push(linkedItemLocation(String(route.params.workspaceId), row.section, row.item)),
  )
}

// Maps the form's yearly distribution to the persisted estimate.
function persistedEstimate(value, unit, month) {
  if (unit === 'yearly' && month === IRREGULAR) return { amount: value, frequency: 'irregular' }
  return { amount: value, frequency: unit, startMonth: month }
}

function baselineFor({ amount: value, frequency: unit, startMonth: month }) {
  if (month === SPREAD && unit === 'yearly') return buildAnnualExpenseSchedule(value, SPREAD)
  if ([SPREAD, IRREGULAR].includes(month)) month = 'january'
  return buildMonthlyExpenseSchedule({ amount: value, frequency: unit, startMonth: month })
}

function sameSchedule(left, right) {
  return Boolean(left && right) && CALENDAR_MONTH_IDS.every((month) => left[month] === right[month])
}

function setMonthAmount({ month, value }) {
  const normalized = normalizeNonNegativeMoneyOrNull(value)
  if (normalized === null) return
  monthlyAmounts.value = { ...monthlyAmounts.value, [month]: normalized }
}

function applySuggestion(value) {
  const suggestion = props.category.suggestions.find((item) => item.id === value)
  if (suggestion) {
    frequency.value = suggestion.defaults.frequency
    variability.value = suggestion.defaults.variability
    recurrence.value = suggestion.defaults.recurrence
    // A classification the user picked survives a change of subcategory.
    if (!necessityChosen) necessity.value = suggestion.defaults.necessity
  }
}

function mortgageMonthlyPayment(mortgage) {
  return normalizeNonNegativeMoneyOrNull(mortgage?.detail?.mortgage?.monthlyPayment) ?? 0
}

// Turning the sync on shows what the mortgage model imposes: a fixed, recurring monthly payment.
function applyMortgagePayment(mortgage) {
  const payment = mortgageMonthlyPayment(mortgage)
  seeding = true
  amount.value = payment
  frequency.value = 'monthly'
  startMonth.value = 'january'
  variability.value = 'fixed'
  recurrence.value = 'recurring'
  monthlyAmounts.value = Object.fromEntries(CALENDAR_MONTH_IDS.map((month) => [month, payment]))
  seeding = false
}

function submit() {
  if (props.readOnly || props.expense?.archived) return
  // Reveal the tab that holds the first invalid section, wherever the invalid field is.
  if (!subcategoryId.value || !itemName.value.trim() || !normalizedEstimate.value) {
    tab.value = 'overview'
  } else if (allocationIncomplete.value) tab.value = 'monthly'
  else if (!normalizedAttributes.value || !ownershipValid.value) tab.value = 'settings'
  if (!formValid.value) return
  emit('save', {
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
    itemName: itemName.value.trim(),
    notes: notes.value.trim(),
    estimate: normalizedEstimate.value,
    monthlyAmounts: normalizeMonthlyExpenseSchedule(monthlyAmounts.value),
    ...normalizedAttributes.value,
    ownership: cloneOwnershipAllocation(ownership.value),
    liabilityId: null,
    ...links.changes().fields,
  })
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.dialog-field {
  @include financial-dialog-field;
}

.form-section__title {
  margin: 0 0 var(--space-1);
}
</style>
