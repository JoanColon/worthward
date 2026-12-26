<template>
  <q-page class="expense-category-page">
    <main class="category-shell">
      <div v-if="pageLoading" class="app-page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('expenses.loading') }}</span>
      </div>
      <section
        v-else-if="
          pageError || expensesStore.error || (categoryId === 'housing' && liabilitiesStore.error)
        "
        class="app-page-state"
      >
        <q-icon name="cloud_off" />
        <h1 class="app-section-title">{{ t('expenses.errors.loadTitle') }}</h1>
        <p class="app-body">{{ t('expenses.errors.load') }}</p>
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
          :title="t(category.nameKey)"
          :back-label="t('expenses.backToExpenses')"
          :back-to="expensesRoute"
        />

        <FinancialCategoryOverviewCard
          tone="expenses"
          :icon="category.icon"
          :label="t('expenses.categoryDetail.categoryCost')"
          :formatted-total="formatCurrency(amount(categoryTotal))"
          :supporting-text="overviewSupportingText"
          :chart-title="t('expenses.categoryDetail.costBySubcategory')"
          :empty-label="t('expenses.categoryDetail.breakdownEmpty')"
          :entries="breakdownEntries"
          :total="categoryTotal"
          :accent-color="categoryColor"
          :initial-limit="3"
          more-label-key="expenses.categoryDetail.showMoreSubcategories"
          fewer-label-key="expenses.categoryDetail.showFewerSubcategories"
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
        </FinancialCategoryOverviewCard>

        <!-- Planning keeps its functional structure (subcategories, items, expansions, archived)
             on the shared level 2 list: every row shares one grid so amounts, menus and the
             expansion chevron align. -->
        <section
          class="financial-list financial-list--expenses expense-plan"
          :style="{ '--financial-list-item-accent': categoryColor }"
          :aria-label="t('expenses.categoryDetail.subcategories')"
        >
          <div class="financial-list__heading" aria-hidden="true">
            <span>{{ t('expenses.categoryDetail.subcategory') }}</span>
            <span>{{ amountHeading }}</span>
          </div>

          <div v-if="categorySimple" class="financial-list__group">
            <div
              class="financial-list__row expense-plan__row"
              role="button"
              tabindex="0"
              @click="edit(categorySimple)"
              @keydown.enter.self="edit(categorySimple)"
              @keydown.space.self.prevent="edit(categorySimple)"
            >
              <div class="financial-list__main">
                <span class="financial-list__icon financial-list__icon--round"
                  ><q-icon :name="category.icon"
                /></span>
                <span class="financial-list__copy">
                  <strong>{{ t(category.nameKey) }}</strong>
                  <small>{{ t('expenses.simpleTotal') }}</small>
                </span>
              </div>
              <span aria-hidden="true" />
              <span class="financial-list__amount">
                <strong>{{ formatCurrency(amount(itemAnnualValue(categorySimple))) }}</strong>
              </span>
              <span class="expense-plan__menu" @click.stop @keyup.stop>
                <FinancialRowActions
                  :name="t(category.nameKey)"
                  :actions="simpleActions()"
                  @select="runSimpleAction"
                />
              </span>
            </div>
          </div>

          <template v-else>
            <div
              v-for="subcategory in listRows"
              :key="subcategory.id"
              class="financial-list__group"
            >
              <div
                v-if="subcategory.items.length === 1"
                class="financial-list__row expense-plan__row"
                role="button"
                tabindex="0"
                @click="edit(subcategory.items[0])"
                @keydown.enter.self="edit(subcategory.items[0])"
                @keydown.space.self.prevent="edit(subcategory.items[0])"
              >
                <div class="financial-list__main">
                  <span class="financial-list__icon financial-list__icon--round"
                    ><q-icon :name="subcategory.icon"
                  /></span>
                  <span class="financial-list__copy">
                    <strong>{{ subcategory.name }}</strong>
                    <small v-if="singleItemCaption(subcategory.items[0], subcategory.name)">{{
                      singleItemCaption(subcategory.items[0], subcategory.name)
                    }}</small>
                  </span>
                </div>
                <!-- Reserves the expansion chevron column so every amount aligns. -->
                <span aria-hidden="true" />
                <span class="financial-list__amount">
                  <strong>{{ formatCurrency(amount(subcategory.annualValue)) }}</strong>
                </span>
                <span class="expense-plan__menu" @click.stop @keyup.stop>
                  <FinancialRowActions
                    :name="subcategory.name"
                    :actions="subcategoryActions(subcategory)"
                    @select="runSubcategoryAction(subcategory, $event)"
                  />
                </span>
              </div>

              <q-expansion-item
                v-else
                hide-expand-icon
                header-class="financial-list__row expense-plan__row"
              >
                <template #header="{ expanded }">
                  <div class="financial-list__main">
                    <span class="financial-list__icon financial-list__icon--round"
                      ><q-icon :name="subcategory.icon"
                    /></span>
                    <span class="financial-list__copy">
                      <strong>{{ subcategory.name }}</strong>
                      <small>{{ itemSummary(subcategory.items.length) }}</small>
                    </span>
                  </div>
                  <q-icon
                    name="expand_more"
                    class="financial-list__chevron"
                    :class="{ 'financial-list__chevron--open': expanded }"
                  />
                  <span class="financial-list__amount">
                    <strong>{{ formatCurrency(amount(subcategory.annualValue)) }}</strong>
                  </span>
                  <span class="expense-plan__menu" @click.stop @keyup.stop>
                    <FinancialRowActions
                      :name="subcategory.name"
                      :actions="subcategoryActions(subcategory)"
                      @select="runSubcategoryAction(subcategory, $event)"
                    />
                  </span>
                </template>
                <div
                  v-for="item in subcategory.items"
                  :key="item.id"
                  class="financial-list__row expense-plan__row financial-list__row--item"
                  role="button"
                  tabindex="0"
                  @click="edit(item)"
                  @keydown.enter.self="edit(item)"
                  @keydown.space.self.prevent="edit(item)"
                >
                  <span class="financial-list__copy">
                    <strong>{{ visibleItemName(item, subcategory.name) }}</strong>
                  </span>
                  <span aria-hidden="true" />
                  <span class="financial-list__amount">
                    <strong>{{ formatCurrency(amount(itemAnnualValue(item))) }}</strong>
                  </span>
                  <span class="expense-plan__menu" @click.stop @keyup.stop>
                    <FinancialRowActions
                      :name="visibleItemName(item, subcategory.name)"
                      :actions="itemActions(item)"
                      @select="runItemAction(item, $event)"
                    />
                  </span>
                </div>
              </q-expansion-item>
            </div>
          </template>

          <div v-if="archivedExpenses.length" class="financial-list__group">
            <q-expansion-item
              hide-expand-icon
              header-class="financial-list__row expense-plan__row expense-plan__archived"
            >
              <template #header="{ expanded }">
                <div class="financial-list__main">
                  <span class="financial-list__icon financial-list__icon--round"
                    ><q-icon name="archive"
                  /></span>
                  <span class="financial-list__copy">
                    <strong>{{
                      t('expenses.planning.archivedItems', { count: archivedExpenses.length })
                    }}</strong>
                  </span>
                </div>
                <q-icon
                  name="expand_more"
                  class="financial-list__chevron"
                  :class="{ 'financial-list__chevron--open': expanded }"
                />
              </template>
              <div
                v-for="item in archivedExpenses"
                :key="item.id"
                class="financial-list__row expense-plan__row financial-list__row--item"
                role="button"
                tabindex="0"
                @click="edit(item)"
                @keydown.enter.self="edit(item)"
                @keydown.space.self.prevent="edit(item)"
              >
                <span class="financial-list__copy">
                  <strong>{{ item.itemName }}</strong>
                </span>
                <span aria-hidden="true" />
                <span aria-hidden="true" />
                <span class="expense-plan__menu" @click.stop @keyup.stop>
                  <FinancialRowActions
                    :name="item.itemName"
                    :actions="archivedActions()"
                    @select="runItemAction(item, $event)"
                  />
                </span>
              </div>
            </q-expansion-item>
          </div>

          <button
            v-if="categorySimple && !readOnly"
            type="button"
            class="financial-list__add"
            :disabled="!breakdownScope"
            @click="openConfiguration('breakdown')"
          >
            <q-icon name="call_split" /><span>{{ t('expenses.planning.breakdown') }}</span>
            <q-tooltip v-if="!breakdownScope">{{ t('breakdown.allScopeOnly') }}</q-tooltip>
          </button>
          <button
            v-else-if="
              !categorySimple &&
              !readOnly &&
              availableSubcategories.length &&
              !allExpenses.some((item) => item.entryMode === 'simple' && !item.archived)
            "
            type="button"
            class="financial-list__add"
            @click="openConfiguration('', 'add')"
          >
            <q-icon name="add" /><span>{{ t('expenses.planning.addSubcategory') }}</span>
          </button>
        </section>
      </template>
    </main>

    <ExpenseCategoryDialog
      v-if="category"
      v-model="configurationDialog"
      :workspace-id="workspaceId"
      :category-id="categoryId"
      :members="members"
      :read-only="readOnly"
      :initial-view="configurationView"
      :operation="configurationOperation"
      :subcategory-id="configurationSubcategoryId"
    />

    <q-dialog v-model="expenseDialog" persistent>
      <ExpenseForm
        v-if="category"
        :category="category"
        :expense="editingExpense"
        :defaults="expenseDefaults"
        :members="members"
        :saving="formSaving"
        :read-only="readOnly"
        :workspace-entitlement="workspace?.entitlement"
        :warning="itemWarning"
        :fixed-subcategory="Boolean(addingSubcategoryId)"
        :sibling-expenses="
          activeExpenses.filter((item) => item.subcategoryId === addingSubcategoryId)
        "
        @save="saveExpense"
        @cancel="closeExpenseDialog"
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
      v-model="deleteSubcategoryDialog"
      :title="t('expenses.deleteSubcategory.title')"
      :message="deleteSubcategoryMessage"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.deleteSubcategory')"
      confirm-color="negative"
      :loading="formSaving"
      @confirm="deleteSubcategory"
    />

    <AppConfirmDialog
      v-model="deleteDialog"
      :title="deletingCategory ? t('expenses.deleteCategory.title') : t('expenses.delete.title')"
      :message="deleteMessage"
      :cancel-label="t('common.cancel')"
      :confirm-label="deletingCategory ? t('common.deleteCategory') : t('common.deleteItem')"
      confirm-color="negative"
      :loading="formSaving"
      @confirm="deleteExpense"
      @cancel="cancelDeleteExpense"
    />
  </q-page>
