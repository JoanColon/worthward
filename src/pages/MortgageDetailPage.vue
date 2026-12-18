<template>
  <q-page class="mortgage-page">
    <main class="mortgage-shell">
      <div v-if="pageLoading" class="app-page-state app-page-state--packed">
        <q-spinner color="primary" size="2rem" />
        <span>{{ loanText('loading') }}</span>
      </div>

      <section
        v-else-if="
          pageError ||
          model.hasError.value ||
          liabilitiesStore.error ||
          expensesStore.error ||
          assetsStore.error
        "
        class="app-page-state app-page-state--packed error-state"
      >
        <q-icon name="cloud_off" />
        <h1 class="app-section-title">{{ t('liabilities.errors.loadTitle') }}</h1>
        <p class="app-body">{{ t('liabilities.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </section>

      <template v-else-if="mortgage">
        <AppPageHeader
          :title="mortgage.itemName"
          :back-label="t(category.nameKey)"
          :back-to="mortgagesRoute"
        />

        <section v-if="!configured" class="setup-card">
          <span class="setup-icon"><q-icon :name="category.icon" /></span>
          <div class="setup-copy">
            <h2 class="app-section-title">{{ loanText('setupTitle') }}</h2>
            <p class="app-body">{{ loanText('setupDescription') }}</p>
          </div>

          <q-form ref="modelForm" class="mortgage-form" @submit.prevent="saveModel">
            <div class="field-grid">
              <div class="form-field">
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
              <div class="form-field">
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
              <div class="form-field">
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
              <div class="form-field">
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
              <div class="form-field">
                <label>{{ t('liabilities.mortgage.startDate') }}</label>
                <q-input
                  v-model="form.startDate"
                  outlined
                  type="date"
                  lazy-rules
                  :rules="[
                    (value) => isCanonicalDate(value) || t('liabilities.mortgage.invalidDate'),
                  ]"
                />
              </div>
              <div class="term-fields">
                <div class="form-field">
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
                <div class="form-field">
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
                class="form-field--wide"
                :draft="links"
                :disabled="saving"
                :read-only="readOnly"
                @open="openLinked"
              />
            </div>

            <div class="form-actions">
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
        </section>

        <template v-else-if="projection">
          <section class="mortgage-overview">
            <div class="mortgage-summary">
              <span class="summary-icon"><q-icon :name="category.icon" /></span>
              <div>
                <span class="app-kpi-label">{{ loanText('remainingMortgageBalance') }}</span>
                <strong class="app-kpi-value">{{ formatCurrency(mortgage.balance) }}</strong>
                <p class="app-kpi-supporting">
                  {{ formatRate(mortgageModel.annualInterestRate) }}
                  {{ t('liabilities.mortgage.fixed') }} ·
                  {{ formatCurrency(mortgageModel.monthlyPayment)
                  }}{{ t('liabilities.mortgage.perMonth') }}
                </p>
                <small class="app-caption"
                  >{{ formatDuration(projection.remainingPayments, t) }}
                  {{ t('liabilities.mortgage.remaining') }}</small
                >
              </div>
            </div>

            <div class="next-payment">
              <div class="section-heading">
                <span class="section-icon"><q-icon name="calendar_month" /></span>
                <div>
                  <h2 class="app-card-title">{{ t('liabilities.mortgage.nextPayment') }}</h2>
                  <small v-if="projection.nextPayment" class="app-caption">{{
                    formatMonthYear(projection.nextPayment.date)
                  }}</small>
                </div>
              </div>
              <div v-if="projection.nextPayment" class="payment-values">
                <div>
                  <span>{{ t('liabilities.mortgage.payment') }}</span>
                  <strong>{{ formatCurrency(projection.nextPayment.payment) }}</strong>
                </div>
                <div>
                  <span>{{ t('liabilities.mortgage.interest') }}</span>
                  <strong>{{ formatCurrency(projection.nextPayment.interest) }}</strong>
                </div>
                <div>
                  <span>{{ t('liabilities.mortgage.principal') }}</span>
                  <strong>{{ formatCurrency(projection.nextPayment.principal) }}</strong>
                </div>
              </div>
              <p v-else class="paid-off">{{ loanText('paidOff') }}</p>
            </div>
          </section>

          <section class="chart-card">
            <div class="chart-heading">
              <div class="section-heading">
                <span class="section-icon"><q-icon name="show_chart" /></span>
                <div>
                  <h2 class="app-card-title">{{ t('liabilities.mortgage.balanceOverTime') }}</h2>
                  <small class="app-card-subtitle">{{
                    t('liabilities.mortgage.balanceChartDescription')
                  }}</small>
                </div>
              </div>
              <q-btn
                outline
                no-caps
                color="primary"
                icon="table_view"
                :label="t('liabilities.mortgage.viewAmortizationTable')"
                @click="amortizationDialog = true"
              />
            </div>
            <MortgageBalanceChart
              :schedule="originalSchedule"
              :starting-balance="mortgageModel.originalPrincipal"
              :start-date="mortgageModel.startDate"
              :current-date="financialAsOfDate(workspaceId.value)"
              :current-balance="mortgage.balance"
              :current-label="t('liabilities.mortgage.currentMonth')"
              :aria-label="loanText('balanceChartAria')"
            />
          </section>

          <section v-if="!readOnly" class="model-parameters">
            <q-expansion-item
              v-model="editing"
              expand-icon="chevron_right"
              expanded-icon="expand_more"
              @before-show="resetForm"
            >
              <template #header>
                <q-item-section avatar>
                  <div class="parameters-icon"><q-icon name="trending_up" /></div>
                </q-item-section>
                <q-item-section>
                  <q-item-label>{{ t('liabilities.mortgage.modelParameters') }}</q-item-label>
                  <q-item-label caption>{{ modelParametersSummary }}</q-item-label>
                </q-item-section>
              </template>

              <q-form
                ref="modelForm"
                class="mortgage-form parameters-form"
                @submit.prevent="saveModel"
              >
                <div class="field-grid">
                  <div class="form-field">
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
                  <div class="form-field">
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
                  <div class="form-field">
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
                  <div class="form-field">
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
                  <div class="form-field">
                    <label>{{ t('liabilities.mortgage.startDate') }}</label>
                    <q-input
                      v-model="form.startDate"
                      outlined
                      type="date"
                      lazy-rules
                      :rules="[
                        (value) => isCanonicalDate(value) || t('liabilities.mortgage.invalidDate'),
                      ]"
                    />
                  </div>
                  <div class="term-fields">
                    <div class="form-field">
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
                    <div class="form-field">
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
                    class="form-field--wide"
                    :draft="links"
                    :disabled="saving"
                    :read-only="readOnly"
                    @open="openLinked"
                  />
                </div>

                <div class="form-actions">
                  <q-btn flat no-caps :label="t('common.cancel')" @click="cancelEditing" />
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
            </q-expansion-item>
          </section>
        </template>
      </template>
    </main>

    <q-dialog v-model="amortizationDialog" :maximized="$q.screen.lt.sm">
      <q-card class="amortization-dialog">
        <q-card-section class="amortization-dialog-header">
          <div>
            <h2 class="app-card-title">{{ t('liabilities.mortgage.amortizationTable') }}</h2>
            <p class="app-card-subtitle">
              {{ t('liabilities.mortgage.amortizationTableDescription') }}
            </p>
          </div>
          <q-btn flat round dense icon="close" :aria-label="t('common.close')" v-close-popup />
        </q-card-section>

        <q-card-section class="amortization-summary">
          <div>
            <span>{{ t('liabilities.mortgage.originalPrincipal') }}</span>
            <strong>{{ formatCurrency(mortgageModel?.originalPrincipal || 0) }}</strong>
          </div>
          <div>
            <span>{{ t('liabilities.mortgage.totalInterest') }}</span>
            <strong>{{ formatCurrency(originalScheduleInterest) }}</strong>
          </div>
          <div>
            <span>{{ t('liabilities.mortgage.totalPayments') }}</span>
            <strong>{{ originalSchedule.length }}</strong>
          </div>
        </q-card-section>

        <q-card-section class="amortization-table-section">
          <q-table
            v-model:pagination="amortizationPagination"
            flat
            dense
            row-key="paymentNumber"
            class="amortization-table"
            :rows="amortizationRows"
            :columns="amortizationColumns"
            :rows-per-page-options="[12]"
          />
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import MortgageBalanceChart from '@/components/liabilities/MortgageBalanceChart.vue'
import { amortizationPageForDate } from '@/domain/financial/amortization-pagination'
import { mortgageDetailFromLiability } from '@/domain/financial/mortgage-liability-adapter'
import {
  buildFrenchMortgageScheduleFromBalance,
  calculateFrenchMortgageMonthlyPayment,
  compareFrenchMortgagePayoffScenarios,
} from '../../functions/shared/liabilities/mortgage.js'
import {
  normalizeNonNegativeMoneyOrNull,
  roundMoneyOrZero,
} from '../../functions/shared/core/money.js'
import { isCanonicalDate } from '../../functions/shared/core/dates.js'
import {
  getLiabilityCategory,
  supportsLoanModel,
} from '../../functions/shared/liabilities/categories.js'
import FinancialLinkedItems from '@/components/financial/FinancialLinkedItems.vue'
import { useFinancialLinkDraft } from '@/composables/useFinancialLinkDraft'
import { linkedItemLocation } from '@/utils/financial-link-routes'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useExpensesStore } from '@/stores/expenses-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import {
  effectivePositionContext,
  withEffectiveLiability,
} from '@/domain/financial/effective-positions'
import { currencySymbol, formatCurrency, formatMonthYear, formatDuration } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const liabilitiesStore = useLiabilitiesStore()
const expensesStore = useExpensesStore()
const assetsStore = useAssetsStore()
const model = useFinancialModel()
const workspaceStore = useWorkspaceStore()
const entitlementsStore = useEntitlementsStore()
const preparing = ref(false)
const pageError = ref(null)
const saving = ref(false)
const editing = ref(false)
const modelForm = ref(null)
const amortizationDialog = ref(false)
const amortizationPagination = ref({ page: 1, rowsPerPage: 12 })
const form = reactive(emptyForm())
let preparationId = 0

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const liabilityId = computed(() => String(route.params.liabilityId))
// Any loan: a mortgage, or a liability of another category that amortizes the same way. The store
// keeps the persisted balance; the page works with the effective one, the same value the rest of
// the app shows, so the form and the new `balanceAnchor` never start from a stale balance.
const mortgage = computed(() => {
  const persisted = liabilitiesStore.allItems.find(
    ({ id, categoryId }) => id === liabilityId.value && supportsLoanModel(categoryId),
  )
  return persisted
    ? withEffectiveLiability(
        persisted,
        effectivePositionContext({
          workspace: workspace.value,
          workspaceId: workspaceId.value,
          now: entitlementsStore.now,
        }),
      )
    : undefined
})
const category = computed(() => getLiabilityCategory(mortgage.value?.categoryId))
const mortgagesRoute = computed(() =>
  category.value
    ? {
        name: 'liability-category',
        params: { workspaceId: workspaceId.value, category: category.value.id },
      }
    : { name: 'liabilities', params: { workspaceId: workspaceId.value } },
)
function loanText(key) {
  return t(`liabilities.${category.value?.id === 'mortgage' ? 'mortgage' : 'loan'}.${key}`)
}
// Property and payment links are edited as a draft and saved with the model, as in Settings.
const links = useFinancialLinkDraft({
  section: 'liabilities',
  getItem: () => mortgage.value,
  getEntitlement: () => workspace.value?.entitlement,
})
const mortgageModel = computed(() => mortgageDetailFromLiability(mortgage.value))
const configured = computed(() => Boolean(mortgageModel.value))
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const memberIds = computed(() => getWorkspaceMembers(workspace.value).map(({ id }) => id))
const projection = computed(() => {
  if (!mortgageModel.value) return null
  try {
    return compareFrenchMortgagePayoffScenarios({
      ...mortgageModel.value,
      asOfDate: financialAsOfDate(workspaceId.value),
    })
  } catch {
    return null
  }
})
const originalSchedule = computed(() => {
  if (!mortgageModel.value) return []
  try {
    return buildFrenchMortgageScheduleFromBalance({
      currentBalance: mortgageModel.value.originalPrincipal,
      annualInterestRate: mortgageModel.value.annualInterestRate,
      monthlyPayment: mortgageModel.value.monthlyPayment,
      asOfDate: mortgageModel.value.startDate,
      termMonths: mortgageModel.value.termMonths,
    })
  } catch {
    return []
  }
})
const originalScheduleInterest = computed(() =>
  roundMoneyOrZero(originalSchedule.value.reduce((total, payment) => total + payment.interest, 0)),
)
const modelParametersSummary = computed(() =>
  [
    `${formatRate(mortgageModel.value?.annualInterestRate || 0)} ${t('liabilities.mortgage.fixed')}`,
    `${formatCurrency(mortgageModel.value?.monthlyPayment || 0)}${t('liabilities.mortgage.perMonth')}`,
    `${formatDuration(projection.value?.remainingPayments, t)} ${t('liabilities.mortgage.remaining')}`,
  ].join(' · '),
)
const amortizationRows = computed(() => [
  {
    paymentNumber: 0,
    date: mortgageModel.value?.startDate || '',
    payment: 0,
    interest: 0,
    principal: 0,
    remainingBalance: mortgageModel.value?.originalPrincipal || 0,
  },
  ...originalSchedule.value,
])
const amortizationColumns = computed(() => [
  {
    name: 'paymentNumber',
    label: t('liabilities.mortgage.table.month'),
    field: 'paymentNumber',
    align: 'right',
    sortable: true,
  },
  {
    name: 'date',
    label: t('liabilities.mortgage.table.date'),
    field: 'date',
    align: 'left',
    format: (value) => formatTableMonth(value),
    sortable: true,
  },
  moneyColumn('payment', 'liabilities.mortgage.table.payment'),
  moneyColumn('interest', 'liabilities.mortgage.table.interest'),
  moneyColumn('principal', 'liabilities.mortgage.table.principal'),
  moneyColumn('remainingBalance', 'liabilities.mortgage.table.remainingBalance'),
])
const pageLoading = computed(
  () => preparing.value || liabilitiesStore.loading || expensesStore.loading || assetsStore.loading,
)

