<template>
  <q-page class="mortgage-page">
    <main class="mortgage-shell">
      <div v-if="pageLoading" class="app-page-state">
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
        class="app-page-state"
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

        <AppCard
          v-if="!configured"
          class="setup-card"
          tone="negative"
          :icon="category.icon"
          :title="loanText('setupTitle')"
          :subtitle="loanText('setupDescription')"
        >
          <MortgageModelForm
            ref="modelForm"
            :model-value="form"
            :links="links"
            :read-only="readOnly"
            :saving="saving"
            @submit="saveModel"
            @open-linked="openLinked"
          />
        </AppCard>

        <template v-else-if="projection">
          <AppCard class="mortgage-overview" tone="negative">
            <div class="mortgage-summary">
              <span class="app-card__icon"><q-icon :name="category.icon" /></span>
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
                <span class="app-card__icon"><q-icon name="calendar_month" /></span>
                <div>
                  <h2 class="app-card-title">{{ t('liabilities.mortgage.nextPayment') }}</h2>
                  <small v-if="projection.nextPayment" class="app-caption">{{
                    formatMonthYear(projection.nextPayment.date)
                  }}</small>
                </div>
              </div>
              <div v-if="projection.nextPayment" class="payment-values">
                <div>
                  <span class="app-caption">{{ t('liabilities.mortgage.payment') }}</span>
                  <strong class="app-row-value">{{
                    formatCurrency(projection.nextPayment.payment)
                  }}</strong>
                </div>
                <div>
                  <span class="app-caption">{{ t('liabilities.mortgage.interest') }}</span>
                  <strong class="app-row-value">{{
                    formatCurrency(projection.nextPayment.interest)
                  }}</strong>
                </div>
                <div>
                  <span class="app-caption">{{ t('liabilities.mortgage.principal') }}</span>
                  <strong class="app-row-value">{{
                    formatCurrency(projection.nextPayment.principal)
                  }}</strong>
                </div>
              </div>
              <p v-else class="paid-off app-row-title app-tone-positive">
                {{ loanText('paidOff') }}
              </p>
            </div>
          </AppCard>

          <AppCard
            tone="primary"
            icon="show_chart"
            :title="t('liabilities.mortgage.balanceOverTime')"
            :subtitle="t('liabilities.mortgage.balanceChartDescription')"
          >
            <template #actions>
              <q-btn
                outline
                no-caps
                color="primary"
                icon="table_view"
                :label="t('liabilities.mortgage.viewAmortizationTable')"
                @click="amortizationDialog = true"
              />
            </template>
            <MortgageBalanceChart
              :schedule="originalSchedule"
              :starting-balance="mortgageModel.originalPrincipal"
              :start-date="mortgageModel.startDate"
              :current-date="financialAsOfDate(workspaceId)"
              :current-balance="mortgage.balance"
              :current-label="t('liabilities.mortgage.currentMonth')"
              :aria-label="loanText('balanceChartAria')"
            />
          </AppCard>

          <ModelParametersCard
            v-if="!readOnly"
            v-model="editing"
            :title="t('liabilities.mortgage.modelParameters')"
            :summary="modelParametersSummary"
            @before-show="resetForm"
          >
            <MortgageModelForm
              ref="modelForm"
              :model-value="form"
              :links="links"
              :read-only="readOnly"
              :saving="saving"
              cancellable
              @submit="saveModel"
              @cancel="cancelEditing"
              @open-linked="openLinked"
            />
          </ModelParametersCard>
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
            <span class="app-caption">{{ t('liabilities.mortgage.originalPrincipal') }}</span>
            <strong class="app-row-value">{{
              formatCurrency(mortgageModel?.originalPrincipal || 0)
            }}</strong>
          </div>
          <div>
            <span class="app-caption">{{ t('liabilities.mortgage.totalInterest') }}</span>
            <strong class="app-row-value">{{ formatCurrency(originalScheduleInterest) }}</strong>
          </div>
          <div>
            <span class="app-caption">{{ t('liabilities.mortgage.totalPayments') }}</span>
            <strong class="app-row-value">{{ originalSchedule.length }}</strong>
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
import {
  getLiabilityCategory,
  supportsLoanModel,
} from '../../functions/shared/liabilities/categories.js'
import ModelParametersCard from '@/components/financial/ModelParametersCard.vue'
import MortgageModelForm from '@/components/liabilities/MortgageModelForm.vue'
import AppCard from '@/components/ui/AppCard.vue'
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
import { formatCurrency, formatMonthYear, formatDuration } from '@/utils/formatters'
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
  @include financial-shell;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--page-section-gap);
}

.setup-card {
  width: 100%;
  max-width: 52rem;
  margin-inline: auto;
}

.mortgage-overview {
  display: grid;
  grid-template-columns: minmax(18rem, 0.9fr) minmax(26rem, 1.1fr);
}

.mortgage-summary {
  display: flex;
  align-items: center;
  gap: var(--card-header-gap);
  padding-right: var(--card-padding);

  > div {
    display: grid;
    gap: var(--space-1);
  }

  p {
    margin: 0;
  }
}

.next-payment {
  min-width: 0;
  padding-left: var(--card-padding);
  border-left: 1px solid var(--color-line);

  // The overview card is a debt; the payment calendar keeps the interaction color.
  .app-card__icon {
    background: var(--color-blue-soft);
    color: var(--color-primary);
  }
}

.section-heading {
  display: flex;
  align-items: center;
  gap: var(--card-header-gap);
}

.payment-values {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: var(--card-gap);

  > div {
    display: grid;
    align-content: space-between;
    gap: var(--space-1);
    min-width: 0;
    padding-inline: var(--space-4);
  }

  > div:first-child {
    padding-left: 0;
  }

  > div + div {
    border-left: 1px solid var(--color-line);
  }
}

.paid-off {
  margin: var(--card-gap) 0 0;
}

.amortization-dialog {
  @include financial-dialog-card(76rem);
  display: flex;
  flex-direction: column;
  max-width: none;
}

.amortization-dialog-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--card-padding);
  border-bottom: 1px solid var(--color-line);

  p {
    margin-top: var(--card-title-subtitle-gap);
  }
}

.amortization-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
  padding: var(--space-4) var(--card-padding);
  border-bottom: 1px solid var(--color-line);

  > div {
    display: grid;
    gap: var(--space-1);
  }
}

.amortization-table-section {
  min-height: 0;
  padding: 0;
  overflow-y: auto;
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
  font-size: var(--font-size-table-header);
  font-weight: var(--font-weight-semibold);
}

.amortization-table :deep(td) {
  border-color: var(--color-line);
  font-variant-numeric: tabular-nums;
}

.amortization-table :deep(tbody tr:first-child td) {
  background: var(--color-surface-soft);
  font-weight: var(--font-weight-bold);
}

@media (max-width: bp.$md-max) {
  .mortgage-overview {
    grid-template-columns: minmax(0, 1fr);
  }

  .mortgage-summary {
    padding: 0 0 var(--card-padding);
  }

  .next-payment {
    padding: var(--card-padding) 0 0;
    border-top: 1px solid var(--color-line);
    border-left: 0;
  }
}

@media (max-width: bp.$xs-max) {
  .payment-values > div {
    padding-inline: var(--space-2);
  }

  .amortization-dialog {
    width: 100%;
    max-height: 100%;
    border: 0;
    border-radius: 0;
  }

  .amortization-summary {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);

    > div {
      grid-template-columns: 1fr auto;
      align-items: baseline;
    }
  }
}
</style>
