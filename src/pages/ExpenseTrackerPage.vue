<template>
  <q-page class="tracker-page">
    <main class="tracker-shell">
      <div v-if="pageLoading" class="state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('expenseTracker.loading') }}</span>
      </div>

      <section v-else-if="trackingStore.error || pageError" class="state">
        <q-icon name="cloud_off" size="2rem" />
        <h1>{{ t('expenseTracker.errors.loadTitle') }}</h1>
        <p>{{ t('expenseTracker.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="loadPage(true)"
        />
      </section>

      <section v-else-if="!expensesStore.setupCompleted" class="state">
        <p>{{ t('expenses.redesign.setupRequired') }}</p>
        <q-btn
          color="primary"
          no-caps
          :to="expensesRoute"
          :label="t('expenses.redesign.setupAction')"
        />
      </section>
      <template v-else>
        <ExpensesSectionNav :workspace-id="activeWorkspaceId" :active="tab">
          <template #header="{ openInfo }">
            <AppPageHeader
              :title="t('expenseTracker.title')"
              :back-label="t('expenseTracker.backToExpenses')"
              :back-to="expensesRoute"
            >
              <template #title-action>
                <q-btn
                  flat
                  round
                  dense
                  icon="info_outline"
                  color="primary"
                  class="expenses-title-info"
                  :aria-label="t('expenses.views.info.action')"
                  @click="openInfo"
                />
              </template>
            </AppPageHeader>
          </template>
        </ExpensesSectionNav>

        <div class="tracking-tools">
          <q-btn
            flat
            no-caps
            color="primary"
            icon="tune"
            :label="t('expenseTracker.manage.title')"
            @click="manageDialog = true"
          />
        </div>

        <section class="monthly-overview" :class="{ 'monthly-overview--review': tab === 'review' }">
          <ExpenseMonthMetric
            v-model="period"
            class="month-metric"
            :label="t('monthlyReview.month')"
          />
          <div v-if="tab === 'record'" class="monthly-metric">
            <span>{{ t('expenseTracker.summary.spent') }}</span>
            <strong>{{ formatCurrency(summary.recorded) }}</strong>
          </div>
          <div v-if="tab === 'record'" class="monthly-metric">
            <span>{{ t('expenseTracker.summary.planned') }}</span>
            <strong>{{ formatCurrency(summary.estimated) }}</strong>
          </div>
          <div
            v-if="tab === 'record'"
            class="monthly-metric"
            :class="{ over: summary.difference < 0 }"
          >
            <span>{{ t('expenseTracker.daily.difference') }}</span>
            <strong>{{ summary.incomplete ? '—' : formatCurrency(summary.difference) }}</strong>
          </div>
        </section>
        <p v-if="tab === 'record' && summary.incomplete" class="app-caption q-mt-sm">
          {{ t('expenseTracker.daily.incomplete') }}
        </p>
        <p v-if="futurePeriod" class="app-caption q-mt-sm">
          {{ t('expenseTracker.daily.futureMonth') }}
        </p>

        <ExpenseTrackingPanel
          v-if="tab === 'record'"
          :categories="enabledCategories"
          :read-only="readOnly"
          @add="openAdd"
          @manage="manageDialog = true"
        />

        <ExpenseRecentEntries
          v-if="tab === 'record'"
          :entries="recentEntries"
          :members="members"
          :read-only="readOnly"
          :saving="trackingStore.saving"
          @edit="openEdit"
          @delete="requestDelete"
        />

        <ExpenseReviewPanel
          v-else
          ref="reviewPanel"
          :key="activeWorkspaceId + ':' + period"
          :financial-month="financialYear?.months?.[period.slice(5, 7)]"
          :tracking-month="trackingStore.month"
          :model-items="allExpenseItems"
          :config="expensesStore.config"
          :enabled-subcategories="trackingStore.enabledSubcategories"
          :member-id="scopeStore.get(activeWorkspaceId, memberIds, authUser?.uid)"
          :members="members"
          :entries="recentEntries"
          :saving="trackingStore.saving"
          :read-only="readOnly"
          @save="saveReview"
          @refresh="loadPage(true)"
          @edit-entry="openEdit"
          @delete-entry="requestDelete"
        />
      </template>
    </main>

    <ExpenseTrackingManager
      v-if="manageDialog"
      v-model="manageDialog"
      :workspace-id="activeWorkspaceId"
      :members="members"
      @changed="loadPage(true)"
    />

    <ExpenseTrackingEntryDialog
      v-if="activeSubcategory"
      v-model="entryDialog"
      :subcategory="activeSubcategory"
      :item="editingItem"
      :expense-items="activeExpenseItems"
      :period="period"
      :members="members"
      :preferred-member-id="authUser?.uid"
      :saving="trackingStore.saving"
      :keeps-decision="Boolean(trackingStore.month?.reconciliation?.[editingItem?.itemId])"
      @save="saveEntry"
    />

    <AppConfirmDialog
      v-model="deleteDialog"
      :title="t('expenseTracker.delete.title')"
      :message="
        t('expenseTracker.delete.description') +
        (trackingStore.month?.reconciliation?.[deletingItem?.itemId]
          ? ` ${t('expenseTracker.daily.decisionKept')}`
          : '')
      "
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      :loading="trackingStore.saving"
      @confirm="deleteEntry"
    />
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import ExpenseMonthMetric from '@/components/expenses/ExpenseMonthMetric.vue'
import ExpenseRecentEntries from '@/components/expenses/ExpenseRecentEntries.vue'
import ExpenseTrackingManager from '@/components/expenses/ExpenseTrackingManager.vue'
import {
  expenseTrackerSummary,
  isExpenseTrackingEligible,
  isFutureTrackingPeriod,
} from '../../functions/shared/expenses/tracker-ux.js'
import { expenseReviewItems } from '../../functions/shared/expenses/review.js'
import ExpenseTrackingEntryDialog from '@/components/expenses/ExpenseTrackingEntryDialog.vue'
import ExpenseTrackingPanel from '@/components/expenses/ExpenseTrackingPanel.vue'
import ExpenseReviewPanel from '@/components/expenses/ExpenseReviewPanel.vue'
import ExpensesSectionNav from '@/components/expenses/ExpensesSectionNav.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import {
  financialMonthForWorkspace,
  financialYearForWorkspace,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'
import { FINANCIAL_YEAR_TIME_ZONE } from '../../functions/shared/positions/annual-projection.js'
import { authUser } from '@/services/auth'
import { useExpenseTrackingStore } from '@/stores/expense-tracking-store'
import { useExpensesStore } from '@/stores/expenses-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'

const $q = useQuasar()
const { t, locale } = useI18n()
const route = useRoute()
const trackingStore = useExpenseTrackingStore()
const expensesStore = useExpensesStore()
const financialYearsStore = useFinancialYearsStore()
const workspaceStore = useWorkspaceStore()
const scopeStore = useFinancialScopeStore()
const tab = computed(() =>
  route.query.view === 'review' || route.query.mode === 'reconcile' ? 'review' : 'record',
)
const period = ref(currentPeriod())
const pageError = ref(null)
const preparing = ref(false)
const entryDialog = ref(false)
const manageDialog = ref(false)
const reviewPanel = ref(null)
const deleteDialog = ref(false)
const activeSubcategory = ref(null)
const editingItem = ref(null)
const deletingItem = ref(null)
let loadRequestId = 0

const activeWorkspaceId = computed(() => String(route.params.workspaceId))
const futurePeriod = computed(() => isFutureTrackingPeriod(period.value))
// Demo workspaces and future months can be viewed but never mutated.
const readOnly = computed(() => isDemoWorkspaceId(activeWorkspaceId.value) || futurePeriod.value)
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === activeWorkspaceId.value) || null,
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map(({ id }) => id))
const allExpenseItems = computed(() =>
  Object.keys(expensesStore.config?.categories || {}).flatMap((categoryId) =>
    expensesStore.itemsForCategory(categoryId),
  ),
)
const enabledCategories = computed(() => {
  const enabled = new Set(trackingStore.enabledSubcategories)
  return availableTrackingCategories.value.filter(({ id }) => enabled.has(id))
})
const availableTrackingCategories = computed(() => {
  const usedSubcategories = new Set(
    allExpenseItems.value.filter(isEligibleForNewEntry).map(({ subcategoryId }) => subcategoryId),
  )
  return expenseTrackingCategories.filter(({ id }) => usedSubcategories.has(id))
})
const activeExpenseItems = computed(() =>
  editingItem.value
    ? [resolveItem(editingItem.value.itemId)].filter(
        (item) => item?.subcategoryId === activeSubcategory.value?.id,
      )
    : allExpenseItems.value.filter(
        (item) => item.subcategoryId === activeSubcategory.value?.id && isEligibleForNewEntry(item),
      ),
)
const summary = computed(() =>
  expenseTrackerSummary({
    financialMonth: financialYear.value?.months?.[period.value.slice(5, 7)],
    modelItems: allExpenseItems.value,
    enabledSubcategories: enabledCategories.value.map(({ id }) => id),
    entries: trackingStore.month?.entries || [],
    memberId: scopeStore.get(activeWorkspaceId.value, memberIds.value, authUser.value?.uid),
  }),
)
const recentEntries = computed(() =>
  (trackingStore.month?.entries || [])
    .map((entry) => {
      const model = allExpenseItems.value.find(({ id }) => id === entry.itemId)
      const item = resolveItem(entry.itemId)
      const subcategory = expenseTrackingCategories.find(({ id }) => id === item?.subcategoryId)
      return {
        ...entry,
        itemName: item?.itemName || entry.itemId,
        subcategory,
        inactive:
          !model ||
          !isEligibleForNewEntry(model) ||
          !trackingStore.enabledSubcategories.includes(model.subcategoryId),
        dateLabel: new Intl.DateTimeFormat(locale.value, {
          dateStyle: 'medium',
          timeZone: 'UTC',
        }).format(entry.date.toDate()),
      }
    })
    .sort((a, b) => b.date.toMillis() - a.date.toMillis() || a.id.localeCompare(b.id)),
)
const pageLoading = computed(() => preparing.value || trackingStore.loading)
const expensesRoute = computed(() => ({
  name: 'expenses',
  params: { workspaceId: activeWorkspaceId.value },
}))
const selectedYear = computed(() => Number(period.value.slice(0, 4)))
const financialYear = computed(() =>
  financialYearsStore.get(activeWorkspaceId.value, selectedYear.value),
)
// The selected month's FinancialYear snapshot identifies historical items no longer in Planning.
const snapshotItems = computed(() =>
  expenseReviewItems(financialYear.value?.months?.[period.value.slice(5, 7)]),
)
const snapshotItemIds = computed(() => new Set(snapshotItems.value.map(({ id }) => id)))

watch(
  [activeWorkspaceId, period],
  ([workspaceId, selectedPeriod]) => {
    entryDialog.value = false
    deleteDialog.value = false
    manageDialog.value = false
    if (workspaceId && /^\d{4}-(0[1-9]|1[0-2])$/.test(selectedPeriod)) loadPage()
  },
  { immediate: true },
)
watch(activeWorkspaceId, () => {
  period.value = currentPeriod()
})

async function loadPage(force = false) {
  const requestId = ++loadRequestId
  preparing.value = true
  pageError.value = null
  try {
    // A stale review may also come from another client's tracking configuration.
    if (force) trackingStore.invalidatePreferences(activeWorkspaceId.value)
    await Promise.all([
      // Always refresh the selected month so entries and decisions stay current.
      trackingStore.load(activeWorkspaceId.value, period.value, true),
      financialYearsStore.load(activeWorkspaceId.value, selectedYear.value, force),
      expensesStore.loadConfig(activeWorkspaceId.value, force),
    ])
    if (requestId !== loadRequestId) return
    if (expensesStore.error) throw expensesStore.error
    await Promise.all(
      Object.keys(expensesStore.config?.categories || {}).map((categoryId) =>
        expensesStore.loadCategory(activeWorkspaceId.value, categoryId),
      ),
    )
    if (expensesStore.error) throw expensesStore.error
  } catch (error) {
    if (requestId === loadRequestId) pageError.value = error
  } finally {
    if (requestId === loadRequestId) preparing.value = false
  }
}

function openAdd(subcategory) {
  if (readOnly.value || trackingStore.saving || !subcategory) return
  activeSubcategory.value = subcategory
  editingItem.value = null
  entryDialog.value = true
}

function isEligibleForNewEntry(item) {
  return isExpenseTrackingEligible(item, expensesStore.config) && snapshotItemIds.value.has(item.id)
}

function resolveItem(itemId) {
  return (
    allExpenseItems.value.find(({ id }) => id === itemId) ||
    snapshotItems.value.find(({ id }) => id === itemId) ||
    null
  )
}

function openEdit(item) {
  if (readOnly.value || trackingStore.saving) return
  const resolved = resolveItem(item.itemId)
  activeSubcategory.value = expenseTrackingCategories.find(
    ({ id }) => id === resolved?.subcategoryId,
  )
  if (!activeSubcategory.value) return
  editingItem.value = item
  entryDialog.value = true
}

async function saveReview({ decisions, expected, confirmedZeroItemIds }) {
  if (readOnly.value || trackingStore.saving) return
  const workspaceId = activeWorkspaceId.value
  const selectedPeriod = period.value
  try {
    await trackingStore.saveReconciliations(
      workspaceId,
      selectedPeriod,
      decisions,
      expected,
      confirmedZeroItemIds,
    )
    if (workspaceId !== activeWorkspaceId.value || selectedPeriod !== period.value) return
    reviewPanel.value?.acceptSaved()
    $q.notify({ type: 'positive', message: t('monthlyReview.saved'), position: 'top' })
  } catch (error) {
    if (workspaceId !== activeWorkspaceId.value || selectedPeriod !== period.value) return
    if (error.message?.includes('stale-review-preview')) {
      $q.notify({ type: 'warning', message: t('monthlyReview.stale'), position: 'top' })
      await loadPage(true)
    } else
      $q.notify({
        type: 'negative',
        message: t('expenseTracker.errors.sourceSave'),
        position: 'top',
      })
  }
}

async function saveEntry(payload) {
  if (readOnly.value || trackingStore.saving || !activeSubcategory.value) return
  const itemId = editingItem.value?.id
  const saved = await persist(() =>
    itemId
      ? trackingStore.edit(
          activeWorkspaceId.value,
          period.value,
          activeSubcategory.value.id,
          itemId,
          payload,
          memberIds.value,
          activeExpenseItems.value,
        )
      : trackingStore.add(
          activeWorkspaceId.value,
          period.value,
          activeSubcategory.value.id,
          payload,
          memberIds.value,
          activeExpenseItems.value,
        ),
  )
  if (!saved) return
  entryDialog.value = false
  editingItem.value = null
}

function requestDelete(item) {
  if (readOnly.value || trackingStore.saving) return
  const resolved = resolveItem(item.itemId)
  activeSubcategory.value = expenseTrackingCategories.find(
    ({ id }) => id === resolved?.subcategoryId,
  )
  deletingItem.value = item
  deleteDialog.value = true
}

async function deleteEntry() {
  if (readOnly.value || trackingStore.saving || !deletingItem.value || !activeSubcategory.value)
    return
  const saved = await persist(() =>
    trackingStore.remove(
      activeWorkspaceId.value,
      period.value,
      activeSubcategory.value.id,
      deletingItem.value.id,
    ),
  )
  if (saved) {
    deleteDialog.value = false
    deletingItem.value = null
  }
}

async function persist(operation) {
  const context = `${activeWorkspaceId.value}:${period.value}`
  try {
    await operation()
    if (context !== `${activeWorkspaceId.value}:${period.value}`) return false
    $q.notify({
      type: 'positive',
      message: t('expenseTracker.saved'),
      position: 'top',
    })
    return true
  } catch {
    if (context !== `${activeWorkspaceId.value}:${period.value}`) return false
    $q.notify({ type: 'negative', message: t('expenseTracker.errors.save'), position: 'top' })
    return false
  }
}

function currentPeriod() {
  const workspaceId = String(route.params.workspaceId || '')
  if (isDemoWorkspaceId(workspaceId)) {
    return `${financialYearForWorkspace(workspaceId)}-${financialMonthForWorkspace(workspaceId)}`
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    timeZone: FINANCIAL_YEAR_TIME_ZONE,
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}`
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.tracker-page {
  @include financial-page;
}

.tracker-shell {
  @include financial-shell(wide);
}

.tracking-tools {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--space-3);
}

.state {
  display: grid;
  min-height: 18rem;
  place-content: center;
  justify-items: center;
  text-align: center;
}

.state p {
  color: var(--color-copy);
}

.monthly-overview {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  align-items: center;
  gap: 1.1rem 0;
  margin-top: 1.25rem;
  padding: 1.35rem 1.5rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}

.monthly-overview--review {
  display: block;
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}

.monthly-overview .month-metric {
  grid-column: 1 / 4;
  grid-row: 1;
  padding: 0;
  border-left: 0;
}

.monthly-overview .month-metric :deep(.metric-label) {
  display: none;
}

.monthly-overview .month-metric :deep(.metric-value) {
  justify-content: flex-start;
  gap: 0.7rem;
}

.monthly-overview .month-metric :deep(.metric-value strong) {
  font-size: 1.65rem;
  letter-spacing: -0.025em;
}

.monthly-overview .month-metric :deep(.metric-value .q-icon) {
  color: var(--color-primary);
  font-size: 1.25rem;
}

.monthly-metric {
  display: grid;
  grid-row: 2;
  min-width: 0;
  padding: 0.35rem 1.25rem;
  border-left: 1px solid var(--color-line);
}

.monthly-overview .monthly-metric:nth-of-type(1) {
  grid-column: 1 / 3;
  border-left: 0;
}

.monthly-overview .monthly-metric:nth-of-type(2) {
  grid-column: 3 / 5;
}

.monthly-overview .monthly-metric:nth-of-type(3) {
  grid-column: 5 / 7;
}

.monthly-metric span {
  color: var(--color-copy);
  font-size: 0.82rem;
}

.monthly-metric strong {
  margin-top: 0.2rem;
  color: var(--color-ink);
  font-size: 1.65rem;
  line-height: 1.1;
}

.monthly-metric.over strong {
  color: var(--color-danger);
}

@media (min-width: (bp.$md-max + 1px)) {
  .monthly-overview {
    grid-template-columns: minmax(15rem, 1.35fr) repeat(3, minmax(7rem, 0.65fr));
    gap: 0;
    padding: 0.85rem 1rem;
  }

  .monthly-overview .month-metric {
    grid-column: 1;
    grid-row: 1;
  }

  .monthly-overview .month-metric :deep(.metric-value) {
    gap: 0.75rem;
  }

  .monthly-overview .month-metric :deep(.metric-value strong) {
    font-size: 1.25rem;
  }

  .monthly-overview .month-metric :deep(.metric-value .q-icon) {
    order: -1;
    display: grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 50%;
    background: var(--color-blue-soft);
    font-size: 1.15rem;
  }

  .monthly-overview .monthly-metric {
    grid-row: 1;
    padding: 0.15rem 1.15rem;
  }

  .monthly-overview .monthly-metric:nth-of-type(1) {
    grid-column: 2;
    border-left: 1px solid var(--color-line);
  }

  .monthly-overview .monthly-metric:nth-of-type(2) {
    grid-column: 3;
  }

  .monthly-overview .monthly-metric:nth-of-type(3) {
    grid-column: 4;
  }

  .monthly-overview .monthly-metric strong {
    font-size: 1.25rem;
  }
}

@media (max-width: bp.$md-max) {
  .monthly-overview {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.75rem;
  }

  .monthly-metric {
    grid-column: auto;
    min-width: 0;
  }
}

@media (max-width: bp.$xs-max) {
  .tracker-page {
    padding-right: max(0.75rem, env(safe-area-inset-right));
    padding-bottom: calc(var(--mobile-nav-height) + 1.5rem);
    padding-left: max(0.75rem, env(safe-area-inset-left));
  }

  .monthly-overview {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 1rem 0;
    margin-top: 0.85rem;
    padding: 1rem 0.75rem 0.75rem;
  }

  .monthly-metric {
    grid-column: auto;
    min-width: 0;
    padding: 0.15rem 0.55rem;
    text-align: center;
  }

  .month-metric {
    padding-left: 0;
    border-left: 0;
  }

  .monthly-metric strong {
    overflow: hidden;
    font-size: 1.2rem;
    text-overflow: ellipsis;
  }

  .monthly-metric span {
    font-size: 0.7rem;
  }

  .monthly-overview .month-metric :deep(.metric-value strong) {
    font-size: 1.4rem;
    letter-spacing: -0.025em;
  }
}
</style>