watch([workspaceId, liabilityId], () => prepare(), { immediate: true })
watch(amortizationDialog, (open) => {
  if (!open) return
  amortizationPagination.value = {
    ...amortizationPagination.value,
    page: amortizationPageForDate(
      amortizationRows.value,
      financialAsOfDate(workspaceId.value),
      amortizationPagination.value.rowsPerPage,
    ),
  }
})

async function prepare(force = false) {
  const currentPreparation = ++preparationId
  preparing.value = true
  pageError.value = null
  try {
    await model.ensureLoaded(workspaceId.value, { force })
    if (currentPreparation !== preparationId) return
    if (
      !liabilitiesStore.setupCompleted ||
      (category.value && !liabilitiesStore.config?.categories?.[category.value.id]?.enabled)
    ) {
      await router.replace({ name: 'liabilities', params: { workspaceId: workspaceId.value } })
      return
    }
    if (currentPreparation !== preparationId) return
    if (!mortgage.value) await router.replace(mortgagesRoute.value)
    else resetForm()
  } catch (error) {
    pageError.value = error
  } finally {
    if (currentPreparation === preparationId) preparing.value = false
  }
}

function openLinked(row) {
  router.push(linkedItemLocation(workspaceId.value, row.section, row.item))
}

function cancelEditing() {
  resetForm()
  editing.value = false
}

