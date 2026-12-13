<template>
  <q-page class="liabilities-page">
    <main class="liabilities-shell">
      <div
        v-if="liabilitiesStore.loading || loadingMetrics || model.isPending.value"
        class="loading-state"
      >
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('liabilities.loading') }}</span>
      </div>

      <section v-else-if="liabilitiesStore.error || model.hasError.value" class="error-state">
        <q-icon name="cloud_off" />
        <h1>{{ t('liabilities.errors.loadTitle') }}</h1>
        <p>{{ t('liabilities.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="loadLiabilities(workspaceId, true)"
        />
      </section>

      <PositionCategorySetup
        v-else-if="!liabilitiesStore.setupCompleted"
        :categories="liabilityCategories"
        translation-namespace="liabilities"
        variant="liabilities"
        :saving="saving"
        @save="completeSetup"
      />

      <template v-else>
        <AppPageHeader
          :title="t('liabilities.title')"
          :back-label="t('navigation.backToWorkspaceHome')"
          :back-to="workspaceHomeRoute"
        />

        <FinancialOverviewCard
          tone="liabilities"
          icon="credit_card"
          :label="t('liabilities.totalLiabilities')"
          :formatted-total="formatCurrency(total)"
          :metrics="overviewMetrics"
          :chart-title="t('liabilities.overview.breakdownTitle')"
          :total-label="t('liabilities.overview.currentBalance')"
          :empty-label="t('liabilities.overview.breakdownEmpty')"
          :entries="breakdownEntries"
        />

        <section
          class="financial-list financial-list--liabilities"
          aria-labelledby="liability-categories-title"
        >
          <h2 id="liability-categories-title" class="app-card-title financial-list__title">
            {{ t('liabilities.overview.categoriesTitle') }}
          </h2>
          <div class="financial-list__heading" aria-hidden="true">
            <span>{{ t('liabilities.overview.category') }}</span>
            <span>{{ t('liabilities.overview.currentBalance') }}</span>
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
                :value="estimate.estimateValue(category.id)"
                :formatted-value="categoryValue(category.id)"
                :saving="estimate.isSaving(category.id)"
                :disabled="!estimate.canEdit(category.id)"
                :title="t('liabilities.quickEdit.title')"
                :input-label="t('liabilities.form.totalBalance')"
                @click="handleValueClick($event, category.id)"
                @save="estimate.saveValue(category.id, $event)"
              />

              <q-btn
                flat
                round
                dense
                icon="more_vert"
                class="financial-list__menu"
                :aria-label="t('liabilities.moreActions', { name: t(category.nameKey) })"
                @click.stop
              >
                <q-menu anchor="bottom right" self="top right">
                  <q-list dense class="category-menu">
                    <q-item
                      v-if="estimate.simpleItem(category.id) && !readOnly"
                      clickable
                      v-close-popup
                      @click="openCategoryOrItem(category.id)"
                    >
                      <q-item-section avatar><q-icon name="edit" /></q-item-section>
                      <q-item-section>{{ t('liabilities.form.editTitle') }}</q-item-section>
                    </q-item>
                    <q-item
                      v-if="estimate.simpleItem(category.id)"
                      clickable
                      v-close-popup
                      :disable="breakdown.status(estimate.simpleItem(category.id)) !== 'ready'"
                      @click="beginBreakdown(category.id)"
                    >
                      <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                      <q-item-section>{{ t('liabilities.breakdown.action') }}</q-item-section>
                    </q-item>
                    <q-item v-else clickable v-close-popup @click="openCategory(category.id)">
                      <q-item-section avatar><q-icon name="visibility" /></q-item-section>
                      <q-item-section>{{ t('liabilities.overview.viewDetails') }}</q-item-section>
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

    <q-dialog v-model="editingCategories" :maximized="$q.screen.lt.sm">
      <q-card class="category-dialog">
        <q-btn
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="t('common.cancel')"
          @click="editingCategories = false"
        />
        <PositionCategorySetup
          edit-mode
          :categories="liabilityCategories"
          translation-namespace="liabilities"
          variant="liabilities"
          :initial-selected="liabilitiesStore.enabledCategories"
          :saving="saving"
          @save="requestCategorySave"
          @cancel="editingCategories = false"
        />
      </q-card>
    </q-dialog>

    <AppConfirmDialog
      v-model="confirmDisable"
      :title="t('liabilities.setup.disableTitle')"
      :message="t('liabilities.setup.disableDescription')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('liabilities.setup.disableAction')"
      @confirm="savePendingCategories"
    />

    <AppConfirmDialog
      v-model="confirmCategoryDelete"
      :title="t('liabilities.deleteCategory.title')"
      :message="
        t('liabilities.deleteCategory.description', {
          name: deletingCategory ? t(deletingCategory.nameKey) : '',
        })
      "
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      :loading="saving"
      @confirm="deleteCategory"
    />

    <q-dialog v-model="itemDialog" persistent :maximized="$q.screen.lt.sm">
      <LiabilityForm
        v-if="editingCategory && editingItem"
        :category="editingCategory"
        :liability="editingItem"
        :members="members"
        :saving="saving"
        :workspace-entitlement="workspace?.entitlement"
        @save="saveItem"
        @cancel="closeItemDialog"
        @delete="deleteFromItemDialog"
      />
    </q-dialog>
    <PositionBreakdownDialog
      v-if="breakdownCategory"
      section="liabilities"
      v-model="breakdown.open.value"
      :category="breakdownCategory"
      :source="breakdown.source.value"
      :members="members"
      :workspace-entitlement="workspace?.entitlement"
      :saving="breakdown.saving.value"
      @save="breakdown.submit"
    />
  </q-page>
</template>

<script setup>
import LiabilityForm from '@/components/liabilities/LiabilityForm.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PositionBreakdownDialog from '@/components/financial/PositionBreakdownDialog.vue'
import FinancialOverviewCard from '@/components/financial/FinancialOverviewCard.vue'
import PositionCategorySetup from '@/components/financial/PositionCategorySetup.vue'
import SimpleValueEditor from '@/components/financial/SimpleValueEditor.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { liabilityCategories } from '@/config/liability-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { financialCategoryColor } from '@/config/chart-theme'
import {
  currentFinancialMonth,
  financialYearCategoryItemCount,
  financialYearMonthCategoryValue,
  financialYearMonthValue,
} from '../../functions/shared/positions/annual-projection.js'
import {
  calculateLiabilityOverviewMetrics,
  calculateModeledMonthlyLiabilityPayments,
} from '../../functions/shared/positions/overview-metrics.js'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useItemBreakdown } from '@/composables/useItemBreakdown'
import { usePositionEstimate } from '@/composables/usePositionEstimate'
import { positiveCompositionShares } from '@/utils/flow-period'
import { formatCurrency, formatPercentage } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { financialMonthForWorkspace } from '@/domain/access/demo-workspace'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const liabilitiesStore = useLiabilitiesStore()
const model = useFinancialModel()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const saving = ref(false)
const loadingMetrics = ref(false)
const editingCategories = ref(false)
const confirmDisable = ref(false)
const confirmCategoryDelete = ref(false)
const deletingCategory = ref(null)
const pendingSelection = ref(null)
const breakdownCategory = ref(null)
const itemDialog = ref(false)
const editingItem = ref(null)
const routeWorkspaceId = String(route.params.workspaceId)
const currentMonth = financialMonthForWorkspace(routeWorkspaceId, currentFinancialMonth())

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
  liabilityCategories
    .filter((category) => liabilitiesStore.enabledCategories.includes(category.id))
    .sort((left, right) => categoryNumericValue(right.id) - categoryNumericValue(left.id)),
)
const total = computed(() =>
  financialYearMonthValue(financialYear.value, currentMonth, 'liabilities', selectedMemberId.value),
)
const overviewMetrics = computed(() => {
  const metrics = calculateLiabilityOverviewMetrics(
    financialYear.value,
    currentMonth,
    selectedMemberId.value,
  )
  const modeledMonthlyPayments = calculateModeledMonthlyLiabilityPayments(
    liabilitiesStore.itemsForCategory('mortgage'),
    selectedMemberId.value,
  )
  return [
    {
      label: t('liabilities.overview.modeledMonthlyPayments'),
      value: formatCurrency(modeledMonthlyPayments),
      help: t('liabilities.overview.modeledMonthlyPaymentsHelp'),
    },
    {
      label: t('liabilities.overview.debtToAssets'),
      value:
        metrics.debtToAssetsPercent == null ? '—' : formatPercentage(metrics.debtToAssetsPercent),
      help:
        metrics.debtToAssetsPercent == null
          ? t('liabilities.overview.debtToAssetsUnavailable')
          : '',
    },
  ]
})
const breakdownEntries = computed(() =>
  positiveCompositionShares(
    enabledCategories.value.map((category) => ({
      id: category.id,
      name: t(category.nameKey),
      value: categoryNumericValue(category.id),
      color: categoryColor(category.id),
    })),
  ),
)

function categoryColor(categoryId) {
  return financialCategoryColor('liabilities', categoryId)
}

onMounted(() => loadLiabilities(workspaceId.value))
watch(workspaceId, (value) => loadLiabilities(value))

async function loadLiabilities(activeWorkspaceId, force = false) {
  loadingMetrics.value = true
  try {
    await model.ensureLoaded(activeWorkspaceId, { force })
  } finally {
    loadingMetrics.value = false
  }
}

async function completeSetup(selected) {
  await persist(() => liabilitiesStore.completeSetup(workspaceId.value, selected))
}

function requestCategorySave(selected) {
  const removedWithData = liabilitiesStore.enabledCategories.some(
    (categoryId) => !selected.includes(categoryId) && categoryHasData(categoryId),
  )
  if (removedWithData) {
    pendingSelection.value = selected
    confirmDisable.value = true
    return
  }
  saveCategorySelection(selected)
}

async function savePendingCategories() {
  confirmDisable.value = false
  await saveCategorySelection(pendingSelection.value)
  pendingSelection.value = null
}

async function saveCategorySelection(selected) {
  const saved = await persist(() =>
    liabilitiesStore.saveCategorySelection(workspaceId.value, selected),
  )
  if (saved) editingCategories.value = false
}

function requestCategoryDelete(category) {
  deletingCategory.value = category
  confirmCategoryDelete.value = true
}

async function deleteCategory() {
  if (!deletingCategory.value || saving.value) return
  const saved = await persist(() =>
    liabilitiesStore.deleteCategory(workspaceId.value, deletingCategory.value.id),
  )
  if (saved) {
    confirmCategoryDelete.value = false
    deletingCategory.value = null
  }
}

function categoryHasData(categoryId) {
  return (
    financialYearMonthCategoryValue(financialYear.value, currentMonth, 'liabilities', categoryId) >
      0 || estimate.isItemized(categoryId)
  )
}

function categoryStatus(categoryId) {
  const count = categoryItemCount(categoryId)
  return count > 0 && !estimate.simpleItem(categoryId)
    ? t('liabilities.itemCount', { count })
    : t('liabilities.simpleTotal')
}

function categoryValue(categoryId) {
  return formatCurrency(categoryNumericValue(categoryId))
}

function categoryNumericValue(categoryId) {
  return financialYearMonthCategoryValue(
    financialYear.value,
    currentMonth,
    'liabilities',
    categoryId,
    selectedMemberId.value,
  )
}

function categoryItemCount(categoryId) {
  return financialYearCategoryItemCount(
    financialYear.value,
    'liabilities',
    categoryId,
    currentMonth,
  )
}
// The category estimate is one `simple` liability; the quick edit and its ownership update it.
const estimate = usePositionEstimate({
  section: 'liabilities',
  itemsForCategory: (categoryId) => liabilitiesStore.itemsForCategory(categoryId),
  editItem: (liabilityId, liability) =>
    liabilitiesStore.editLiability(workspaceId.value, liabilityId, liability, memberIds.value),
  memberIds,
  selectedMemberId,
  readOnly,
  errorMessage: () => t('liabilities.errors.save'),
})
const breakdown = useItemBreakdown({
  section: 'liabilities',
  readOnly,
  selectedMemberId,
  memberIds,
  baseline: (sourceId) => liabilitiesStore.breakdownBaseline(sourceId),
  save: (sourceId, items, expected) =>
    liabilitiesStore.breakdownLiability(workspaceId.value, sourceId, items, expected),
  savedMessage: () => t('liabilities.breakdown.saved'),
  errorMessage: () => t('liabilities.errors.save'),
})

function handleValueClick(event, categoryId) {
  if (estimate.canEdit(categoryId)) event.stopPropagation()
}

function beginBreakdown(categoryId) {
  const source = estimate.simpleItem(categoryId)
  if (breakdown.status(source) !== 'ready') return
  breakdownCategory.value = liabilityCategories.find((category) => category.id === categoryId)
  breakdown.begin(source)
}

function openCategory(categoryId) {
  router.push({
    name: 'liability-category',
    params: { workspaceId: workspaceId.value, category: categoryId },
  })
}

const editingCategory = computed(() =>
  editingItem.value
    ? liabilityCategories.find(({ id }) => id === editingItem.value.categoryId)
    : null,
)

// Like Expenses: a Simple total opens its form here; a Detailed category opens L2.
function openCategoryOrItem(categoryId) {
  const item = estimate.simpleItem(categoryId)
  if (item && !readOnly.value) {
    editingItem.value = item
    itemDialog.value = true
  } else openCategory(categoryId)
}

function closeItemDialog() {
  if (saving.value) return
  itemDialog.value = false
  editingItem.value = null
}

async function saveItem(payload) {
  if (!editingItem.value) return
  const saved = await persist(() =>
    liabilitiesStore.editLiability(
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
    $q.notify({ type: 'negative', message: t('liabilities.errors.save'), position: 'top' })
    return false
  } finally {
    saving.value = false
  }
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.liabilities-page {
  @include financial-page;
}

.liabilities-shell {
  @include financial-shell(wide);
}

@include financial-page-states;

.category-menu {
  min-width: 10rem;
}

.category-dialog {
  @include financial-category-dialog-card;
}
</style>
