<template>
  <q-page class="expense-category-page">
    <main class="category-shell">
      <div v-if="pageLoading" class="loading-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('expenses.loading') }}</span>
      </div>
      <section
        v-else-if="
          pageError || expensesStore.error || (categoryId === 'housing' && liabilitiesStore.error)
        "
        class="error-state"
      >
        <q-icon name="cloud_off" />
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
          :title="t(category.nameKey)"
          :back-label="t('expenses.backToExpenses')"
          :back-to="expensesRoute"
        >
          <template #actions>
            <nav class="context-actions" :aria-label="t('expenses.overview.tools')">
              <router-link :to="trackerRoute">
                <q-icon name="receipt_long" />
                <strong>{{ t('expenses.overview.tracker') }}</strong>
              </router-link>
            </nav>
          </template>
        </AppPageHeader>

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

          <div v-if="categorySimple" class="expense-plan__group">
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
                  <strong>{{ t('expenses.categoryDetail.simpleEstimate') }}</strong>
                  <small>{{ t('expenses.simpleTotal') }}</small>
                </span>
              </div>
              <span aria-hidden="true" />
              <span class="financial-list__amount">
                <strong>{{ formatCurrency(amount(itemAnnualValue(categorySimple))) }}</strong>
              </span>
              <span class="expense-plan__menu" @click.stop @keyup.stop>
                <q-btn
                  flat
                  round
                  dense
                  icon="more_vert"
                  class="financial-list__menu q-ml-sm"
                  :aria-label="
                    t('common.moreActions', { name: t('expenses.categoryDetail.simpleEstimate') })
                  "
                >
                  <q-menu>
                    <q-list dense>
                      <q-item clickable v-close-popup @click="edit(categorySimple)">
                        <q-item-section avatar><q-icon name="edit" /></q-item-section>
                        <q-item-section>{{
                          t('expenses.categoryDetail.editEstimate')
                        }}</q-item-section>
                      </q-item>
                    </q-list>
                  </q-menu>
                </q-btn>
              </span>
            </div>
          </div>

          <template v-else>
            <div v-for="subcategory in listRows" :key="subcategory.id" class="expense-plan__group">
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
                  <q-btn
                    v-if="hasRowMenu(subcategory)"
                    flat
                    round
                    dense
                    icon="more_vert"
                    class="financial-list__menu q-ml-sm"
                    :aria-label="t('common.moreActions', { name: subcategory.name })"
                  >
                    <q-menu>
                      <q-list dense>
                        <q-item
                          v-if="!readOnly"
                          clickable
                          v-close-popup
                          @click="edit(subcategory.items[0])"
                        >
                          <q-item-section avatar><q-icon name="edit" /></q-item-section>
                          <q-item-section>{{
                            t('expenses.categoryDetail.editEstimate')
                          }}</q-item-section>
                        </q-item>
                        <q-item
                          v-if="canContinueBreakdown(subcategory)"
                          clickable
                          v-close-popup
                          @click="openConfiguration('', 'continue')"
                        >
                          <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                          <q-item-section>{{
                            t('expenses.planning.continueBreakdown')
                          }}</q-item-section>
                        </q-item>
                        <q-item
                          v-if="canContinueSubcategory(subcategory)"
                          clickable
                          v-close-popup
                          @click="openConfiguration('', 'breakdownSubcategory', subcategory.id)"
                        >
                          <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                          <q-item-section>{{
                            t('expenses.planning.continueBreakdown')
                          }}</q-item-section>
                        </q-item>
                        <q-item
                          v-if="canBreakDownGeneric(subcategory)"
                          clickable
                          v-close-popup
                          @click="openConfiguration('', 'breakdownSubcategory', subcategory.id)"
                        >
                          <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                          <q-item-section>{{
                            t('expenses.planning.breakdownIntoItems')
                          }}</q-item-section>
                        </q-item>
                        <q-item
                          v-else-if="!readOnly && !categoryResidual(subcategory)"
                          clickable
                          v-close-popup
                          @click="addExpense(subcategory.id)"
                        >
                          <q-item-section avatar><q-icon name="add" /></q-item-section>
                          <q-item-section>{{ t('expenses.planning.addItem') }}</q-item-section>
                        </q-item>
                        <q-item
                          v-if="subcategory.trackingEligible"
                          clickable
                          v-close-popup
                          :disable="readOnly"
                          @click="openTracking(subcategory.id)"
                        >
                          <q-item-section avatar><q-icon name="tune" /></q-item-section>
                          <q-item-section>{{ t('expenseTracker.manage.title') }}</q-item-section>
                        </q-item>
                      </q-list>
                    </q-menu>
                  </q-btn>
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
                    class="expense-plan__chevron"
                    :class="{ 'expense-plan__chevron--open': expanded }"
                  />
                  <span class="financial-list__amount">
                    <strong>{{ formatCurrency(amount(subcategory.annualValue)) }}</strong>
                  </span>
                  <span class="expense-plan__menu" @click.stop @keyup.stop>
                    <q-btn
                      v-if="hasRowMenu(subcategory)"
                      flat
                      round
                      dense
                      icon="more_vert"
                      class="financial-list__menu q-ml-sm"
                      :aria-label="t('common.moreActions', { name: subcategory.name })"
                    >
                      <q-menu>
                        <q-list dense>
                          <q-item
                            v-if="canContinueBreakdown(subcategory)"
                            clickable
                            v-close-popup
                            @click="openConfiguration('', 'continue')"
                          >
                            <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                            <q-item-section>{{
                              t('expenses.planning.continueBreakdown')
                            }}</q-item-section>
                          </q-item>
                          <q-item
                            v-if="canContinueSubcategory(subcategory)"
                            clickable
                            v-close-popup
                            @click="openConfiguration('', 'breakdownSubcategory', subcategory.id)"
                          >
                            <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                            <q-item-section>{{
                              t('expenses.planning.continueBreakdown')
                            }}</q-item-section>
                          </q-item>
                          <q-item
                            v-if="subcategory.trackingEligible"
                            clickable
                            v-close-popup
                            :disable="readOnly"
                            @click="openTracking(subcategory.id)"
                          >
                            <q-item-section avatar><q-icon name="tune" /></q-item-section>
                            <q-item-section>{{ t('expenseTracker.manage.title') }}</q-item-section>
                          </q-item>
                          <q-item
                            v-if="!readOnly"
                            clickable
                            v-close-popup
                            @click="addExpense(subcategory.id)"
                          >
                            <q-item-section avatar><q-icon name="add" /></q-item-section>
                            <q-item-section>{{ t('expenses.planning.addItem') }}</q-item-section>
                          </q-item>
                        </q-list>
                      </q-menu>
                    </q-btn>
                  </span>
                </template>
                <div
                  v-for="item in subcategory.items"
                  :key="item.id"
                  class="financial-list__row expense-plan__row expense-plan__item"
                  role="button"
                  tabindex="0"
                  @click="edit(item)"
                  @keydown.enter.self="edit(item)"
                  @keydown.space.self.prevent="edit(item)"
                >
                  <span class="financial-list__copy">
                    <strong>{{ visibleItemName(item, subcategory.name) }}</strong>
                    <small v-if="item.isRemainingEstimate">{{
                      t('expenses.planning.remaining')
                    }}</small>
                  </span>
                  <span aria-hidden="true" />
                  <span class="financial-list__amount">
                    <strong>{{ formatCurrency(amount(itemAnnualValue(item))) }}</strong>
                  </span>
                </div>
              </q-expansion-item>
            </div>
          </template>

          <div v-if="archivedExpenses.length" class="expense-plan__group">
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
                  class="expense-plan__chevron"
                  :class="{ 'expense-plan__chevron--open': expanded }"
                />
              </template>
              <div
                v-for="item in archivedExpenses"
                :key="item.id"
                class="financial-list__row expense-plan__row expense-plan__item"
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
                <q-btn
                  v-if="!readOnly"
                  flat
                  dense
                  no-caps
                  color="primary"
                  :label="t('expenses.planning.restore')"
                  @click.stop="requestLifecycle(item, 'restoreExpense')"
                  @keydown.stop
                />
              </div>
            </q-expansion-item>
          </div>

          <button
            v-if="categorySimple && !readOnly"
            type="button"
            class="financial-list__add"
            @click="openConfiguration('breakdown')"
          >
            <q-icon name="call_split" /><span>{{ t('expenses.planning.breakdown') }}</span>
          </button>
          <button
            v-else-if="
              !categorySimple &&
              !readOnly &&
              availableSubcategories.length &&
              !allExpenses.some((item) => item.entryMode === 'simple')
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
      :financial-year="financialYear"
      :mortgages="availableMortgages"
      :read-only="readOnly"
      :initial-view="configurationView"
      :operation="configurationOperation"
      :subcategory-id="configurationSubcategoryId"
      @saved="refreshConfiguredCategory"
    />

    <q-dialog v-model="expenseDialog" persistent>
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
        @archive="requestLifecycle(editingExpense, 'archiveExpense')"
        @restore="requestLifecycle(editingExpense, 'restoreExpense')"
        @save="saveExpense"
        @cancel="closeExpenseDialog"
        @delete="requestDelete(editingExpense)"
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
    <ExpenseTrackingManager
      v-if="manageTracking"
      v-model="manageTracking"
      :workspace-id="workspaceId"
      :members="members"
      :initial-subcategory-id="trackingSubcategory"
    />
  </q-page>
