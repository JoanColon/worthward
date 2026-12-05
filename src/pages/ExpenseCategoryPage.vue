<template>
  <q-page class="expense-category-page">
    <main class="category-shell">
      <div v-if="pageLoading" class="state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('expenses.loading') }}</span>
      </div>
      <section
        v-else-if="
          pageError || expensesStore.error || (categoryId === 'housing' && liabilitiesStore.error)
        "
        class="state"
      >
        <q-icon name="cloud_off" size="2rem" />
        <h1>{{ t('expenses.errors.loadTitle') }}</h1>
        <p>{{ t('expenses.errors.load') }}</p>
        <q-btn
          color="primary"
          unelevated
          no-caps
          icon="refresh"
          :label="t('common.retry')"
          @click="preparePage(true)"
        />
      </section>

      <template v-else-if="category && categoryConfig?.enabled">
        <AppPageHeader
          inline-actions
          :title="t(category.nameKey)"
          :back-label="t('expenses.backToExpenses')"
          :back-to="expensesRoute"
        >
          <template #actions>
            <nav class="context-actions header-actions" :aria-label="t('expenses.overview.tools')">
              <router-link :to="trackerRoute" class="tracker-chip">
                <q-icon name="receipt_long" />
                <strong>{{ t('expenses.overview.tracker') }}</strong>
              </router-link>
            </nav>
          </template>
        </AppPageHeader>

        <FinancialCategoryOverviewCard
          tone="expenses"
          :icon="category.icon"
          :label="t('expenses.planning.annualPlan')"
          :formatted-total="formatCurrency(categoryTotal)"
          :secondary-value="formatCurrency(categoryTotal / 12)"
          :secondary-label="t('expenses.overview.averagePerMonth')"
          :badge-label="categoryPercentage"
          :chart-title="t('expenses.planning.annualBySubcategory')"
          :empty-label="t('expenses.categoryDetail.breakdownEmpty')"
          :entries="breakdownEntries"
          :total="categoryTotal"
          :accent-color="categoryColor"
        />

        <section class="subcategory-section">
          <div v-if="categorySimple" class="q-py-md">
            <p class="app-body">{{ t('expenses.planning.simpleCopy') }}</p>
            <q-btn
              outline
              no-caps
              color="primary"
              :label="t('expenses.categoryDetail.editEstimate')"
              @click="edit(categorySimple)"
            />
            <q-btn
              v-if="!readOnly"
              flat
              no-caps
              color="primary"
              :label="t('expenses.planning.breakdown')"
              @click="startBreakdown(categorySimple)"
            />
          </div>
          <template v-else>
            <p v-if="remainingExpense" class="app-body">
              {{ t('expenses.planning.remainingCopy') }}
              <q-btn
                v-if="!readOnly"
                flat
                no-caps
                color="primary"
                :label="t('expenses.planning.continueBreakdown')"
                @click="startBreakdown(remainingExpense)"
              />
            </p>
            <q-list separator>
              <template v-for="subcategory in subcategoryRows" :key="subcategory.id">
                <q-item
                  v-if="subcategory.items.length === 1"
                  clickable
                  @click="edit(subcategory.items[0])"
                >
                  <q-item-section avatar><q-icon :name="subcategory.icon" /></q-item-section>
                  <q-item-section
                    ><q-item-label class="app-row-title">{{ subcategory.name }}</q-item-label>
                    <q-item-label caption>{{
                      subcategory.items[0].itemName
                    }}</q-item-label></q-item-section
                  >
                  <q-item-section side
                    ><span class="app-row-value">{{ formatCurrency(subcategory.annualValue) }}</span
                    ><span class="app-caption">/ {{ t('dashboard.year') }}</span></q-item-section
                  >
                  <q-item-section v-if="subcategory.trackingEligible" side @click.stop>
                    <q-toggle
                      :model-value="subcategory.tracked"
                      :disable="readOnly || Boolean(trackingSavingId)"
                      :aria-label="
                        t('expenses.categoryDetail.toggleTracking', {
                          subcategory: subcategory.name,
                        })
                      "
                      @update:model-value="toggleTracking(subcategory, $event)"
                    />
                  </q-item-section>
                </q-item>
                <q-expansion-item
                  v-else
                  :label="subcategory.name"
                  :caption="formatCurrency(subcategory.annualValue)"
                  :icon="subcategory.icon"
                >
                  <q-item
                    v-for="item in subcategory.items"
                    :key="item.id"
                    clickable
                    @click="edit(item)"
                  >
                    <q-item-section>{{ item.itemName }}</q-item-section
                    ><q-item-section side>{{
                      formatCurrency(itemAnnualValue(item))
                    }}</q-item-section>
                  </q-item>
                  <div class="row items-center q-px-md">
                    <q-btn
                      v-if="!readOnly"
                      flat
                      no-caps
                      icon="add"
                      color="primary"
                      :label="t('expenses.planning.addItem')"
                      @click="addExpense(subcategory.id)"
                    />
                    <q-toggle
                      v-if="subcategory.trackingEligible"
                      :model-value="subcategory.tracked"
                      :label="t('expenses.categoryDetail.tracking')"
                      :disable="readOnly || Boolean(trackingSavingId)"
                      @update:model-value="toggleTracking(subcategory, $event)"
                    />
                  </div>
                </q-expansion-item>
              </template>
            </q-list>
            <q-expansion-item
              v-if="!readOnly && !allExpenses.some((item) => item.entryMode === 'simple')"
              icon="add"
              :label="t('expenses.planning.addSubcategory')"
              class="q-mt-md"
            >
              <q-list>
                <q-item
                  v-for="subcategory in availableSubcategories"
                  :key="subcategory.id"
                  clickable
                  @click="addExpense(subcategory.id, true)"
                >
                  <q-item-section>{{ t(subcategory.nameKey) }}</q-item-section
                  ><q-item-section side><q-icon name="add" /></q-item-section>
                </q-item>
              </q-list>
            </q-expansion-item>
          </template>
          <q-expansion-item
            v-if="archivedExpenses.length"
            icon="archive"
            :label="t('expenses.planning.archivedItems', { count: archivedExpenses.length })"
            class="q-mt-md"
          >
            <q-item v-for="item in archivedExpenses" :key="item.id" clickable @click="edit(item)">
              <q-item-section>{{ item.itemName }}</q-item-section>
              <q-item-section side
                ><q-btn
                  v-if="!readOnly"
                  flat
                  no-caps
                  :label="t('expenses.planning.restore')"
                  @click.stop="requestLifecycle(item, 'restoreExpense')"
              /></q-item-section>
            </q-item>
          </q-expansion-item>
        </section>
      </template>
    </main>

    <q-dialog v-model="expenseDialog" persistent :maximized="$q.screen.lt.sm">
      <ExpenseForm
        v-if="category"
        :category="category"
        :expense="editingExpense"
        :defaults="expenseDefaults"
        :members="members"
        :financial-year="financialYear"
        :saving="formSaving"
        :mortgages="availableMortgages"
        :read-only="readOnly"
        :warning="itemWarning"
        :fixed-subcategory="Boolean(addingSubcategoryId)"
        :sibling-expenses="
          activeExpenses.filter((item) => item.subcategoryId === addingSubcategoryId)
        "
        @breakdown="startBreakdown(editingExpense)"
        @add-item="addExpense(editingExpense.subcategoryId)"
        @archive="requestLifecycle(editingExpense, 'archiveExpense')"
        @restore="requestLifecycle(editingExpense, 'restoreExpense')"
        @save="saveExpense"
        @cancel="closeExpenseDialog"
        @delete="requestDelete(editingExpense)"
      />
    </q-dialog>

    <q-dialog v-model="breakdownDialog" persistent :maximized="$q.screen.lt.sm">
      <ExpenseBreakdownDialog
        v-if="breakdownSource"
        :source="breakdownSource"
        :category="category"
        :members="members"
        :saving="formSaving"
        :stale="stalePreview"
        :existing-items="allExpenses"
        @save="saveBreakdown"
        @refresh="refreshBreakdown"
        @cancel="breakdownDialog = false"
      />
    </q-dialog>
    <AppConfirmDialog
      v-model="lifecycleDialog"
      :title="
        t(
          lifecycleOperation === 'archiveExpense'
            ? 'expenses.planning.archive'
            : 'expenses.planning.restore',
        )
      "
      :message="lifecycleMessage"
      :cancel-label="t('common.cancel')"
      :confirm-label="
        t(
          lifecycleOperation === 'archiveExpense'
            ? 'expenses.planning.archive'
            : 'expenses.planning.restore',
        )
      "
      :loading="formSaving"
      @confirm="saveLifecycle"
    />

    <AppConfirmDialog
      v-model="deleteDialog"
      :title="t('expenses.delete.title')"
      :message="
        t('expenses.delete.description', {
          name: deletingExpense?.itemName || '',
        })
      "
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      :loading="formSaving"
      @confirm="deleteExpense"
      @cancel="cancelDeleteExpense"
    />
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ExpenseBreakdownDialog from '@/components/expenses/ExpenseBreakdownDialog.vue'
import ExpenseForm from '@/components/expenses/ExpenseForm.vue'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { getExpenseCategory } from '@/config/expense-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { currentFinancialYear } from '../../functions/shared/positions/annual-projection.js'
import {
  createEqualMemberOwnership,
  createSingleMemberOwnership,
} from '../../functions/shared/core/ownership.js'
import { authUser } from '@/services/auth'
import { useExpensesStore } from '@/stores/expenses-store'
import { useExpenseTrackingStore } from '@/stores/expense-tracking-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { financialYearForWorkspace } from '@/domain/access/demo-workspace'
import {
  expensePlanningPreviewState,
  expensePlanningAnnualAmount,
  isExhaustedRemainingEstimate,
} from '../../functions/shared/expenses/planning.js'
import { CALENDAR_MONTH_IDS } from '../../functions/shared/core/calendar-months.js'
import { calculateAnnualExpenseScheduleAmount } from '../../functions/shared/expenses/calculations.js'
import { EXPENSE_CATEGORY_COLORS } from '@/config/chart-theme'

