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
            <AppPageHeader :title="t('expenseTracker.title')">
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

        <template v-if="tab === 'record'">
          <ExpenseTrackingOverview
            :recorded="summary.recorded"
            :planned="summary.estimated"
            :difference="summary.difference"
            :incomplete="summary.incomplete"
            :entries="recordedByCategory"
          >
            <template #period>
              <ExpenseMonthMetric
                :model-value="period"
                :max="maxPeriod"
                :label="t('monthlySummary.month')"
                @update:model-value="requestPeriod"
              />
            </template>
          </ExpenseTrackingOverview>

          <ExpenseTrackingPanel
            :cards="cards"
            :read-only="readOnly"
            @add="openAdd"
            @records="openRecords"
            @manage="manageDialog = true"
          />
        </template>

        <ExpenseSummaryPanel
          v-else
          :key="activeWorkspaceId + ':' + period"
          :config="expensesStore.config"
          :member-id="scopeStore.get(activeWorkspaceId, memberIds, authUser?.uid)"
          :members="members"
          :saving="trackingStore.saving"
          :read-only="readOnly"
          :draft="summaryDraft"
          :save-decisions="saveDecisions"
          :reload="() => loadPage(true, true)"
          @update:draft="summaryDraft = $event"
        >
          <template #period>
            <ExpenseMonthMetric
              :model-value="period"
              :max="maxPeriod"
              :label="t('monthlySummary.month')"
              @update:model-value="requestPeriod"
            />
          </template>
        </ExpenseSummaryPanel>
      </template>
    </main>

    <ExpenseTrackingManager
      v-if="manageDialog"
      v-model="manageDialog"
      :workspace-id="activeWorkspaceId"
      @changed="loadPage(false, true)"
    />

    <ExpenseTrackingRecordsDialog
      v-model="recordsDialog"
      :subcategory="recordsSubcategory"
      :period-label="periodLabel"
      :summary="recordsSummary"
      :entries="recordsEntries"
      :members="members"
      :can-add="Boolean(cardFor(recordsSubcategory?.id)?.canAdd)"
      :read-only="readOnly"
      :saving="trackingStore.saving"
      @add="openAddFromRecords"
      @edit="openEditFromRecords"
      @delete="requestDeleteFromRecords"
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
      v-model="discardDialog"
      :title="t('monthlySummary.discardTitle')"
      :message="t('monthlySummary.discardCopy')"
      :cancel-label="t('monthlySummary.keepEditing')"
      :confirm-label="t('monthlySummary.discardAction')"
      confirm-color="negative"
      @cancel="settleDiscard(false)"
      @confirm="settleDiscard(true)"
      @hide="settleDiscard(false)"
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
import { useFinancialModel } from '@/composables/useFinancialModel'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import ExpenseMonthMetric from '@/components/expenses/ExpenseMonthMetric.vue'
import ExpenseTrackingManager from '@/components/expenses/ExpenseTrackingManager.vue'
import {
  expenseTrackerSummary,
  isExpenseTrackingEligible,
} from '../../functions/shared/expenses/tracker-ux.js'
import {
  enabledTrackingSubcategoryIds,
  scopeTrackingEntries,
  trackingCardSummaries,
  trackingSubcategoryLabel,
} from '@/domain/financial/expense-tracker-cards'
import { expenseReviewItems } from '../../functions/shared/expenses/review.js'
import ExpenseTrackingEntryDialog from '@/components/expenses/ExpenseTrackingEntryDialog.vue'
import ExpenseTrackingPanel from '@/components/expenses/ExpenseTrackingPanel.vue'
import ExpenseTrackingOverview from '@/components/expenses/ExpenseTrackingOverview.vue'
import ExpenseTrackingRecordsDialog from '@/components/expenses/ExpenseTrackingRecordsDialog.vue'
import ExpenseSummaryPanel from '@/components/expenses/ExpenseSummaryPanel.vue'
import ExpensesSectionNav from '@/components/expenses/ExpensesSectionNav.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { expenseTrackingCategories as trackingSubcategories } from '@/config/expense-tracking-categories'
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
import { getWorkspaceMembers } from '@/utils/workspace-members'

const $q = useQuasar()
const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const trackingStore = useExpenseTrackingStore()
const expensesStore = useExpensesStore()
const financialYearsStore = useFinancialYearsStore()
const model = useFinancialModel()
const workspaceStore = useWorkspaceStore()
const scopeStore = useFinancialScopeStore()
const tab = computed(() =>
  route.query.view === 'review' || route.query.mode === 'reconcile' ? 'review' : 'record',
)
// A deep link from Progress opens the requested past month; anything invalid or future is ignored.
const requestedPeriod = String(route.query.period || '')
const period = ref(
  /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedPeriod) && requestedPeriod <= currentPeriod()
    ? requestedPeriod
    : currentPeriod(),
)
const pageError = ref(null)
const preparing = ref(false)
const entryDialog = ref(false)
const manageDialog = ref(false)
const deleteDialog = ref(false)
// Unsaved Monthly Summary selections: local and temporary, never persisted as a state.
const summaryDraft = ref({})
const discardDialog = ref(false)
let resolveDiscard = null
const recordsDialog = ref(false)
const recordsSubcategory = ref(null)
// The records dialog is hidden while an entry or delete dialog is open, then restored.
const returnToRecords = ref(false)
const activeSubcategory = ref(null)
const editingItem = ref(null)
const deletingItem = ref(null)
let loadRequestId = 0

const activeWorkspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(activeWorkspaceId.value))
// Future months are not offered: the Tracker only records the current and past months.
const maxPeriod = computed(() => currentPeriod(activeWorkspaceId.value))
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
// A simple total is a category's Unclassified, shown under the category name.
const expenseTrackingCategories = computed(() =>
  trackingSubcategories.map((subcategory) => {
    const { nameKey, captionKey } = trackingSubcategoryLabel(subcategory, allExpenseItems.value)
    return captionKey ? subcategory : { ...subcategory, nameKey, simpleTotal: true }
  }),
)
const enabledCategories = computed(() => {
  const enabled = new Set(
    enabledTrackingSubcategoryIds({
      enabledSubcategories: trackingStore.enabledSubcategories,
      modelItems: allExpenseItems.value,
      config: expensesStore.config,
      financialMonth: financialYear.value?.months?.[period.value.slice(5, 7)],
    }),
  )
  return expenseTrackingCategories.value.filter(({ id }) => enabled.has(id))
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
    config: expensesStore.config,
    enabledSubcategories: enabledCategories.value.map(({ id }) => id),
    entries: trackedEntries.value,
    memberId: entryMemberId.value,
  }),
)
const entryMemberId = computed(() =>
  scopeStore.get(activeWorkspaceId.value, memberIds.value, authUser.value?.uid),
)
const trackedEntries = computed(() => {
  const formatter = new Intl.DateTimeFormat(locale.value, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
  return scopeTrackingEntries(trackingStore.month?.entries, entryMemberId.value)
    .map((entry) => {
      const model = allExpenseItems.value.find(({ id }) => id === entry.itemId)
      const item = resolveItem(entry.itemId)
      return {
        ...entry,
        subcategoryId: item?.subcategoryId,
        itemName: item?.itemName || entry.itemId,
        inactive:
          !model ||
          !isEligibleForNewEntry(model) ||
          !trackingStore.enabledSubcategories.includes(model.subcategoryId),
        dateLabel: formatter.format(entry.date.toDate()),
      }
    })
    .sort((a, b) => b.date.toMillis() - a.date.toMillis() || a.id.localeCompare(b.id))
})
// Enabled subcategories plus those with records this month, so history stays reachable.
const trackedSubcategories = computed(() => {
  const withRecords = new Set(trackedEntries.value.map(({ subcategoryId }) => subcategoryId))
  const enabled = new Set(enabledCategories.value.map(({ id }) => id))
  return expenseTrackingCategories.value.filter(({ id }) => enabled.has(id) || withRecords.has(id))
})
const cardSummaries = computed(() =>
  trackingCardSummaries({
    subcategoryIds: trackedSubcategories.value.map(({ id }) => id),
    enabledSubcategories: enabledCategories.value.map(({ id }) => id),
    financialMonth: financialYear.value?.months?.[period.value.slice(5, 7)],
    modelItems: allExpenseItems.value,
    config: expensesStore.config,
    entries: trackedEntries.value,
    memberId: entryMemberId.value,
  }),
)
const cards = computed(() =>
  trackedSubcategories.value.map((subcategory) => ({
    subcategory,
    summary: cardSummaries.value[subcategory.id],
    progress: cardSummaries.value[subcategory.id].progress,
    canAdd: enabledCategories.value.some(({ id }) => id === subcategory.id),
  })),
)
// Recorded amount per category for the overview distribution (presentation only).
const recordedByCategory = computed(() => {
  const totals = new Map()
  for (const { subcategory, summary: cardSummary } of cards.value) {
    const current = totals.get(subcategory.categoryId) || {
      id: subcategory.categoryId,
      name: t(subcategory.categoryNameKey),
      value: 0,
    }
    current.value += cardSummary.recorded
    totals.set(subcategory.categoryId, current)
  }
  return [...totals.values()].filter(({ value }) => value > 0).sort((a, b) => b.value - a.value)
})
const recordsEntries = computed(() =>
  trackedEntries.value.filter(
    ({ subcategoryId }) => subcategoryId === recordsSubcategory.value?.id,
  ),
)
const recordsSummary = computed(
  () => cardSummaries.value[recordsSubcategory.value?.id] || { recorded: 0, planned: 0 },
)
const periodLabel = computed(() => {
  const [year, month] = period.value.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  )
})
const hasUnsavedSummary = computed(() => Object.keys(summaryDraft.value).length > 0)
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
    if (selectedPeriod > maxPeriod.value) {
      period.value = maxPeriod.value
      return
    }
    summaryDraft.value = {}
    returnToRecords.value = false
    recordsDialog.value = false
    entryDialog.value = false
    deleteDialog.value = false
    manageDialog.value = false
    if (workspaceId && /^\d{4}-(0[1-9]|1[0-2])$/.test(selectedPeriod)) loadPage()
  },
  { immediate: true },
)
watch([entryDialog, deleteDialog], ([entryOpen, deleteOpen]) => {
  if (entryOpen || deleteOpen || !returnToRecords.value) return
  returnToRecords.value = false
  recordsDialog.value = true
})
// Home's "Record expense" deep link: open the existing entry dialog once the month has loaded.
watch(
  [pageLoading, () => route.query.record],
  ([loading, subcategoryId]) => {
    if (loading || !subcategoryId || tab.value !== 'record') return
    const card = cardFor(String(subcategoryId))
    router.replace({ query: { ...route.query, record: undefined } })
    if (card?.canAdd) openAdd(card.subcategory)
  },
  { immediate: true },
)
watch(activeWorkspaceId, () => {
  period.value = currentPeriod()
})