</template>

<script setup>
import ExpenseTrackingManager from '@/components/expenses/ExpenseTrackingManager.vue'
import ExpenseCategoryDialog from '@/components/expenses/ExpenseCategoryDialog.vue'
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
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
  expensePlanningAnnualAmount,
  isExhaustedRemainingEstimate,
} from '../../functions/shared/expenses/planning.js'
import { CALENDAR_MONTH_IDS } from '../../functions/shared/core/calendar-months.js'
import { calculateAnnualExpenseScheduleAmount } from '../../functions/shared/expenses/calculations.js'
import { financialCategoryColor } from '@/config/chart-theme'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { useFlowPeriod } from '@/composables/useFlowPeriod'

const $q = useQuasar()
const { t, te, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const expensesStore = useExpensesStore()
const trackingStore = useExpenseTrackingStore()
const financialYearsStore = useFinancialYearsStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const liabilitiesStore = useLiabilitiesStore()
const { period, isMonthly, periodOptions, amount } = useFlowPeriod()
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
const formSaving = ref(false)
const addingSubcategoryId = ref(null)
const addingGeneral = ref(false)
const lifecycleDialog = ref(false)
const lifecycleItem = ref(null)
const lifecycleOperation = ref('archiveExpense')
const manageTracking = ref(false)
const trackingSubcategory = ref('')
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
const categoryColor = computed(() => financialCategoryColor('expenses', categoryId.value))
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
// A simple estimate is stored under a fallback subcategory; label it by its meaning instead.
const breakdownEntries = computed(() =>
  subcategoryRows.value.map(({ id, name, annualValue }) => ({
    id,
    name:
      categorySimple.value?.subcategoryId === id
        ? t('expenses.categoryDetail.simpleEstimate')
        : name,
    value: annualValue,
  })),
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

// The share of total Expenses is period-invariant; Monthly only prefixes its label.
const overviewSupportingText = computed(() =>
  [isMonthly.value ? t('expenses.overview.monthlyAmount') : '', categoryPercentage.value]
    .filter(Boolean)
    .join(' · '),
)

/**
 * Opens the category dialog, optionally in the 'simple' or 'breakdown' view, or for an explicit
 * 'add' (new subcategories on top of the plan), 'continue' (allocate the residual) or
 * 'breakdownSubcategory' (split the subcategory's General estimate into items) operation.
 */
function openConfiguration(initialView = '', operation = '', subcategoryId = '') {
  configurationView.value = initialView
  configurationOperation.value = operation
  configurationSubcategoryId.value = subcategoryId
  configurationDialog.value = true
}

// List order only: the subcategory holding the category residual goes last.
// breakdownEntries keeps subcategoryRows' value order for the chart.
const listRows = computed(() => [
  ...subcategoryRows.value.filter((row) => !categoryResidual(row)),
  ...subcategoryRows.value.filter((row) => categoryResidual(row)),
])

function isCategoryResidualItem(item) {
  return item.isRemainingEstimate && (item.remainingEstimateLevel || 'category') === 'category'
}

function categoryResidual(row) {
  return row.items.find(isCategoryResidualItem)
}

function canContinueBreakdown(row) {
  const residual = categoryResidual(row)
  return Boolean(!readOnly.value && residual && !residual.liabilityId)
}

// A single active General item is a generic estimate, whatever its amount; a named item is not.
function genericEstimate(row) {
  const [only] = row.items
  return row.items.length === 1 &&
    !only.isRemainingEstimate &&
    only.itemName?.toLowerCase() === 'general'
    ? only
    : null
}

// Mortgage-managed estimates cannot be broken down; they keep the additive Add item.
function canBreakDownGeneric(row) {
  const generic = genericEstimate(row)
  return Boolean(!readOnly.value && generic && !generic.liabilityId)
}

// A General already partly broken down: new items keep consuming it (mortgages excluded).
function canContinueSubcategory(row) {
  return Boolean(
    !readOnly.value &&
    row.items.some(
      (item) =>
        item.isRemainingEstimate &&
        item.remainingEstimateLevel === 'subcategory' &&
        !item.liabilityId,
    ),
  )
}

// Every row action except Manage tracking requires editing rights.
function hasRowMenu(row) {
  return !readOnly.value || row.trackingEligible
}

// Generic estimates are stored with the category's i18n key as their name; never show the key.
function visibleItemName(item, fallback) {
  return item.itemName && !te(item.itemName) ? item.itemName : fallback
}

// A single generic item, or one named like its subcategory, adds nothing below the subcategory
// name; a residual says what it is.
function singleItemCaption(item, subcategoryName) {
  if (item.isRemainingEstimate) return t('expenses.planning.remaining')
  const name = visibleItemName(item, '')
  return ['general', subcategoryName.toLowerCase()].includes(name.toLowerCase()) ? '' : name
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
  if (formSaving.value) return
  expenseDialog.value = false
  editingExpense.value = null
  addingSubcategoryId.value = null
}
async function refreshConfiguredCategory() {
  await financialYearsStore.load(workspaceId.value, currentYear, true)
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

function openTracking(subcategoryId) {
  trackingSubcategory.value = subcategoryId
  manageTracking.value = true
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

.expense-category-page {
  @include financial-page;
}

.category-shell {
  @include financial-shell(wide);
}

@include financial-page-states;

@include financial-context-actions;

// Planning rows (subcategories, expansion headers rendered by QExpansionItem, items and
// archived) share one grid so amounts, menus and the chevron align across the list.
// Columns follow the DOM order: copy, chevron, amount, menu (button plus its q-ml-sm gap).
.expense-plan :deep(.expense-plan__row) {
  grid-template-columns:
    minmax(0, 1fr) var(--space-6) auto
    calc(var(--button-height-sm) + var(--space-2));
}

// QItem's hover/focus helper would tint the shared row a second time.
.expense-plan :deep(.q-focus-helper) {
  display: none;
}

.expense-plan :deep(.expense-plan__archived) {
  --financial-list-item-accent: var(--color-copy);
}

// Groups hold a row and, optionally, its expansion: the divider moves to the group, which
// already sits inside the list padding.
.expense-plan__group {
  position: relative;
}

.expense-plan__group + .expense-plan__group::before {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  z-index: 1;
  border-top: 1px solid var(--color-line);
  content: '';
}

.expense-plan__menu {
  display: flex;
  justify-content: center;
}

// The shared menu button pulls into the row edge; here the chevron column follows it.
.expense-plan__menu .financial-list__menu {
  margin-right: 0;
}

.expense-plan__chevron {
  justify-self: center;
  color: var(--color-copy);
  font-size: 1.25rem;
  transition: transform 150ms ease;
}

.expense-plan__chevron--open {
  transform: rotate(180deg);
}

// Items sit below their subcategory, aligned with its copy column.
.expense-plan .expense-plan__item {
  min-height: var(--touch-target-min);
  padding-block: var(--space-2);
  padding-left: calc(
    var(--financial-list-padding) + var(--financial-list-icon-size) + var(--space-3)
  );
}

.expense-plan .expense-plan__item::before {
  position: absolute;
  top: 0;
  right: var(--financial-list-padding);
  left: calc(var(--financial-list-padding) + var(--financial-list-icon-size) + var(--space-3));
  border-top: 1px solid var(--color-line);
  content: '';
}
</style>