const $q = useQuasar()
const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const expensesStore = useExpensesStore()
const trackingStore = useExpenseTrackingStore()
const financialYearsStore = useFinancialYearsStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const liabilitiesStore = useLiabilitiesStore()
const preparing = ref(false)
const pageError = ref(null)
const expenseDialog = ref(false)
const editingExpense = ref(null)
const deletingExpense = ref(null)
const deleteDialog = ref(false)
const formSaving = ref(false)
const addingSubcategoryId = ref(null)
const addingGeneral = ref(false)
const breakdownDialog = ref(false)
const breakdownSource = ref(null)
const breakdownExpected = ref(null)
const stalePreview = ref(false)
const lifecycleDialog = ref(false)
const lifecycleItem = ref(null)
const lifecycleOperation = ref('archiveExpense')
const trackingSavingId = ref(null)
let preparationId = 0
const currentYear = financialYearForWorkspace(
  String(route.params.workspaceId),
  currentFinancialYear(),
)

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const categoryId = computed(() => String(route.params.category))
const expensesRoute = computed(() => ({
  name: 'expenses',
  params: { workspaceId: workspaceId.value },
}))
const trackerRoute = computed(() => ({
  name: 'expense-tracker',
  params: { workspaceId: workspaceId.value },
  query: { view: 'record' },
}))
const category = computed(() => getExpenseCategory(categoryId.value))
const categoryColor = computed(
  () => EXPENSE_CATEGORY_COLORS[categoryId.value] || EXPENSE_CATEGORY_COLORS.other,
)
const categoryConfig = computed(() => expensesStore.config?.categories?.[categoryId.value])
const workspace = computed(
  () => workspaceStore.workspaces.find((item) => item.id === workspaceId.value) || null,
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map((member) => member.id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
const allExpenses = computed(() => expensesStore.itemsForCategory(categoryId.value))
const activeExpenses = computed(() =>
  allExpenses.value.filter((item) => !item.archived && !isExhaustedRemainingEstimate(item)),
)
const categorySimple = computed(() =>
  activeExpenses.value.find((item) => item.entryMode === 'simple'),
)
const remainingExpense = computed(() =>
  activeExpenses.value.find((item) => item.isRemainingEstimate),
)
const archivedExpenses = computed(() => allExpenses.value.filter((item) => item.archived))
const availableSubcategories = computed(() =>
  category.value.suggestions.filter(
    (subcategory) => !activeExpenses.value.some((item) => item.subcategoryId === subcategory.id),
  ),
)
const itemWarning = computed(() => {
  if (editingExpense.value || !addingSubcategoryId.value) return ''
  const general = activeExpenses.value.find(
    (item) =>
      item.subcategoryId === addingSubcategoryId.value && item.itemName.toLowerCase() === 'general',
  )
  return general
    ? t('expenses.planning.generalWarning', {
        amount: formatCurrency(calculateAnnualExpenseScheduleAmount(general.monthlyAmounts)),
      })
    : ''
})
const lifecycleMessage = computed(() => {
  const item = lifecycleItem.value
  const monthIndex =
    Number(
      new Intl.DateTimeFormat('en', { month: '2-digit', timeZone: 'Europe/Madrid' }).format(
        new Date(),
      ),
    ) - 1
  const amount = CALENDAR_MONTH_IDS.slice(monthIndex).reduce(
    (sum, month) => sum + (item?.monthlyAmounts?.[month] || 0),
    0,
  )
  return lifecycleOperation.value === 'archiveExpense'
    ? t('expenses.planning.archiveConfirmation') +
        ' ' +
        t('expenses.planning.currentFutureImpact', { amount: formatCurrency(amount) })
    : t('expenses.planning.restoreCopy')
})
const availableMortgages = computed(() => {
  const unavailableIds = new Set(
    allExpenses.value
      .filter((expense) => expense.id !== editingExpense.value?.id)
      .map((expense) => expense.liabilityId)
      .filter(Boolean),
  )
  return liabilitiesStore
    .itemsForCategory('mortgage')
    .filter((mortgage) => !unavailableIds.has(mortgage.id))
})
const financialYear = computed(() => financialYearsStore.get(workspaceId.value, currentYear))
const pageLoading = computed(
  () =>
    preparing.value ||
    expensesStore.loading ||
    expensesStore.categoryLoading ||
    financialYearsStore.loading ||
    liabilitiesStore.loading ||
    liabilitiesStore.categoryLoading ||
    trackingStore.loading,
)
const categoryTotal = computed(() =>
  expensePlanningAnnualAmount(allExpenses.value, selectedMemberId.value),
)
const totalExpenses = computed(() =>
  expensePlanningAnnualAmount(
    expensesStore.enabledCategories.flatMap((id) => expensesStore.itemsForCategory(id)),
    selectedMemberId.value,
  ),
)
const categoryPercentage = computed(() => {
  const percentage = totalExpenses.value > 0 ? (categoryTotal.value / totalExpenses.value) * 100 : 0
  return t('expenses.categoryDetail.percentageOfTotal', {
    percentage: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(
      percentage,
    ),
  })
})
const subcategoryRows = computed(() => {
  const trackedIds = new Set(trackingStore.enabledSubcategories)
  return category.value.suggestions
    .filter(({ id }) => activeExpenses.value.some((item) => item.subcategoryId === id))
    .map((subcategory) => {
      const items = activeExpenses.value.filter(
        ({ subcategoryId }) => subcategoryId === subcategory.id,
      )
      const trackingDefinition = expenseTrackingCategories.find(({ id }) => id === subcategory.id)
      return {
        ...subcategory,
        name: t(subcategory.nameKey),
        icon: trackingDefinition?.icon || category.value.icon,
        annualValue: expensePlanningAnnualAmount(items, selectedMemberId.value),
        items,
        itemCount: items.length,
        trackingEligible: items.some(
          (item) => item.entryMode === 'detailed' && !item.isRemainingEstimate,
        ),
        tracked: trackedIds.has(subcategory.id),
      }
    })
    .sort((left, right) => right.annualValue - left.annualValue)
})
const breakdownEntries = computed(() =>
  subcategoryRows.value.map(({ id, name, annualValue }) => ({ id, name, value: annualValue })),
)
const expenseDefaults = computed(() => {
  return {
    itemName: addingGeneral.value ? 'General' : '',
    subcategoryId: addingSubcategoryId.value || undefined,
    notes: '',
    monthlyAmounts: null,
    ownership:
      memberIds.value.length === 1
        ? createSingleMemberOwnership(authUser.value?.uid)
        : createEqualMemberOwnership(memberIds.value),
  }
})

watch([workspaceId, categoryId], () => preparePage(), { immediate: true })

function itemAnnualValue(item) {
  return expensePlanningAnnualAmount([item], selectedMemberId.value)
}

async function preparePage(force = false) {
  const current = ++preparationId
  preparing.value = true
  pageError.value = null
  try {
    await Promise.all([
      expensesStore.loadConfig(workspaceId.value, force),
      financialYearsStore.load(workspaceId.value, currentYear, force),
      trackingStore.loadPreferences(workspaceId.value, force),
      categoryId.value === 'housing'
        ? liabilitiesStore.loadConfig(workspaceId.value, force)
        : Promise.resolve(),
    ])
    if (current !== preparationId) return
    if (!expensesStore.setupCompleted || !category.value || !categoryConfig.value?.enabled) {
      await router.replace(expensesRoute.value)
      return
    }
    await Promise.all(
      expensesStore.enabledCategories.map((id) =>
        expensesStore.loadCategory(workspaceId.value, id, force),
      ),
    )
    if (categoryId.value === 'housing' && liabilitiesStore.config?.categories?.mortgage) {
      await liabilitiesStore.loadCategory(workspaceId.value, 'mortgage', force)
    }
    if (categorySimple.value) edit(categorySimple.value)
  } catch (error) {
    pageError.value = error
  } finally {
    if (current === preparationId) preparing.value = false
  }
}

function addExpense(subcategoryId = null, general = false) {
  if (readOnly.value || categorySimple.value) return
  addingSubcategoryId.value = subcategoryId
  addingGeneral.value = general
  editingExpense.value = null
  expenseDialog.value = true
}
function edit(item) {
  addingSubcategoryId.value = null
  editingExpense.value = item
  expenseDialog.value = true
}
function closeExpenseDialog() {
  expenseDialog.value = false
  editingExpense.value = null
  addingSubcategoryId.value = null
}
function startBreakdown(item) {
  if (!item || readOnly.value || item.liabilityId) return
  closeExpenseDialog()
  breakdownSource.value = item
  breakdownExpected.value = expensePlanningPreviewState(allExpenses.value, expensesStore.config)
  stalePreview.value = false
  breakdownDialog.value = true
}
async function refreshBreakdown() {
  await expensesStore.loadConfig(workspaceId.value, true)
  await expensesStore.loadCategory(workspaceId.value, categoryId.value, true)
  const updated = allExpenses.value.find((item) => item.id === breakdownSource.value.id)
  if (
    !updated ||
    updated.archived ||
    (updated.entryMode !== 'simple' && !updated.isRemainingEstimate)
  ) {
    breakdownDialog.value = false
    return
  }
  breakdownSource.value = updated
  breakdownExpected.value = expensePlanningPreviewState(allExpenses.value, expensesStore.config)
  stalePreview.value = false
}
async function saveBreakdown(items) {
  formSaving.value = true
  try {
    await expensesStore.planMutation(
      workspaceId.value,
      'breakdownExpense',
      { expected: breakdownExpected.value, items },
      breakdownSource.value.id,
    )
    breakdownDialog.value = false
    await financialYearsStore.load(workspaceId.value, currentYear, true)
  } catch (error) {
    if (error.message?.includes('stale-preview')) stalePreview.value = true
    else $q.notify({ type: 'negative', message: t('expenses.errors.save'), caption: error.message })
  } finally {
    formSaving.value = false
  }
}
function requestLifecycle(item, operation) {
  lifecycleItem.value = item
  lifecycleOperation.value = operation
  lifecycleDialog.value = true
  expenseDialog.value = false
}
async function saveLifecycle() {
  if (formSaving.value) return
  formSaving.value = true
  const saved = await persist(() =>
    expensesStore.planMutation(
      workspaceId.value,
      lifecycleOperation.value,
      null,
      lifecycleItem.value.id,
    ),
  )
  formSaving.value = false
  if (saved) {
    lifecycleDialog.value = false
    closeExpenseDialog()
  }
}

async function toggleTracking(subcategory, enabled) {
  if (readOnly.value) return
  if (trackingSavingId.value || !subcategory.trackingEligible) return
  trackingSavingId.value = subcategory.id
  const selected = new Set(trackingStore.enabledSubcategories)
  if (enabled) selected.add(subcategory.id)
  else selected.delete(subcategory.id)
  try {
    await trackingStore.savePreferences(workspaceId.value, [...selected])
    $q.notify({ type: 'positive', message: t('expenseTracker.saved'), position: 'top' })
  } catch (error) {
    $q.notify({
      type: 'negative',
      message: t('expenseTracker.errors.save'),
      caption: error?.message,
      position: 'top',
    })
  } finally {
    trackingSavingId.value = null
  }
}

async function saveExpense(payload) {
  if (formSaving.value) return
  formSaving.value = true
  const id = editingExpense.value?.id
  const saved = await persist(() =>
    id
      ? expensesStore.editExpense(
          workspaceId.value,
          id,
          {
            ...payload,
            entryMode: editingExpense.value.entryMode,
            estimateStatus: payload.estimateStatus,
          },
          memberIds.value,
        )
      : expensesStore.addExpense(
          workspaceId.value,
          { ...payload, entryMode: 'detailed' },
          memberIds.value,
        ),
  )
  formSaving.value = false
  if (saved) closeExpenseDialog()
}

function requestDelete(item) {
  if (!item || readOnly.value) return
  deletingExpense.value = item
  expenseDialog.value = false
  deleteDialog.value = true
}
async function deleteExpense() {
  if (!deletingExpense.value || formSaving.value) return
  formSaving.value = true
  const saved = await persist(() =>
    expensesStore.deleteExpense(workspaceId.value, deletingExpense.value.id),
  )
  formSaving.value = false
  if (saved) {
    deleteDialog.value = false
    deletingExpense.value = null
    closeExpenseDialog()
  }
}
function cancelDeleteExpense() {
  deleteDialog.value = false
}

async function persist(operation) {
  try {
    await operation()
    await financialYearsStore.load(workspaceId.value, currentYear, true)
    $q.notify({ type: 'positive', message: t('expenses.saved'), position: 'top' })
    return true
  } catch (error) {
    $q.notify({
      type: 'negative',
      message: t('expenses.errors.save'),
      caption: error?.message,
      position: 'top',
    })
    return false
  }
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.expense-category-page {
  @include financial-page;
  --category-color: v-bind(categoryColor);
}

.category-shell {
  @include financial-shell(wide);
}

.state {
  display: grid;
  place-items: center;
  min-height: 50vh;
  text-align: center;
}

.subcategory-icon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 3rem;
  height: 3rem;
  border-radius: 50%;
  background: color-mix(in srgb, var(--category-color) 12%, var(--color-surface));
  color: var(--category-color);
  font-size: 1.4rem;
}

@include financial-context-actions(760px);
@include financial-detail-table-heading(minmax(14rem, 1fr) 9rem 9rem 7rem 2.25rem);

.subcategory-section {
  margin-top: var(--space-4);
}

.item-panel-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-3);
}