</template>

<script setup>
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { simpleCategoryItem } from '../../functions/shared/core/breakdown.js'
import { calculateFinancialSharePercent } from '../../functions/shared/positions/overview-metrics.js'
import { useEditFromQuery } from '@/composables/useEditFromQuery'
import { useFinancialModel } from '@/composables/useFinancialModel'
import ExpenseCategoryDialog from '@/components/expenses/ExpenseCategoryDialog.vue'
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ExpenseForm from '@/components/expenses/ExpenseForm.vue'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import FinancialRowActions from '@/components/financial/FinancialRowActions.vue'
import { expenseLifecycleMessage } from '@/composables/useExpenseLifecycleMessage'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { getExpenseCategory, unclassifiedSubcategoryId } from '@/config/expense-categories'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import {
  createEqualMemberOwnership,
  createSingleMemberOwnership,
} from '../../functions/shared/core/ownership.js'
import { authUser } from '@/services/auth'
import { useExpensesStore } from '@/stores/expenses-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { formatCurrency } from '@/utils/formatters'
import {
  expensePlanningAnnualAmount,
  isEmptyUnclassified,
} from '../../functions/shared/expenses/planning.js'
import { calculateAnnualExpenseScheduleAmount } from '../../functions/shared/expenses/calculations.js'
import { financialCategoryColor } from '@/config/chart-theme'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { useFlowPeriod } from '@/composables/useFlowPeriod'