function resetForm() {
  const detail = mortgage.value?.detail?.mortgage
  const termMonths = Number(detail?.termMonths) || 0
  Object.assign(form, {
    originalPrincipal: detail?.originalPrincipal ?? mortgage.value?.balance ?? '',
    currentBalance: mortgage.value?.balance ?? '',
    annualInterestRate: detail?.annualInterestRate ?? '',
    monthlyPayment: detail?.monthlyPayment ?? '',
    startDate: detail?.startDate ?? '',
    termYears: Math.floor(termMonths / 12) || '',
    termExtraMonths: termMonths % 12,
  })
  links.reset()
}

async function saveModel() {
  if (saving.value || !mortgage.value) return
  const valid = await modelForm.value?.validate()
  if (!valid) return

  const originalPrincipal = normalizeNonNegativeMoneyOrNull(form.originalPrincipal)
  const currentBalance = normalizeNonNegativeMoneyOrNull(form.currentBalance)
  const annualInterestRate = Number(form.annualInterestRate)
  const termMonths = Number(form.termYears) * 12 + Number(form.termExtraMonths)
  let monthlyPayment = normalizeNonNegativeMoneyOrNull(form.monthlyPayment)
  if (monthlyPayment === null) {
    monthlyPayment = calculateFrenchMortgageMonthlyPayment({
      principal: originalPrincipal,
      annualInterestRate,
      termMonths,
    })
  }

  try {
    compareFrenchMortgagePayoffScenarios({
      currentBalance,
      annualInterestRate,
      monthlyPayment,
      extraMonthlyPayment: 0,
      asOfDate: financialAsOfDate(workspaceId.value),
    })
  } catch {
    $q.notify({
      type: 'negative',
      message: t('liabilities.mortgage.errors.invalidPayment'),
      position: 'top',
    })
    return
  }

  saving.value = true
  try {
    await liabilitiesStore.editLiability(
      workspaceId.value,
      liabilityId.value,
      {
        categoryId: mortgage.value.categoryId,
        subcategoryId: mortgage.value.subcategoryId,
        itemName: mortgage.value.itemName,
        notes: mortgage.value.notes || '',
        balance: currentBalance,
        ownership: mortgage.value.ownership,
        detail: {
          mortgage: {
            schemaVersion: 2,
            originalPrincipal,
            annualInterestRate,
            monthlyPayment,
            startDate: form.startDate,
            termMonths,
            amortizationType: 'french',
            fixedRate: true,
            balanceAnchor: { amount: currentBalance, date: financialAsOfDate(workspaceId.value) },
          },
        },
      },
      memberIds.value,
      links.changes().relations,
    )
    // The listeners deliver the related asset and expense; the form already holds the saved values.
    editing.value = false
    $q.notify({ type: 'positive', message: loanText('saved'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('liabilities.errors.save'), position: 'top' })
  } finally {
    saving.value = false
  }
}

function emptyForm() {
  return {
    originalPrincipal: '',
    currentBalance: '',
    annualInterestRate: '',
    monthlyPayment: '',
    startDate: '',
    termYears: '',
    termExtraMonths: 0,
  }
}

function nonNegativeMoneyRule(value) {
  return normalizeNonNegativeMoneyOrNull(value) !== null || t('liabilities.mortgage.invalidAmount')
}

function currentBalanceRule(value) {
  const balance = normalizeNonNegativeMoneyOrNull(value)
  const principal = normalizeNonNegativeMoneyOrNull(form.originalPrincipal)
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
  const total = number * 12 + Number(form.termExtraMonths)
  return (
    (Number.isInteger(number) && number >= 0 && number <= 100 && total > 0) ||
    t('liabilities.mortgage.invalidTerm')
  )
}

function monthPartRule(value) {
  const number = Number(value)
  const total = Number(form.termYears) * 12 + number
  return (
    (Number.isInteger(number) && number >= 0 && number <= 11 && total > 0) ||
    t('liabilities.mortgage.invalidTerm')
  )
}

function formatRate(value) {
  return `${new Intl.NumberFormat('en-IE', { maximumFractionDigits: 2 }).format(value)}%`
}

function formatTableMonth(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IE', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`))
}

function moneyColumn(name, labelKey) {
  return {
    name,
    label: t(labelKey),
    field: name,
    align: 'right',
    format: (value) => formatCurrency(value),
    sortable: true,
  }
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.mortgage-page {
  @include financial-page;
}

.mortgage-shell {
  @include financial-shell(wide);
}

.error-state > .q-icon {
  font-size: 3rem;
}

.setup-card,
.mortgage-overview,
.chart-card {
  @include dashboard-card;
  margin-top: 1.25rem;
}

.setup-card,
.mortgage-overview {
  margin-top: 0.75rem;
}

.setup-card {
  max-width: 52rem;
  margin-right: auto;
  margin-left: auto;
  padding: clamp(1.25rem, 4vw, 2.25rem);
}

.setup-icon,
.summary-icon,
.section-icon {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--color-red-soft);
  color: var(--color-danger);
}

.setup-icon {
  width: 3.5rem;
  height: 3.5rem;
  font-size: 1.6rem;
}

.setup-copy h2 {
  margin: 1rem 0 0;
}

.setup-copy p {
  margin: 0.5rem 0 0;
}

.mortgage-form {
  margin-top: 1.5rem;
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

.form-field {
  display: grid;
  gap: 0.4rem;
}

.form-field label {
  color: var(--color-copy);
  font-size: 0.82rem;
  font-weight: 700;
}

.term-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.form-field--wide {
  grid-column: 1 / -1;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1.5rem;
}

.mortgage-overview {
  display: grid;
  grid-template-columns: minmax(18rem, 0.9fr) minmax(26rem, 1.1fr);
  align-items: stretch;
  padding: clamp(1.25rem, 4vw, 2rem);
}

.mortgage-summary {
  display: flex;
  align-items: center;
  gap: 1.1rem;
  padding-right: clamp(1.25rem, 3vw, 2rem);
}

.summary-icon {
  width: 4rem;
  height: 4rem;
  font-size: 1.75rem;
}

.mortgage-summary > div {
  display: grid;
  gap: 0.3rem;
}

.mortgage-summary p {
  margin: 0;
}

.chart-card {
  padding: clamp(1.1rem, 3vw, 1.75rem);
}

.next-payment {
  min-width: 0;
  padding-left: clamp(1.25rem, 3vw, 2rem);
  border-left: 1px solid var(--color-line);
}

.section-heading {
  display: flex;
  align-items: center;
  gap: 0.8rem;
}

.chart-heading {
  @include financial-chart-heading;
}

.section-icon {
  width: 2.75rem;
  height: 2.75rem;
  background: var(--color-blue-soft);
  color: var(--color-primary);
  font-size: 1.2rem;
}

.section-heading h2,
.section-heading small {
  margin: 0;
}

.payment-values {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 1.25rem;
}

.payment-values > div {
  display: grid;
  gap: 0.35rem;
  min-width: 0;
  padding: 0 1rem;
}

.payment-values > div:first-child {
  padding-left: 0;
}

.payment-values > div + div {
  border-left: 1px solid var(--color-line);
}

.payment-values span {
  color: var(--color-copy);
  font-size: 0.78rem;
  font-weight: 650;
}

.payment-values strong {
  color: var(--color-ink);
  font-size: clamp(1.15rem, 3vw, 1.55rem);
}

.paid-off {
  margin: 1.25rem 0 0;
  color: var(--color-success-dark);
  font-weight: 700;
}

.model-parameters {
  @include financial-model-parameters-card;
  margin-top: 1.25rem;
}

.parameters-form {
  margin: 0;
  padding: 0 1rem 1rem;
}

.chart-card :deep(.mortgage-balance-chart) {
  margin-top: 1.25rem;
}

.amortization-dialog {
  display: flex;
  width: min(76rem, calc(100vw - 2rem));
  max-width: 76rem;
  max-height: calc(var(--app-visual-viewport-height, 100dvh) - 2rem);
  flex-direction: column;
  border-radius: var(--radius-card);
  background: var(--color-surface);
}

.amortization-dialog-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding: 1.5rem 1.75rem 1rem;
  border-bottom: 1px solid var(--color-line);
}

.amortization-dialog-header h2,
.amortization-dialog-header p {
  margin: 0;
}

.amortization-dialog-header p {
  margin-top: 0.35rem;
}

.amortization-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
  padding: 1rem 1.75rem;
  border-bottom: 1px solid var(--color-line);
}

