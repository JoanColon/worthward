<template>
  <q-page class="expenses-page">
    <main class="expenses-shell">
      <div v-if="pageLoading" class="state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('expenses.loading') }}</span>
      </div>

      <section v-else-if="expensesStore.error || financialYearError" class="state">
        <q-icon name="cloud_off" size="2rem" />
        <h1>{{ t('expenses.errors.loadTitle') }}</h1>
        <p>{{ t('expenses.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="loadPage(true)"
        />
      </section>

      <ExpensePlanSetup
        v-else-if="!expensesStore.setupCompleted"
        :saving="saving"
        @save="completeSetup"
      />

      <template v-else>
        <AppPageHeader
          inline-actions
          :title="t('expenses.title')"
          :back-label="t('navigation.backToWorkspaceHome')"
          :back-to="workspaceHomeRoute"
        >
          <template #actions>
            <q-btn
              outline
              no-caps
              icon="tune"
              :label="t('expenseTracker.manage.title')"
              @click="manageTracking = true"
            />
            <nav class="context-actions header-actions" :aria-label="t('expenses.overview.tools')">
              <router-link :to="trackerRoute" class="tracker-chip">
                <q-icon name="receipt_long" />
                <strong>{{ t('expenses.overview.tracker') }}</strong>
              </router-link>
            </nav>
          </template>
        </AppPageHeader>

        <FinancialOverviewCard
          tone="expenses"
          icon="account_balance_wallet"
          :label="t('expenses.overview.costOfLife')"
          :formatted-total="formatCurrency(amount(totals.annualCostOfLife))"
          :supporting-text="isMonthly ? t('expenses.overview.monthlyAmount') : ''"
          :metrics="overviewMetrics"
          :chart-title="t('expenses.overview.breakdownTitle')"
          :total-label="t('dashboard.year')"
          :empty-label="t('expenses.overview.breakdownEmpty')"
          :entries="breakdownEntries"
        >
          <template #period>
            <AppPeriodSwitch
              v-model="period"
              variant="light"
              size="large"
              :options="periodOptions"
              :aria-label="t('dashboard.costOfLife.period')"
            />
          </template>
        </FinancialOverviewCard>

        <section
          class="financial-list financial-list--expenses"
          aria-labelledby="expense-categories-title"
        >
          <h2 id="expense-categories-title" class="app-card-title financial-list__title">
            {{ t('expenses.overview.categoriesTitle') }}
          </h2>
          <div class="financial-list__heading" aria-hidden="true">
            <span>{{ t('expenses.overview.category') }}</span>
            <span>{{ amountHeading }}</span>
          </div>
          <div class="financial-list__rows">
            <div
              v-for="category in enabledCategories"
              :key="category.id"
              class="financial-list__row"
              :style="{ '--financial-list-item-accent': expenseCategoryColor(category.id) }"
              role="link"
              tabindex="0"
              @click="openCategory(category.id)"
              @keydown.enter.self="openCategory(category.id)"
              @keydown.space.self.prevent="openCategory(category.id)"
            >
              <div class="financial-list__main">
                <span class="financial-list__icon"><q-icon :name="category.icon" /></span>
                <span class="financial-list__copy">
                  <strong>{{ t(category.nameKey) }}</strong>
                  <small>{{ categoryStatus(category.id) }}</small>
                </span>
              </div>

              <span class="financial-list__amount">
                <strong>{{ formatCurrency(amount(categoryAnnualValue(category.id))) }}</strong>
                <small>/ {{ periodUnit }}</small>
              </span>

              <q-btn
                flat
                round
                dense
                icon="more_vert"
                class="financial-list__menu"
                :aria-label="t('common.moreActions', { name: t(category.nameKey) })"
                @click.stop
              >
                <q-menu>
                  <q-list dense>
                    <q-item clickable v-close-popup @click="openCategory(category.id)">
                      <q-item-section avatar><q-icon name="visibility" /></q-item-section>
                      <q-item-section>{{ t('expenses.overview.viewDetails') }}</q-item-section>
                    </q-item>
                    <q-item
                      v-if="!readOnly"
                      clickable
                      v-close-popup
                      @click.stop="configureCategory(category.id)"
                    >
                      <q-item-section avatar><q-icon name="edit" /></q-item-section>
                      <q-item-section>{{ t('expenses.overview.configure') }}</q-item-section>
                    </q-item>
                    <q-item
                      v-if="!readOnly"
                      clickable
                      v-close-popup
                      class="text-negative"
                      @click="requestDelete(category)"
                    >
                      <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
                      <q-item-section>{{ t('common.delete') }}</q-item-section>
                    </q-item>
                  </q-list>
                </q-menu>
              </q-btn>
            </div>
          </div>

          <div v-if="!readOnly" class="financial-list__footer">
            <q-btn
              flat
              no-caps
              icon="tune"
              color="primary"
              :label="t('expenses.planning.addCategory')"
              :loading="loadingCategoryEditor"
              @click="openCategoryEditor"
            />
          </div>
        </section>
      </template>
    </main>

    <ExpenseCategoryDialog
      v-if="configuringCategoryId"
      v-model="configurationOpen"
      :workspace-id="workspaceId"
      :category-id="configuringCategoryId"
      :members="members"
      :financial-year="financialYearsStore.get(workspaceId, currentYear)"
      :read-only="readOnly"
      @saved="refreshProjection"
    />

    <q-dialog v-model="editingCategories" persistent :maximized="$q.screen.lt.sm">
      <q-card class="category-dialog">
        <q-btn
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="t('common.cancel')"
          :disable="saving"
          @click="requestCloseCategoryEditor"
        />
        <ExpensePlanSetup
          ref="categorySetup"
          adding
          :excluded="unavailableCategoryIds"
          :saving="saving"
          @save="addCategories"
          @cancel="requestCloseCategoryEditor"
        />
      </q-card>
    </q-dialog>

    <AppConfirmDialog
      v-model="discardCategoriesDialog"
      persistent
      :title="t('expenses.planning.discardTitle')"
      :message="t('expenses.planning.discardCopy')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('expenses.planning.discardAction')"
      confirm-color="negative"
      @confirm="discardCategorySelection"
    />

    <AppConfirmDialog
      v-model="deleteDialog"
      :title="t('expenses.deleteCategory.title')"
      :message="
        t('expenses.deleteCategory.description', {
          name: deletingCategory ? t(deletingCategory.nameKey) : '',
        })
      "
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      :loading="saving"
      @confirm="deleteCategory"
    />
    <ExpenseTrackingManager
      v-if="manageTracking"
      v-model="manageTracking"
      :workspace-id="workspaceId"
      :members="members"
    />
  </q-page>
</template>

<script setup>
import ExpenseTrackingManager from '@/components/expenses/ExpenseTrackingManager.vue'
import ExpenseCategoryDialog from '@/components/expenses/ExpenseCategoryDialog.vue'
const manageTracking = ref(false)
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ExpensePlanSetup from '@/components/expenses/ExpensePlanSetup.vue'
import FinancialOverviewCard from '@/components/financial/FinancialOverviewCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { useFlowPeriod } from '@/composables/useFlowPeriod'
import {
  isExhaustedRemainingEstimate,
  expensePlanningAnnualAmount,
} from '../../functions/shared/expenses/planning.js'
import { expenseCategories } from '@/config/expense-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { CHART_COLORS, EXPENSE_CATEGORY_COLORS } from '@/config/chart-theme'
import { currentFinancialYear } from '../../functions/shared/positions/annual-projection.js'
import { authUser } from '@/services/auth'
import { useExpensesStore } from '@/stores/expenses-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { financialYearForWorkspace } from '@/domain/access/demo-workspace'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const expensesStore = useExpensesStore()
const financialYearsStore = useFinancialYearsStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const saving = ref(false)
const loadingItems = ref(false)
const loadingCategoryEditor = ref(false)
const editingCategories = ref(false)
const categorySetup = ref(null)
const discardCategoriesDialog = ref(false)
const configurationOpen = ref(false)
const configuringCategoryId = ref('')
const deleteDialog = ref(false)
const deletingCategory = ref(null)
const { period, isMonthly, periodOptions, periodUnit, amount } = useFlowPeriod()
const currentYear = financialYearForWorkspace(
  String(route.params.workspaceId),
  currentFinancialYear(),
)
const amountHeading = computed(() =>
  isMonthly.value ? t('expenses.overview.monthlyAmount') : t('expenses.overview.annualAmount'),
)

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const workspaceHomeRoute = computed(() => ({
  name: 'workspace-dashboard',
  params: { workspaceId: workspaceId.value },
}))
const trackerRoute = computed(() => ({
  name: 'expense-tracker',
  params: { workspaceId: workspaceId.value },
  query: { view: 'record' },
}))
const workspace = computed(
  () => workspaceStore.workspaces.find((item) => item.id === workspaceId.value) || null,
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map((member) => member.id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
const enabledCategories = computed(() =>
  expenseCategories
    .filter((category) => expensesStore.config?.categories?.[category.id]?.enabled)
    .sort((left, right) => categoryAnnualValue(right.id) - categoryAnnualValue(left.id)),
)
const unavailableCategoryIds = computed(() =>
  expenseCategories
    .filter((category) =>
      categoryItems(category.id).some(
        (item) => !item.archived && !isExhaustedRemainingEstimate(item),
      ),
    )
    .map((category) => category.id),
)
const financialYearError = computed(() =>
  financialYearsStore.errorFor(workspaceId.value, currentYear),
)
const totals = computed(() => {
  const annualCostOfLife = expensePlanningAnnualAmount(
    enabledCategories.value.flatMap((category) => categoryItems(category.id)),
    selectedMemberId.value,
  )
  return { annualCostOfLife }
})
const overviewMetrics = computed(() => {
  const valueFor = (necessity) =>
    expensePlanningAnnualAmount(
      enabledCategories.value
        .flatMap((category) => categoryItems(category.id))
        .filter((item) => item.necessity === necessity && !item.archived),
      selectedMemberId.value,
    )
  return [
    {
      label: t('expenses.overview.essentialExpenses'),
      value: formatCurrency(amount(valueFor('essential'))),
    },
    {
      label: t('expenses.overview.lifestyleExpenses'),
      value: formatCurrency(amount(valueFor('lifestyle'))),
    },
  ]
})
const breakdownEntries = computed(() => {
  const entries = enabledCategories.value
    .map((category) => ({
      id: category.id,
      name: t(category.nameKey),
      value: categoryAnnualValue(category.id),
      color: EXPENSE_CATEGORY_COLORS[category.id] || EXPENSE_CATEGORY_COLORS.other,
    }))
    .filter(({ value }) => value > 0)
  const categorizedTotal = entries.reduce((sum, entry) => sum + entry.value, 0)
  const unallocated = Math.max(0, totals.value.annualCostOfLife - categorizedTotal)
  if (unallocated > 0.01) {
    entries.push({
      id: 'unallocated',
      name: t('expenses.overview.unallocated'),
      value: unallocated,
      color: CHART_COLORS.mutedLight,
    })
  }
  const total = entries.reduce((sum, entry) => sum + entry.value, 0)
  return entries.map((entry) => ({
    ...entry,
    percentage: total > 0 ? (entry.value / total) * 100 : 0,
  }))
})

function expenseCategoryColor(categoryId) {
  return EXPENSE_CATEGORY_COLORS[categoryId] || EXPENSE_CATEGORY_COLORS.other
}
const pageLoading = computed(
  () =>
    loadingItems.value ||
    expensesStore.loading ||
    expensesStore.categoryLoading ||
    financialYearsStore.loading,
)

watch(workspaceId, () => loadPage(), { immediate: true })
watch(
  () => route.query.configure,
  async (configure) => {
    if (configure !== 'categories' || pageLoading.value) return
    await openCategoryEditor()
    await router.replace({ name: 'expenses', params: { workspaceId: workspaceId.value } })
  },
)

async function loadPage(force = false) {
  loadingItems.value = true
  try {
    await Promise.allSettled([
      expensesStore.loadConfig(workspaceId.value, force),
      financialYearsStore.load(workspaceId.value, currentYear, force),
    ])
    await Promise.allSettled(
      expensesStore.enabledCategories.map((categoryId) =>
        expensesStore.loadCategory(workspaceId.value, categoryId, force),
      ),
    )
  } finally {
    loadingItems.value = false
    if (route.query.configure === 'categories') {
      await openCategoryEditor()
      await router.replace({ name: 'expenses', params: { workspaceId: workspaceId.value } })
    }
  }
}

function categoryAnnualValue(categoryId) {
  return expensePlanningAnnualAmount(categoryItems(categoryId), selectedMemberId.value)
}

function categoryStatus(categoryId) {
  if (simpleExpense(categoryId)) return t('expenses.simpleTotal')
  const count = categoryItems(categoryId).filter(
    (item) => !item.archived && !isExhaustedRemainingEstimate(item),
  ).length
  const key = count === 1 ? 'expenses.itemName' : 'expenses.itemNamePlural'
  return t('expenses.itemSummary', { count, items: t(key) })
}

function categoryItems(categoryId) {
  return expensesStore.itemsForCategory(categoryId)
}

function simpleExpense(categoryId) {
  const items = categoryItems(categoryId)
  return items.length === 1 && items[0].entryMode === 'simple' ? items[0] : null
}

function openCategory(categoryId) {
  router.push({
    name: 'expense-category',
    params: { workspaceId: workspaceId.value, category: categoryId },
  })
}

function configureCategory(categoryId) {
  configuringCategoryId.value = categoryId
  configurationOpen.value = true
}

async function refreshProjection() {
  await financialYearsStore.load(workspaceId.value, currentYear, true)
}

async function openCategoryEditor() {
  if (loadingCategoryEditor.value) return
  loadingCategoryEditor.value = true
  try {
    await Promise.allSettled(
      Object.keys(expensesStore.config?.categories || {}).map((categoryId) =>
        expensesStore.loadCategory(workspaceId.value, categoryId),
      ),
    )
    editingCategories.value = true
  } finally {
    loadingCategoryEditor.value = false
  }
}

// The pending selection lives in ExpensePlanSetup; closing with one asks first.
function requestCloseCategoryEditor() {
  if (saving.value) return
  if (categorySetup.value?.selected.length) discardCategoriesDialog.value = true
  else editingCategories.value = false
}

function discardCategorySelection() {
  discardCategoriesDialog.value = false
  editingCategories.value = false
}

async function completeSetup(selected) {
  await runSaving(() => expensesStore.completeSetup(workspaceId.value, selected))
}

async function addCategories(categoryIds) {
  const saved = await runSaving(() =>
    expensesStore.planMutation(workspaceId.value, 'addExpenseCategory', { categoryIds }),
  )
  if (saved) editingCategories.value = false
}

function requestDelete(category) {
  deletingCategory.value = category
  deleteDialog.value = true
}

async function deleteCategory() {
  if (!deletingCategory.value) return
  const saved = await runSaving(() =>
    expensesStore.deleteCategory(workspaceId.value, deletingCategory.value.id),
  )
  if (saved) {
    deleteDialog.value = false
    deletingCategory.value = null
  }
}

async function runSaving(operation) {
  if (saving.value) return false
  saving.value = true
  try {
    await operation()
    await financialYearsStore.load(workspaceId.value, currentYear, true)
    $q.notify({ type: 'positive', message: t('expenses.saved'), position: 'top' })
    return true
  } catch {
    $q.notify({ type: 'negative', message: t('expenses.errors.save'), position: 'top' })
    return false
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.expenses-page {
  @include financial-page;
}

.expenses-shell {
  @include financial-shell(wide);
}

.state {
  display: grid;
  place-items: center;
  min-height: 50vh;
  text-align: center;
}

.state h1,
.state p {
  margin: 0.35rem;
}

@include financial-context-actions;

.category-dialog {
  @include financial-category-dialog-card;
}
</style>