.item-panel-heading h2 {
  margin: 0;
}

.item-panel-heading h2 {
  color: var(--color-ink);
  font-size: 1.45rem;
  letter-spacing: -0.03em;
}

.subcategory-list {
  @include dashboard-card;
  overflow: hidden;
}

.subcategory-row {
  display: grid;
  grid-template-columns: minmax(14rem, 1fr) 9rem 9rem 7rem 2.25rem;
  align-items: center;
  gap: var(--space-2);
  min-height: 4.5rem;
  padding: 0.55rem 0.75rem 0.55rem 0.9rem;
  border-bottom: 1px solid var(--color-line);
  cursor: pointer;
  transition: background-color 150ms ease;
}

.subcategory-row:last-of-type {
  border-bottom: 0;
}

.subcategory-row.selected {
  background: var(--color-surface-soft);
}

.subcategory-row:hover {
  background: var(--color-surface-soft);
}

.subcategory-row:focus-visible {
  @include focus-ring;
  position: relative;
  z-index: 1;
}

.subcategory-main {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  color: var(--color-ink);
  text-align: left;
}

.subcategory-icon {
  width: 2.5rem;
  height: 2.5rem;
  font-size: 1.15rem;
}

.subcategory-main strong,
.subcategory-main small {
  display: block;
}