.amortization-summary > div {
  display: grid;
  gap: 0.2rem;
}

.amortization-summary span {
  color: var(--color-copy);
  font-size: 0.75rem;
  font-weight: 650;
}

.amortization-summary strong {
  color: var(--color-ink);
  font-size: 1.2rem;
}

.amortization-table-section {
  padding: 0;
}

.amortization-table {
  color: var(--color-ink);
}

.amortization-table :deep(th) {
  position: sticky;
  z-index: 1;
  top: 0;
  background: var(--color-surface-soft);
  color: var(--color-copy);
  font-size: 0.72rem;
  font-weight: 750;
}

.amortization-table :deep(td) {
  border-color: var(--color-line);
  font-variant-numeric: tabular-nums;
}

.amortization-table :deep(tbody tr:first-child td) {
  background: var(--color-surface-soft);
  font-weight: 700;
}

@media (max-width: bp.$md-max) {
  .mortgage-overview {
    grid-template-columns: 1fr;
  }

  .mortgage-summary {
    padding: 0 0 1.25rem;
  }

  .next-payment {
    padding: 1.25rem 0 0;
    border-top: 1px solid var(--color-line);
    border-left: 0;
  }
}

@media (max-width: bp.$xs-max) {
  .field-grid {
    grid-template-columns: 1fr;
  }

  .mortgage-summary {
    align-items: flex-start;
  }

  .summary-icon {
    width: 3rem;
    height: 3rem;
    font-size: 1.35rem;
  }

  .payment-values {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .payment-values > div {
    padding: 0 0.5rem;
  }

  .payment-values span {
    font-size: 0.65rem;
  }

  .payment-values strong {
    font-size: 1.05rem;
  }

  .chart-heading {
    align-items: stretch;
    flex-direction: column;
  }

  .chart-heading > .q-btn {
    align-self: flex-start;
  }

  .amortization-dialog {
    width: 100%;
    max-width: none;
    max-height: 100%;
    border-radius: 0;
  }

  .amortization-dialog-header {
    padding: 1rem;
  }

  .amortization-summary {
    grid-template-columns: 1fr;
    gap: 0.65rem;
    padding: 0.85rem 1rem;
  }

  .amortization-summary > div {
    grid-template-columns: 1fr auto;
    align-items: baseline;
  }
}
</style>