const $q = useQuasar()
const { t, te, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const expensesStore = useExpensesStore()
const model = useFinancialModel()
const liabilitiesStore = useLiabilitiesStore()
const { period, isMonthly, periodOptions, amount } = useFlowPeriod()
const { workspaceId, readOnly, workspace, members, memberIds, selectedMemberId } =
  useWorkspaceContext()
// A breakdown acts on the whole expense: with several members it needs the all-members scope.
const breakdownScope = computed(
  () => selectedMemberId.value === 'all' || memberIds.value.length === 1,
)
const amountHeading = computed(() =>
  isMonthly.value ? t('expenses.overview.monthlyAmount') : t('expenses.overview.annualAmount'),
)
const configurationDialog = ref(false)
const configurationView = ref('')
const configurationOperation = ref('')
const configurationSubcategoryId = ref('')
const preparing = ref(false)
const pageError = ref(null)
const expenseDialog = ref(false)
const editingExpense = ref(null)
const deletingExpense = ref(null)
const deleteDialog = ref(false)
const deleteSubcategoryDialog = ref(false)
const deletingSubcategory = ref(null)
const formSaving = ref(false)
const addingSubcategoryId = ref(null)
const lifecycleDialog = ref(false)
const lifecycleItem = ref(null)
const lifecycleOperation = ref('archiveExpense')
let preparationId = 0

const categoryId = computed(() => String(route.params.category))
const expensesRoute = computed(() => ({
  name: 'expenses',
  params: { workspaceId: workspaceId.value },
}))
const category = computed(() => getExpenseCategory(categoryId.value))
const categoryColor = computed(() => financialCategoryColor('expenses', categoryId.value))
const categoryConfig = computed(() => expensesStore.config?.categories?.[categoryId.value])
const allExpenses = computed(() => expensesStore.itemsForCategory(categoryId.value))
const activeExpenses = computed(() =>
  allExpenses.value.filter((item) => !item.archived && !isEmptyUnclassified(item)),
)
const categorySimple = computed(() => simpleCategoryItem(activeExpenses.value))
const archivedExpenses = computed(() => allExpenses.value.filter((item) => item.archived))
const availableSubcategories = computed(() =>
  category.value.suggestions.filter(
    (subcategory) => !activeExpenses.value.some((item) => item.subcategoryId === subcategory.id),
  ),
)
const itemWarning = computed(() => {
  if (editingExpense.value || !addingSubcategoryId.value) return ''
  const estimate = activeExpenses.value.find(
    (item) => item.subcategoryId === addingSubcategoryId.value && isSubcategoryResidual(item),
  )
  return estimate
    ? t('expenses.planning.estimateWarning', {
        amount: formatCurrency(calculateAnnualExpenseScheduleAmount(estimate.monthlyAmounts)),
      })
    : ''
})
const deleteSubcategoryMessage = computed(() => {
  const subcategory = deletingSubcategory.value
  if (!subcategory) return ''
  const archived = archivedExpenses.value.filter(
    (item) => item.subcategoryId === subcategory.id,
  ).length
  return t('expenses.deleteSubcategory.description', {
    name: subcategory.name,
    active: subcategory.items.length,
    archived,
  })
})
// Deleting the simple estimate removes the whole category, as on the Expenses overview.
const deletingCategory = computed(() => deletingExpense.value?.entryMode === 'simple')
const deleteMessage = computed(() =>
  deletingCategory.value
    ? t('expenses.deleteCategory.description', { name: t(category.value?.nameKey || '') })
    : t('expenses.delete.description', { name: deletingExpense.value?.itemName || '' }),
)
const lifecycleMessage = computed(() =>
  expenseLifecycleMessage(t, lifecycleOperation.value, lifecycleItem.value),
)
const pageLoading = computed(
  () => preparing.value || expensesStore.loading || liabilitiesStore.loading,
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
  const percentage = calculateFinancialSharePercent(categoryTotal.value, totalExpenses.value)
  return t('expenses.categoryDetail.percentageOfTotal', {
    percentage: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(
      percentage,
    ),
  })
})
const subcategoryRows = computed(() => {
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
      }
    })
    .sort(
      (left, right) =>
        Number(isUnclassifiedSubcategory(left.id)) - Number(isUnclassifiedSubcategory(right.id)) ||
        right.annualValue - left.annualValue,
    )
})
// A simple estimate is stored under a fallback subcategory; label it by its meaning instead.
const breakdownEntries = computed(() =>
  subcategoryRows.value.map(({ id, name, annualValue }) => ({
    id,
    neutral: isUnclassifiedSubcategory(id) && categorySimple.value?.subcategoryId !== id,
    name: categorySimple.value?.subcategoryId === id ? t(category.value.nameKey) : name,
    value: annualValue,
  })),
)
const expenseDefaults = computed(() => {
  return {
    itemName: '',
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

// The share of total Expenses is period-invariant; Monthly only prefixes its label.
const overviewSupportingText = computed(() =>
  [isMonthly.value ? t('expenses.overview.monthlyAmount') : '', categoryPercentage.value]
    .filter(Boolean)
    .join(' · '),
)

/**
 * Opens the category dialog, optionally in the 'simple' or 'breakdown' view, or for an explicit
 * 'add' (new subcategories on top of the plan), 'continue' (allocate the residual) or
 * 'breakdownSubcategory' (split the subcategory's Unclassified estimate into items) operation.
 */
function openConfiguration(initialView = '', operation = '', subcategoryId = '') {
  configurationView.value = initialView
  configurationOperation.value = operation
  configurationSubcategoryId.value = subcategoryId
  configurationDialog.value = true
}

function isUnclassifiedSubcategory(id) {
  return id === unclassifiedSubcategoryId(categoryId.value)
}

// List order only: the subcategory holding the category residual goes last.
const listRows = computed(() => [
  ...subcategoryRows.value.filter((row) => !categoryResidual(row)),
  ...subcategoryRows.value.filter((row) => categoryResidual(row)),
])

function isCategoryResidualItem(item) {
  return item.isUnclassified && item.unclassifiedLevel === 'category'
}

function categoryResidual(row) {
  return row.items.find(isCategoryResidualItem)
}

function canContinueBreakdown(row) {
  const residual = categoryResidual(row)
  return Boolean(!readOnly.value && residual && !residual.liabilityId)
}

function isSubcategoryResidual(item) {
  return item.isUnclassified && item.unclassifiedLevel === 'subcategory'
}

// The Unclassified of a subcategory, alone or partly broken down, keeps being consumed by new
// items; mortgage-managed estimates keep the additive Add item.
function canContinueSubcategory(row) {
  return Boolean(
    !readOnly.value && row.items.some((item) => isSubcategoryResidual(item) && !item.liabilityId),
  )
}

// Row actions modify the current model and require editing rights: read-only gets no menus.
function action(id, label, icon, group, extra = {}) {
  return { id, label, icon, group, ...extra }
}
function breakdownBlocked() {
  return breakdownScope.value ? {} : { disabled: true, caption: t('breakdown.allScopeOnly') }
}
function removalActions(item) {
  return [
    action('archive', t('common.archiveItem'), 'archive', 'removal', {
      disabled: Boolean(item.liabilityId),
    }),
    action('delete', t('common.deleteItem'), 'delete_outline', 'removal', { tone: 'negative' }),
  ]
}
function simpleActions() {
  if (readOnly.value || !categorySimple.value) return []
  return [
    action('edit', t('common.editEstimate'), 'edit', 'view'),
    action(
      'breakdown',
      t('expenses.planning.breakdown'),
      'call_split',
      'structure',
      breakdownBlocked(),
    ),
    action('archive', t('common.archiveItem'), 'archive', 'removal', {
      disabled: Boolean(categorySimple.value.liabilityId),
    }),
    action('delete', t('common.deleteCategory'), 'delete_outline', 'removal', {
      tone: 'negative',
    }),
  ]
}
function runSimpleAction(id) {
  const item = categorySimple.value
  if (id === 'edit') edit(item)
  else if (id === 'breakdown') openConfiguration('breakdown')
  else if (id === 'archive') requestLifecycle(item, 'archiveExpense')
  else if (id === 'delete') requestDelete(item)
}
function subcategoryActions(subcategory) {
  if (readOnly.value) return []
  const single = subcategory.items.length === 1 ? subcategory.items[0] : null
  const actions = []
  if (single) {
    actions.push(
      action(
        'edit',
        single.isUnclassified ? t('common.editEstimate') : t('common.editDetails'),
        'edit',
        'view',
      ),
    )
  }
  if (canContinueBreakdown(subcategory)) {
    actions.push(
      action(
        'continue',
        t('expenses.planning.continueBreakdown'),
        'call_split',
        'subcategory',
        breakdownBlocked(),
      ),
    )
  }
  if (canContinueSubcategory(subcategory)) {
    actions.push(
      action(
        'continueSubcategory',
        single
          ? t('expenses.planning.breakdownIntoItems')
          : t('expenses.planning.continueBreakdown'),
        'call_split',
        'subcategory',
        breakdownBlocked(),
      ),
    )
  }
  if (!categoryResidual(subcategory) && !(canContinueSubcategory(subcategory) && single)) {
    actions.push(action('add', t('expenses.planning.addItem'), 'add', 'subcategory'))
  }
  if (single) actions.push(...removalActions(single))
  else {
    actions.push(
      action('deleteSubcategory', t('common.deleteSubcategory'), 'delete_outline', 'subcategory', {
        tone: 'negative',
      }),
    )
  }
  return actions
}
function runSubcategoryAction(subcategory, id) {
  const single = subcategory.items.length === 1 ? subcategory.items[0] : null
  if (id === 'edit') edit(single)
  else if (id === 'continue') openConfiguration('', 'continue')
  else if (id === 'continueSubcategory')
    openConfiguration('', 'breakdownSubcategory', subcategory.id)
  else if (id === 'add') addExpense(subcategory.id)
  else if (id === 'deleteSubcategory') requestDeleteSubcategory(subcategory)
  else if (single) runItemAction(single, id)
}
function itemActions(item) {
  if (readOnly.value) return []
  return [action('edit', t('common.editDetails'), 'edit', 'view'), ...removalActions(item)]
}
function archivedActions() {
  if (readOnly.value) return []
  return [
    action('restore', t('common.restoreItem'), 'unarchive', 'structure'),
    action('delete', t('common.deleteItem'), 'delete_outline', 'removal', { tone: 'negative' }),
  ]
}
function runItemAction(item, id) {
  if (id === 'edit') edit(item)
  else if (id === 'archive') requestLifecycle(item, 'archiveExpense')
  else if (id === 'restore') requestLifecycle(item, 'restoreExpense')
  else if (id === 'delete') requestDelete(item)
}

// A simple estimate is stored with the category's i18n key as its name; never show the key.
function visibleItemName(item, fallback) {
  return item.itemName && !te(item.itemName) ? item.itemName : fallback
}

// An estimate, or an item named like its subcategory, adds nothing below the subcategory name.
function singleItemCaption(item, subcategoryName) {
  if (item.isUnclassified) return ''
  const name = visibleItemName(item, '')
  return name.toLowerCase() === subcategoryName.toLowerCase() ? '' : name
}

function itemSummary(count) {
  return t('expenses.itemSummary', {
    count,
    items: t(count === 1 ? 'expenses.itemName' : 'expenses.itemNamePlural'),
  })
}

function itemAnnualValue(item) {
  return expensePlanningAnnualAmount([item], selectedMemberId.value)
}

async function preparePage(force = false) {
  const current = ++preparationId
  preparing.value = true
  pageError.value = null
  try {
    await model.ensureLoaded(workspaceId.value, { force })
    if (current !== preparationId) return
    if (!expensesStore.setupCompleted || !category.value || !categoryConfig.value?.enabled) {
      await router.replace(expensesRoute.value)
      return
    }
  } catch (error) {
    pageError.value = error
  } finally {
    if (current === preparationId) preparing.value = false
  }
}

function addExpense(subcategoryId = null) {
  if (readOnly.value || categorySimple.value) return
  addingSubcategoryId.value = subcategoryId
  editingExpense.value = null
  expenseDialog.value = true
}
function edit(item) {
  addingSubcategoryId.value = null
  editingExpense.value = item
  expenseDialog.value = true
}
function closeExpenseDialog() {
  if (formSaving.value) return
  expenseDialog.value = false
  editingExpense.value = null
  addingSubcategoryId.value = null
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
  const deletingSimple = deletingExpense.value.entryMode === 'simple'
  const saved = await persist(() =>
    deletingSimple
      ? expensesStore.deleteCategory(workspaceId.value, categoryId.value)
      : expensesStore.deleteExpense(workspaceId.value, deletingExpense.value.id),
  )
  formSaving.value = false
  if (saved) {
    deleteDialog.value = false
    deletingExpense.value = null
    closeExpenseDialog()
    if (deletingSimple) await router.replace(expensesRoute.value)
  }
}
function requestDeleteSubcategory(subcategory) {
  if (readOnly.value) return
  deletingSubcategory.value = subcategory
  deleteSubcategoryDialog.value = true
}
async function deleteSubcategory() {
  if (!deletingSubcategory.value || formSaving.value) return
  formSaving.value = true
  const saved = await persist(() =>
    expensesStore.deleteSubcategory(
      workspaceId.value,
      categoryId.value,
      deletingSubcategory.value.id,
    ),
  )
  formSaving.value = false
  if (saved) {
    deleteSubcategoryDialog.value = false
    deletingSubcategory.value = null
  }
}
function cancelDeleteExpense() {
  deleteDialog.value = false
}

async function persist(operation) {
  try {
    await operation()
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

// A link from another item's Settings opens this item's form.
useEditFromQuery({ items: allExpenses, open: edit })
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.expense-category-page {
  @include financial-page;
}

.category-shell {
  @include financial-shell;
}

@include financial-context-actions;

// Planning rows (subcategories, expansion headers rendered by QExpansionItem, items and
// archived) share one grid so amounts, menus and the chevron align across the list.
// Columns follow the DOM order: copy, chevron, amount, menu (button plus its q-ml-sm gap).
.expense-plan :deep(.expense-plan__row) {
  grid-template-columns:
    minmax(0, 1fr) var(--space-6) auto
    calc(var(--button-height-sm) + var(--space-2));
}

.expense-plan :deep(.expense-plan__archived) {
  --financial-list-item-accent: var(--color-copy);
}

.expense-plan__menu {
  display: flex;
  justify-content: center;
}

// The shared menu button pulls into the row edge; here the chevron column follows it.
.expense-plan__menu .financial-list__menu {
  margin-right: 0;
}
</style>