.subcategory-main small {
  margin-top: 0.1rem;
  color: var(--color-muted);
  font-size: 0.76rem;
}

.subcategory-annual,
.subcategory-monthly,
.tracking-unavailable {
  text-align: right;
  white-space: nowrap;
}

.subcategory-annual,
.subcategory-monthly {
  display: grid;
  justify-items: end;
}

.subcategory-annual strong,
.subcategory-monthly strong {
  color: var(--color-ink);
  font-size: 1rem;
  font-weight: var(--font-weight-bold);
}

.subcategory-annual small,
.subcategory-monthly small {
  color: var(--color-muted);
  font-size: 0.75rem;
  font-weight: 400;
}

.tracking-unavailable {
  color: var(--color-copy);
}

.tracking-toggle {
  display: inline-flex;
  align-items: center;
  justify-self: end;
  gap: 0.15rem;
}

.subcategory-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 0.8rem 0.9rem;
  border-top: 1px solid var(--color-line);
}

.category-dialog {
  @include financial-category-dialog-card;
}

.item-panel {
  display: flex;
  flex-direction: column;
  width: min(58rem, calc(100vw - 2rem));
  max-width: 58rem;
  max-height: min(calc(var(--app-visual-viewport-height, 100dvh) - 2rem), 44rem);
  overflow: hidden;
  border-radius: var(--radius-card);
  background: var(--color-surface);
}