// `silent` refreshes the data without replacing the page, so local selections stay on screen.
async function loadPage(force = false, silent = false) {
  const requestId = ++loadRequestId
  if (!silent) preparing.value = true
  pageError.value = null
  try {
    // A stale review may also come from another client's tracking configuration.
    if (force) trackingStore.invalidatePreferences(activeWorkspaceId.value)
    await Promise.all([
      // Always refresh the selected month so entries and decisions stay current.
      trackingStore.load(activeWorkspaceId.value, period.value, true),
      financialYearsStore.load(activeWorkspaceId.value, selectedYear.value, force),
      model.ensureLoaded(activeWorkspaceId.value, { force }),
    ])
    if (requestId !== loadRequestId) return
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

function openRecords(subcategory) {
  recordsSubcategory.value = subcategory
  recordsDialog.value = true
}

function cardFor(subcategoryId) {
  return cards.value.find(({ subcategory }) => subcategory.id === subcategoryId)
}

// Entry and delete dialogs replace the records dialog instead of stacking on it.
function fromRecords(open) {
  open()
  if (!entryDialog.value && !deleteDialog.value) return
  returnToRecords.value = true
  recordsDialog.value = false
}
const openAddFromRecords = (subcategory) => fromRecords(() => openAdd(subcategory))
const openEditFromRecords = (entry) => fromRecords(() => openEdit(entry))
const requestDeleteFromRecords = (entry) => fromRecords(() => requestDelete(entry))

function isEligibleForNewEntry(item) {
  return isExpenseTrackingEligible(item, expensesStore.config) && snapshotItemIds.value.has(item.id)
}

function resolveItem(itemId) {
  // The selected month's snapshot resolves history before the editable model does.
  return (
    snapshotItems.value.find(({ id }) => id === itemId) ||
    allExpenseItems.value.find(({ id }) => id === itemId) ||
    null
  )
}

function openEdit(item) {
  if (readOnly.value || trackingStore.saving) return
  const resolved = resolveItem(item.itemId)
  activeSubcategory.value = expenseTrackingCategories.value.find(
    ({ id }) => id === resolved?.subcategoryId,
  )
  if (!activeSubcategory.value) return
  editingItem.value = item
  entryDialog.value = true
}

// Persists every drafted decision in one operation; a failure keeps the draft so it can be retried.
async function saveDecisions({ decisions, expected, confirmedZeroItemIds }) {
  if (readOnly.value || trackingStore.saving) return 'error'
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
    $q.notify({ type: 'positive', message: t('monthlySummary.saved'), position: 'top' })
    return 'saved'
  } catch (error) {
    if (workspaceId !== activeWorkspaceId.value || selectedPeriod !== period.value) return 'error'
    // A real conflict: another client changed this month. Selections stay until the user reloads.
    if (error.message?.includes('stale-review-preview')) return 'stale'
    $q.notify({
      type: 'negative',
      message: t('monthlySummary.errors.save'),
      position: 'top',
    })
    return 'error'
  }
}

function confirmDiscard() {
  if (!hasUnsavedSummary.value) return Promise.resolve(true)
  return new Promise((resolve) => {
    resolveDiscard?.(false)
    resolveDiscard = resolve
    discardDialog.value = true
  })
}

function settleDiscard(discard) {
  discardDialog.value = false
  resolveDiscard?.(discard)
  resolveDiscard = null
}

async function requestPeriod(next) {
  if (next === period.value) return
  if (await confirmDiscard()) period.value = next
}

function warnBeforeUnload(event) {
  if (!hasUnsavedSummary.value) return
  event.preventDefault()
  event.returnValue = ''
}

onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))
onBeforeRouteLeave(() => confirmDiscard())
// Switching Record/Summary keeps the draft; changing workspace would discard it.
onBeforeRouteUpdate((to, from) =>
  to.params.workspaceId === from.params.workspaceId ? true : confirmDiscard(),
)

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
  activeSubcategory.value = expenseTrackingCategories.value.find(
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

function currentPeriod(workspaceId = String(route.params.workspaceId || '')) {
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

@media (max-width: bp.$xs-max) {
  .tracker-page {
    padding-right: max(0.75rem, env(safe-area-inset-right));
    padding-bottom: calc(var(--mobile-nav-height) + 1.5rem);
    padding-left: max(0.75rem, env(safe-area-inset-left));
  }
}
</style>
