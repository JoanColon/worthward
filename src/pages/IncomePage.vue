<template>
  <q-page class="income-page">
    <main class="income-shell">
      <div v-if="pageLoading" class="app-page-state">
        <q-spinner color="primary" size="2rem" /><span>{{ t('income.loading') }}</span>
      </div>
      <section v-else-if="incomeStore.error || model.hasError.value" class="app-page-state">
        <q-icon name="cloud_off" size="2rem" />
        <h1>{{ t('income.errors.loadTitle') }}</h1>
        <p>{{ t('income.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="loadPage(true)"
        />
      </section>
      <IncomeCategorySetup
        v-else-if="!incomeStore.setupCompleted"
        :saving="saving"
        @save="completeSetup"
      />
      <template v-else>
        <AppPageHeader
          :title="t('income.title')"
          :back-label="t('navigation.backToWorkspaceHome')"
          :back-to="workspaceHomeRoute"
        />
        <FinancialOverviewCard
          tone="income"
          icon="payments"
          :label="t('income.totalIncome')"
          :formatted-total="formatCurrency(amount(total))"
          :supporting-text="isMonthly ? t('income.overview.monthlyAverage') : ''"
          :metrics="overviewMetrics"
          :chart-title="t('income.overview.breakdownTitle')"
          :total-label="t('dashboard.year')"
          :empty-label="t('income.overview.breakdownEmpty')"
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
          class="financial-list financial-list--income"
          aria-labelledby="income-categories-title"
        >
          <h2 id="income-categories-title" class="app-card-title financial-list__title">
            {{ t('income.overview.categoriesTitle') }}
          </h2>
          <div class="financial-list__heading" aria-hidden="true">
            <span>{{ t('income.overview.category') }}</span>
            <span>{{ amountHeading }}</span>
          </div>
          <div class="financial-list__rows">
            <div
              v-for="category in enabledCategories"
              :key="category.id"
              class="financial-list__row"
              :style="{ '--financial-list-item-accent': categoryColor(category.id) }"
              role="link"
              tabindex="0"
              @click="openCategoryOrItem(category.id)"
              @keydown.enter.self="openCategoryOrItem(category.id)"
              @keydown.space.self.prevent="openCategoryOrItem(category.id)"
            >
              <div class="financial-list__main">
                <span class="financial-list__icon"><q-icon :name="category.icon" /></span>
                <span class="financial-list__copy">
                  <strong>{{ t(category.nameKey) }}</strong>
                  <small>{{ categoryStatus(category.id) }}</small>
                </span>
              </div>
              <SimpleValueEditor
                :value="categoryAnnualValue(category.id)"
                :formatted-value="formatCurrency(amount(categoryAnnualValue(category.id)))"
                :saving="isCategorySaving(category.id)"
                :disabled="readOnly || !canQuickEdit(category.id)"
                :aria-label="
                  t('income.quickEdit.editLabel', {
                    category: t(category.nameKey),
                    value: formatCurrency(categoryAnnualValue(category.id)),
                  })
                "
                :title="t('income.quickEdit.title', { category: t(category.nameKey) })"
                :input-label="t('income.quickEdit.inputLabel')"
                :input-suffix="`/ ${t('dashboard.year')}`"
                :invalid-message="t('income.quickEdit.invalid')"
                @click="handleValueClick($event, category.id)"
                @save="saveSimpleIncome(category, $event)"
              />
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
                    <q-item
                      v-if="simpleIncome(category.id) && !readOnly"
                      clickable
                      v-close-popup
                      @click="openCategoryOrItem(category.id)"
                    >
                      <q-item-section avatar><q-icon name="edit" /></q-item-section>
                      <q-item-section>{{ t('income.form.editTitle') }}</q-item-section>
                    </q-item>
                    <q-item
                      v-if="simpleIncome(category.id)"
                      clickable
                      v-close-popup
                      :disable="breakdown.status(simpleIncome(category.id)) !== 'ready'"
                      @click="beginBreakdown(category.id)"
                    >
                      <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                      <q-item-section>{{ t('income.breakdown.action') }}</q-item-section>
                    </q-item>
                    <q-item v-else clickable v-close-popup @click="openCategory(category.id)">
                      <q-item-section avatar><q-icon name="visibility" /></q-item-section>
                      <q-item-section>{{ t('income.overview.viewDetails') }}</q-item-section>
                    </q-item>
                    <q-item
                      v-if="!readOnly"
                      clickable
                      v-close-popup
                      class="text-negative"
                      @click="requestCategoryDelete(category)"
                    >
                      <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
                      <q-item-section>{{ t('common.delete') }}</q-item-section>
                    </q-item>
                  </q-list>
                </q-menu>
              </q-btn>
            </div>
          </div>

          <button
            v-if="!readOnly"
            type="button"
            class="financial-list__add"
            @click="editingCategories = true"
          >
            <q-icon name="add" /><span>{{ t('common.manageCategories') }}</span>
          </button>
        </section>
      </template>
    </main>

    <q-dialog v-model="editingCategories" :maximized="$q.screen.lt.sm"
      ><q-card class="category-dialog"
        ><q-btn
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="t('common.cancel')"
          @click="editingCategories = false" /><IncomeCategorySetup
          edit-mode
          :initial-selected="incomeStore.enabledCategories"
          :saving="saving"
          @save="requestCategorySave"
          @cancel="editingCategories = false" /></q-card
    ></q-dialog>
    <q-dialog v-model="itemDialog" persistent :maximized="$q.screen.lt.sm">
      <IncomeForm
        v-if="editingCategory && editingItem"
        :category="editingCategory"
        :income="editingItem"
        :members="members"
        :saving="saving"
        :workspace-entitlement="workspace?.entitlement"
        @save="saveItem"
        @cancel="closeItemDialog"
        @delete="deleteFromItemDialog"
      />
    </q-dialog>
    <IncomeBreakdownDialog
      v-if="breakdownCategory"
      v-model="breakdown.open.value"
      :category="breakdownCategory"
      :source="breakdown.source.value"
      :members="members"
      :workspace-entitlement="workspace?.entitlement"
      :saving="breakdown.saving.value"
      @save="breakdown.submit"
    />
    <AppConfirmDialog
      v-model="confirmDisable"
      :title="t('income.setup.disableTitle')"
      :message="t('income.setup.disableDescription')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('income.setup.disableAction')"
      @confirm="savePendingCategories"
    />
    <AppConfirmDialog
      v-model="confirmCategoryDelete"
      :title="t('income.deleteCategory.title')"
      :message="
        t('income.deleteCategory.description', {
          name: deletingCategory ? t(deletingCategory.nameKey) : '',
        })
      "
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      :loading="saving"
      @confirm="deleteCategory"
    />
  </q-page>
</template>

<script setup>
import IncomeForm from '@/components/income/IncomeForm.vue'
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import SimpleValueEditor from '@/components/financial/SimpleValueEditor.vue'
import FinancialOverviewCard from '@/components/financial/FinancialOverviewCard.vue'
import IncomeBreakdownDialog from '@/components/income/IncomeBreakdownDialog.vue'
import IncomeCategorySetup from '@/components/income/IncomeCategorySetup.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { incomeCategories } from '@/config/income-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { financialCategoryColor } from '@/config/chart-theme'
import { useFlowPeriod } from '@/composables/useFlowPeriod'
import { useItemBreakdown } from '@/composables/useItemBreakdown'
import { positiveCompositionShares } from '@/utils/flow-period'
import {
  financialYearFlowCategoryValue,
  financialYearFlowValue,
} from '../../functions/shared/positions/annual-projection.js'
import { simpleCategoryItem } from '../../functions/shared/core/breakdown.js'
import { calculateIncomeOverviewMetrics } from '../../functions/shared/positions/overview-metrics.js'
import { simpleIncomeCalculation } from '../../functions/shared/income/simple-estimate.js'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useIncomeStore } from '@/stores/income-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const incomeStore = useIncomeStore()
const model = useFinancialModel()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const saving = ref(false)
const loadingItems = ref(false)
const savingCategoryIds = ref(new Set())
const editingCategories = ref(false)
const confirmDisable = ref(false)
const confirmCategoryDelete = ref(false)
const deletingCategory = ref(null)
const pendingSelection = ref(null)
const breakdownCategory = ref(null)
const itemDialog = ref(false)
const editingItem = ref(null)
const { period, isMonthly, periodOptions, amount } = useFlowPeriod()
const amountHeading = computed(() =>
  isMonthly.value ? t('income.overview.monthlyAverage') : t('income.overview.annualAmount'),
)
const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const workspaceHomeRoute = computed(() => ({
  name: 'workspace-dashboard',
  params: { workspaceId: workspaceId.value },
}))
const workspace = computed(
  () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map((member) => member.id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
const financialYear = computed(() => model.plan.value)
const enabledCategories = computed(() =>
  incomeCategories
    .filter((category) => incomeStore.enabledCategories.includes(category.id))
    .sort((left, right) => categoryAnnualValue(right.id) - categoryAnnualValue(left.id)),
)
const pageLoading = computed(
  () => loadingItems.value || incomeStore.loading || model.isPending.value,
)
const total = computed(() =>
  financialYearFlowValue(financialYear.value, 'income', selectedMemberId.value),
)
const overviewMetrics = computed(() => {
  const metrics = calculateIncomeOverviewMetrics(financialYear.value, selectedMemberId.value)
  return [
    {
      label: t('income.availableIncome'),
      value: formatCurrency(amount(metrics.available)),
      help: t('income.availableIncomeDescription'),
    },
    {
      label: t('income.reinvestedIncome'),
      value: formatCurrency(amount(metrics.reinvested)),
    },
  ]
})
// Shares are period-invariant: they are computed from annual values.
const breakdownEntries = computed(() =>
  positiveCompositionShares(
    enabledCategories.value.map((category) => ({
      id: category.id,
      name: t(category.nameKey),
      value: categoryAnnualValue(category.id),
      color: categoryColor(category.id),
    })),
  ),
)

function categoryColor(categoryId) {
  return financialCategoryColor('income', categoryId)
}
watch(workspaceId, () => loadPage(), { immediate: true })

async function loadPage(force = false) {
  loadingItems.value = true
  try {
    await model.ensureLoaded(workspaceId.value, { force })
  } finally {
    loadingItems.value = false
  }
}

async function completeSetup(selected) {
  await persist(() => incomeStore.completeSetup(workspaceId.value, selected))
}
function requestCategorySave(selected) {
  const removedWithData = incomeStore.enabledCategories.some(
    (id) => !selected.includes(id) && categoryHasData(id),
  )
  if (removedWithData) {
    pendingSelection.value = selected
    confirmDisable.value = true
  } else saveCategorySelection(selected)
}
async function savePendingCategories() {
  confirmDisable.value = false
  await saveCategorySelection(pendingSelection.value)
  pendingSelection.value = null
}
async function saveCategorySelection(selected) {
  const saved = await persist(() => incomeStore.saveCategorySelection(workspaceId.value, selected))
  if (saved) editingCategories.value = false
}
function requestCategoryDelete(category) {
  deletingCategory.value = category
  confirmCategoryDelete.value = true
}
async function deleteCategory() {
  if (!deletingCategory.value || saving.value) return
  const saved = await persist(() =>
    incomeStore.deleteCategory(workspaceId.value, deletingCategory.value.id),
  )
  if (saved) {
    confirmCategoryDelete.value = false
    deletingCategory.value = null
  }
}
function categoryHasData(id) {
  return categoryAnnualValue(id) > 0
}
function categoryStatus(id) {
  if (simpleIncome(id)) return t('income.simpleTotal')
  const subcategories =
    financialYear.value?.months?.['01']?.income?.categories?.[id]?.subcategories || {}
  const count = Object.values(subcategories).reduce(
    (total, subcategory) => total + Object.keys(subcategory.items || {}).length,
    0,
  )
  return t('income.itemCount', { count })
}
function categoryItems(id) {
  return incomeStore.itemsForCategory(id)
}
function simpleIncome(id) {
  return simpleCategoryItem(categoryItems(id))
}
function canQuickEdit(id) {
  const editableScope = selectedMemberId.value === 'all' || memberIds.value.length === 1
  return editableScope && Boolean(simpleIncome(id))
}
function isCategorySaving(id) {
  return savingCategoryIds.value.has(id)
}
// Quick edit always captures the annual amount: the display period never changes
// the entry frequency.
async function saveSimpleIncome(category, annualValue) {
  if (isCategorySaving(category.id) || !canQuickEdit(category.id)) return

  const existing = simpleIncome(category.id)
  const payload = {
    ...existing,
    calculation: simpleIncomeCalculation(category.calculationModes[0], annualValue),
  }

  savingCategoryIds.value = new Set(savingCategoryIds.value).add(category.id)
  try {
    await incomeStore.editIncome(workspaceId.value, existing.id, payload, memberIds.value)
  } catch {
    $q.notify({ type: 'negative', message: t('income.errors.save'), position: 'top' })
  } finally {
    const next = new Set(savingCategoryIds.value)
    next.delete(category.id)
    savingCategoryIds.value = next
  }
}
// Breakdown is an explicit operation on the simple estimate, only with every member in scope.
const breakdown = useItemBreakdown({
  section: 'income',
  readOnly,
  selectedMemberId,
  memberIds,
  baseline: (sourceId) => incomeStore.breakdownBaseline(sourceId),
  save: (sourceId, items, expected) =>
    incomeStore.breakdownIncome(workspaceId.value, sourceId, items, expected),
  savedMessage: () => t('income.breakdown.saved'),
  errorMessage: () => t('income.errors.save'),
})
function beginBreakdown(id) {
  const source = simpleIncome(id)
  if (breakdown.status(source) !== 'ready') return
  breakdownCategory.value = incomeCategories.find((category) => category.id === id)
  breakdown.begin(source)
}
function handleValueClick(event, categoryId) {
  if (canQuickEdit(categoryId)) event.stopPropagation()
}
function categoryAnnualValue(id) {
  return financialYearFlowCategoryValue(financialYear.value, 'income', id, selectedMemberId.value)
}
function openCategory(id) {
  router.push({ name: 'income-category', params: { workspaceId: workspaceId.value, category: id } })
}
const editingCategory = computed(() =>
  editingItem.value ? incomeCategories.find(({ id }) => id === editingItem.value.categoryId) : null,
)

// Like Expenses: a Simple total opens its form here; a Detailed category opens L2.
function openCategoryOrItem(id) {
  const item = simpleIncome(id)
  if (item && !readOnly.value) {
    editingItem.value = item
    itemDialog.value = true
  } else openCategory(id)
}

function closeItemDialog() {
  if (saving.value) return
  itemDialog.value = false
  editingItem.value = null
}

async function saveItem(payload) {
  if (!editingItem.value) return
  const saved = await persist(() =>
    incomeStore.editIncome(
      workspaceId.value,
      editingItem.value.id,
      { ...payload, entryMode: 'simple' },
      memberIds.value,
    ),
  )
  if (saved) closeItemDialog()
}

function deleteFromItemDialog() {
  const category = editingCategory.value
  itemDialog.value = false
  editingItem.value = null
  requestCategoryDelete(category)
}

async function persist(action) {
  saving.value = true
  try {
    await action()
    return true
  } catch {
    $q.notify({ type: 'negative', message: t('income.errors.save'), position: 'top' })
    return false
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.income-page {
  @include financial-page;
}

.income-shell {
  @include financial-shell(wide);
}

.category-dialog {
  @include financial-category-dialog-card;
}
</style>