.item-panel-heading {
  align-items: center;
  margin: 0;
  padding: var(--space-4);
  border-bottom: 1px solid var(--color-line);
}

.item-panel-heading > div {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.item-panel-actions {
  flex: 0 0 auto;
}

.item-panel-meta {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.3rem;
  margin-top: 0.25rem;
  color: var(--color-muted);
  font-size: 0.78rem;
}

.item-panel-meta strong {
  color: var(--color-ink);
  font-size: 0.9rem;
  font-weight: var(--font-weight-bold);
}

.expense-list {
  flex: 1 1 auto;
  min-height: 0;
  max-height: min(62vh, calc(var(--app-visual-viewport-height, 100dvh) - 10rem));
  overflow-y: auto;
}

.expense-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 0.8rem;
  padding: 0.9rem 1rem;
  border-bottom: 1px solid var(--color-line);
  cursor: pointer;
}

.expense-row:hover {
  background: var(--color-surface-soft);
}
.expense-row--static {
  cursor: default;
}
.expense-row--static:hover {
  background: transparent;
}

.expense-row:last-child {
  border-bottom: 0;
}

.expense-row:focus-visible {
  position: relative;
  outline: 2px solid var(--color-primary);
  outline-offset: -2px;
}

.expense-icon {
  @include financial-item-icon;
}

.expense-copy strong,
.expense-copy small,
.expense-value small {
  display: block;
}

.expense-copy small,
.expense-value small {
  color: var(--color-muted);
}

.expense-value {
  text-align: right;
}

.item-empty {
  padding: var(--space-6);
  color: var(--color-copy);
  text-align: center;
}

.item-empty p {
  margin: 0;
}

.item-panel-footer {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0.65rem 0.75rem;
  border-top: 1px solid var(--color-line);
}

@media (max-width: bp.$content-compact-max) {
  .item-panel-heading h2 {
    font-size: 1.25rem;
  }

  .subcategory-row {
    grid-template-columns: minmax(0, 1fr) auto auto auto;
    gap: 0.45rem;
    min-height: 4rem;
    padding: 0.5rem 0.55rem;
  }

  .detail-table-heading {
    grid-template-columns: minmax(0, 1fr) auto auto auto;
    gap: 0.45rem;
    padding: 0.55rem;
  }

  .detail-table-heading span:nth-child(3) {
    display: none;
  }

  .subcategory-monthly,
  .tracking-unavailable {
    display: none;
  }

  .subcategory-annual {
    grid-column: 2;
    grid-row: 1;
  }

  .tracking-toggle {
    grid-column: 3;
    grid-row: 1;
  }

  .subcategory-row > .q-btn {
    grid-column: 4;
    grid-row: 1;
  }

  .subcategory-icon {
    width: 2.25rem;
    height: 2.25rem;
    font-size: 1rem;
  }

  .item-panel-heading {
    align-items: flex-start;
  }

  .item-panel {
    width: 100%;
    max-width: 100%;
    max-height: min(var(--app-visual-viewport-height, 100dvh), 48rem);
    border-radius: var(--radius-card) var(--radius-card) 0 0;
  }

  .expense-row {
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: start;
    gap: 0.6rem;
  }

  .expense-icon {
    grid-column: 1;
    grid-row: 1;
  }

  .expense-copy {
    grid-column: 2;
    grid-row: 1;
  }

  .expense-value {
    grid-column: 3;
    grid-row: 1;
    padding-top: 0.1rem;
    text-align: right;
    white-space: nowrap;
  }

  .expense-row > .q-btn {
    grid-column: 4;
    grid-row: 1;
    align-self: center;
  }
}
</style>
