<template>
  <q-page class="category-page">
    <main class="category-shell">
      <div v-if="pageLoading" class="loading-state">
        <q-spinner color="primary" size="2rem" /><span>{{ t('liabilities.loading') }}</span>
      </div>
      <section v-else-if="pageError || liabilitiesStore.error" class="error-state">
        <q-icon name="cloud_off" />
        <h1>{{ t('liabilities.errors.loadTitle') }}</h1>
        <p>{{ t('liabilities.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="preparePage(true)"
        />
      </section>

      <template v-else-if="category && categoryConfig?.enabled">
        <AppPageHeader
          :title="t(category.nameKey)"
          :back-label="t('liabilities.backToLiabilities')"
          :back-to="liabilitiesRoute"
        />

        <FinancialCategoryOverviewCard
          tone="liabilities"
          :icon="category.icon"
          :label="t('liabilities.total')"
          :formatted-total="formatCurrency(categoryTotal)"
          :secondary-label="itemSummary"
          :chart-title="t('liabilities.categoryDetail.breakdownTitle')"
          :empty-label="t('liabilities.categoryDetail.breakdownEmpty')"
          :entries="breakdownEntries"
          :total="categoryTotal"
        />

        <section v-if="allCategoryLiabilities.length" class="position-list">
          <div class="detail-table-heading" aria-hidden="true">
            <span>{{ t('liabilities.categoryDetail.item') }}</span>
            <span>{{ t('liabilities.categoryDetail.currentBalance') }}</span>
            <span></span>
          </div>
          <article
            v-for="liability in scopedLiabilities"
            :key="liability.id"
            class="position-row"
            :class="{ 'position-row--static': !liabilityRowIsInteractive(liability) }"
            :role="liabilityRowIsInteractive(liability) ? 'button' : undefined"
            :tabindex="liabilityRowIsInteractive(liability) ? 0 : undefined"
            v-on="liabilityRowListeners(liability)"
          >
            <div class="position-main">
              <span class="position-icon"><q-icon :name="category.icon" /></span>
              <span class="position-copy"
                ><strong>{{ liabilitySubcategoryLabel(liability) }}</strong
                ><small>{{ liability.itemName }}</small></span
              >
            </div>
            <strong class="position-value">{{ formatCurrency(liability.scopedValue) }}</strong>
            <q-btn
              v-if="!readOnly || categoryId === 'mortgage'"
              flat
              round
              dense
              icon="more_vert"
              color="grey-7"
              :aria-label="t('liabilities.moreActions', { name: liability.itemName })"
              @click.stop
            >
              <q-menu anchor="bottom right" self="top right">
                <q-list dense class="position-menu">
                  <q-item v-if="!readOnly" clickable v-close-popup @click="edit(liability)"
                    ><q-item-section avatar><q-icon name="edit" /></q-item-section
                    ><q-item-section>{{ t('liabilities.editDetails') }}</q-item-section></q-item
                  >
                  <q-item
                    v-if="categoryId === 'mortgage'"
                    clickable
                    v-close-popup
                    @click="openModel(liability)"
                  >
                    <q-item-section avatar><q-icon name="account_tree" /></q-item-section>
                    <q-item-section>{{ t('liabilities.model') }}</q-item-section>
                  </q-item>
                  <q-item
                    v-if="canDeleteItem(liability)"
                    clickable
                    v-close-popup
                    class="text-negative"
                    @click="requestDelete(liability)"
                    ><q-item-section avatar><q-icon name="delete_outline" /></q-item-section
                    ><q-item-section>{{ t('common.delete') }}</q-item-section></q-item
                  >
                </q-list>
              </q-menu>
            </q-btn>
          </article>
          <button v-if="!readOnly" type="button" class="add-row" @click="add">
            <q-icon name="add" /><span>{{ t(category.addLabelKey) }}</span>
          </button>
        </section>

        <AppEmptyState
          v-else
          :icon="category.icon"
          :title="t('liabilities.empty.contextualTitle', { items: t(category.itemNamePluralKey) })"
          :description="t('liabilities.empty.description')"
          :action-label="readOnly ? undefined : t(category.addLabelKey)"
          tone="negative"
          @action="add"
        />
      </template>
    </main>

    <q-dialog v-model="liabilityDialog" persistent :maximized="$q.screen.lt.sm">
      <LiabilityForm
        :category="category"
        :liability="editingLiability"
        :defaults="liabilityDefaults"
        :members="members"
        :saving="formSaving"
        :management-state="editingManagementState"
        :can-resume-model="workspaceHasPro && editingManagementState === 'manual'"
        :can-delete="canDeleteItem(editingLiability)"
        @save="saveLiability"
        @cancel="closeLiabilityDialog"
        @delete="requestDelete(editingLiability)"
        @switch-manual="confirmSwitchManual = true"
        @resume-model="resumeMortgageDialog = true"
      />
    </q-dialog>

    <AppConfirmDialog
      v-model="confirmSwitchManual"
      :title="t('modelManagement.switchTitle')"
      :message="t('modelManagement.switchDescription')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('modelManagement.switchManual')"
      :loading="formSaving"
      @confirm="switchLiabilityToManual"
    />

    <q-dialog v-model="resumeMortgageDialog">
      <q-card class="resume-mortgage-dialog">
        <q-btn
          v-close-popup
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="t('common.close')"
          :disable="formSaving"
        />
        <q-card-section>
          <h2 class="app-card-title">{{ t('modelManagement.mortgageResumeTitle') }}</h2>
          <p class="app-body">{{ t('modelManagement.mortgageResumeDescription') }}</p>
          <dl class="resume-mortgage-values">
            <div>
              <dt>{{ t('modelManagement.resumeOriginal') }}</dt>
              <dd>{{ originalMortgageBalance }}</dd>
            </div>
            <div>
              <dt>{{ t('modelManagement.useLatestBalance') }}</dt>
              <dd>{{ formatCurrency(editingLiability?.balance || 0) }}</dd>
            </div>
          </dl>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn v-close-popup flat no-caps :label="t('common.cancel')" :disable="formSaving" />
          <q-btn
            outline
            no-caps
            color="primary"
            :label="t('modelManagement.resumeOriginal')"
            :loading="formSaving"
            @click="resumeMortgage('original')"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :label="t('modelManagement.useLatestBalance')"
            :loading="formSaving"
            @click="resumeMortgage('latest')"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <AppConfirmDialog
      v-model="confirmDelete"
      :title="t('liabilities.delete.title')"
      :message="t('liabilities.delete.description', { name: deletingLiability?.itemName })"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      confirm-first
      actions-align="between"
      persistent
      :loading="formSaving"
      @confirm="deleteLiability"
    />
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import LiabilityForm from '@/components/liabilities/LiabilityForm.vue'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import { getLiabilityCategory } from '@/config/liability-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import {
  currentFinancialMonth,
  currentFinancialYear,
  financialYearMonthCategoryValue,
} from '../../functions/shared/positions/annual-projection.js'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { resolveWorkspaceHasPro } from '@/domain/access/workspace-entitlements'
import {
  financialItemHasAdvancedDetail,
  financialItemHasControllingModel,
  resolveModelManagement,
} from '../../functions/shared/billing/model-management.js'
import {
  moneyForOwnershipScope,
  cloneOwnershipAllocation,
  createEqualMemberOwnership,
  createSingleMemberOwnership,
} from '../../functions/shared/core/ownership.js'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import {
  financialMonthForWorkspace,
  financialYearForWorkspace,
} from '@/domain/access/demo-workspace'
import { dateInFinancialTimeZone } from '../../functions/shared/core/dates.js'
import { calculateMortgageBalanceFromAnchor } from '../../functions/shared/liabilities/mortgage.js'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const liabilitiesStore = useLiabilitiesStore()
const financialYearsStore = useFinancialYearsStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const entitlementsStore = useEntitlementsStore()
const preparing = ref(false)
const pageError = ref(null)
const liabilityDialog = ref(false)
const editingLiability = ref(null)
const deletingLiability = ref(null)
const confirmDelete = ref(false)
const formSaving = ref(false)
const confirmSwitchManual = ref(false)
const resumeMortgageDialog = ref(false)
let preparationId = 0
const routeWorkspaceId = String(route.params.workspaceId)
const currentYear = financialYearForWorkspace(routeWorkspaceId, currentFinancialYear())
const currentMonth = financialMonthForWorkspace(routeWorkspaceId, currentFinancialMonth())

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const categoryId = computed(() => String(route.params.category))
const liabilitiesRoute = computed(() => ({
  name: 'liabilities',
  params: { workspaceId: workspaceId.value },
}))
const category = computed(() => getLiabilityCategory(categoryId.value))
const categoryConfig = computed(() => liabilitiesStore.config?.categories?.[categoryId.value])
const workspace = computed(
  () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
)
const workspaceHasPro = computed(() =>
  resolveWorkspaceHasPro(workspace.value, { now: entitlementsStore.now }),
)
const editingManagementState = computed(() => {
  if (!financialItemHasControllingModel('liabilities', editingLiability.value)) return ''
  return resolveModelManagement({
    hasModel: true,
    valueSource: editingLiability.value?.valueSource,
    workspaceEntitlement: workspace.value?.entitlement,
    now: entitlementsStore.now,
  })
})
function canDeleteItem(liability) {
  return Boolean(
    liability &&
      !readOnly.value &&
      (workspaceHasPro.value || !financialItemHasAdvancedDetail(liability)),
  )
}
const originalMortgageBalance = computed(() => {
  const mortgage = editingLiability.value?.detail?.mortgage
  if (mortgage?.schemaVersion !== 2) return formatCurrency(editingLiability.value?.balance || 0)
  try {
    return formatCurrency(calculateMortgageBalanceFromAnchor(mortgage, dateInFinancialTimeZone()))
  } catch {
    return t('modelManagement.valueUnavailable')
  }
})
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map((member) => member.id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
const allCategoryLiabilities = computed(() => liabilitiesStore.itemsForCategory(categoryId.value))
const financialYear = computed(() => financialYearsStore.get(workspaceId.value, currentYear))
const liabilityDefaults = computed(() => {
  const config = categoryConfig.value
  if (!config) return null
  const firstItem = allCategoryLiabilities.value.length === 0
  const ownership =
    memberIds.value.length === 1
      ? createSingleMemberOwnership(authUser.value?.uid)
      : cloneOwnershipAllocation(
          firstItem ? config.ownership : createEqualMemberOwnership(memberIds.value),
        )
  return {
    categoryId: category.value?.id,
    subcategoryId: category.value?.subcategories?.[0] || null,
    itemName: '',
    notes: '',
    balance: firstItem ? (config.manualValue ?? 0) : 0,
    ownership,
  }
})
const scopedLiabilities = computed(() =>
  allCategoryLiabilities.value
    .map((liability) => ({
      ...liability,
      scopedValue: moneyForOwnershipScope(
        liability.balance,
        liability.ownership,
        selectedMemberId.value,
      ),
    }))
    .sort((left, right) => Number(right.scopedValue || 0) - Number(left.scopedValue || 0)),
)
const categoryTotal = computed(() =>
  financialYearMonthCategoryValue(
    financialYear.value,
    currentMonth,
    'liabilities',
    categoryId.value,
    selectedMemberId.value,
  ),
)
const breakdownEntries = computed(() =>
  scopedLiabilities.value.map((liability) => ({
    id: liability.id,
    name: liability.itemName || liabilitySubcategoryLabel(liability),
    value: Number(liability.scopedValue || 0),
  })),
)
const itemSummary = computed(() => {
  const count = allCategoryLiabilities.value.length
  const key = count === 1 ? category.value.itemNameKey : category.value.itemNamePluralKey
  return t('liabilities.itemSummary', { count, items: t(key) })
})
const pageLoading = computed(
  () => preparing.value || liabilitiesStore.loading || liabilitiesStore.categoryLoading,
)

watch([workspaceId, categoryId], () => preparePage(), { immediate: true })

async function preparePage(force = false) {
  const currentPreparation = ++preparationId
  preparing.value = true
  pageError.value = null
  try {
    await Promise.all([
      liabilitiesStore.loadConfig(workspaceId.value, force),
      financialYearsStore.load(workspaceId.value, currentYear, force),
    ])
    if (currentPreparation !== preparationId) return
    if (!liabilitiesStore.setupCompleted || !category.value || !categoryConfig.value?.enabled) {
      await router.replace(liabilitiesRoute.value)
      return
    }
    await liabilitiesStore.loadCategory(workspaceId.value, categoryId.value, force)
  } catch (error) {
    pageError.value = error
  } finally {
    if (currentPreparation === preparationId) preparing.value = false
  }
}

function add() {
  if (readOnly.value) return
  editingLiability.value = null
  liabilityDialog.value = true
}
function edit(liability) {
  if (readOnly.value) return
  editingLiability.value = liability
  liabilityDialog.value = true
}
function liabilityRowIsInteractive() {
  return !readOnly.value || categoryId.value === 'mortgage'
}
function activateLiabilityRow(liability) {
  if (!liabilityRowIsInteractive(liability)) return
  if (readOnly.value) openModel(liability)
  else edit(liability)
}
function liabilityRowListeners(liability) {
  if (!liabilityRowIsInteractive(liability)) return {}
  const activate = () => activateLiabilityRow(liability)
  return {
    click: activate,
    keydown: (event) => {
      if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
      if (event.key === ' ') event.preventDefault()
      activate()
    },
  }
}
function openModel(liability) {
  router.push({
    name: 'mortgage-detail',
    params: { workspaceId: workspaceId.value, liabilityId: liability.id },
  })
}
function closeLiabilityDialog() {
  liabilityDialog.value = false
  editingLiability.value = null
}

async function switchLiabilityToManual() {
  if (!editingLiability.value || formSaving.value) return
  formSaving.value = true
  const saved = await persist(() =>
    liabilitiesStore.setLiabilityValueSource(
      workspaceId.value,
      editingLiability.value.id,
      'manual',
    ),
  )
  formSaving.value = false
  if (saved) {
    editingLiability.value = saved === true ? editingLiability.value : saved
    confirmSwitchManual.value = false
  }
}

async function resumeMortgage(resumeMode) {
  if (!editingLiability.value || formSaving.value) return
  formSaving.value = true
  const saved = await persist(() =>
    liabilitiesStore.setLiabilityValueSource(
      workspaceId.value,
      editingLiability.value.id,
      'model',
      resumeMode,
    ),
  )
  formSaving.value = false
  if (saved) {
    editingLiability.value = saved === true ? editingLiability.value : saved
    resumeMortgageDialog.value = false
  }
}

function liabilitySubcategoryLabel(liability) {
  return liability?.subcategoryId ? t(`liabilities.categories.${liability.subcategoryId}.name`) : ''
}

async function saveLiability(payload) {
  if (formSaving.value) return
  const liabilityId = editingLiability.value?.id
  formSaving.value = true
  const saved = await persist(() =>
    liabilityId
      ? liabilitiesStore.editLiability(workspaceId.value, liabilityId, payload, memberIds.value)
      : liabilitiesStore.addLiability(workspaceId.value, payload, memberIds.value),
  )
  formSaving.value = false
  if (saved) closeLiabilityDialog()
}

function requestDelete(liability) {
  if (!liability) return
  deletingLiability.value = liability
  confirmDelete.value = true
}

async function deleteLiability() {
  if (!deletingLiability.value) return
  formSaving.value = true
  const saved = await persist(() =>
    liabilitiesStore.deleteLiability(workspaceId.value, deletingLiability.value.id),
  )
  formSaving.value = false
  if (saved) {
    confirmDelete.value = false
    deletingLiability.value = null
    closeLiabilityDialog()
  }
}

async function persist(action) {
  try {
    const result = await action()
    $q.notify({ type: 'positive', message: t('liabilities.saved'), position: 'top' })
    return result ?? true
  } catch {
    $q.notify({ type: 'negative', message: t('liabilities.errors.save'), position: 'top' })
    return false
  }
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.category-page {
  @include financial-page;
}

.category-shell {
  @include financial-shell(wide);
}

.resume-mortgage-dialog {
  width: min(34rem, calc(100vw - 2rem));
  border-radius: var(--radius-lg);
}

.resume-mortgage-values {
  display: grid;
  gap: 0.65rem;
  margin: 1rem 0 0;
}

.resume-mortgage-values div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.resume-mortgage-values dt {
  color: var(--color-muted);
}

.resume-mortgage-values dd {
  margin: 0;
  color: var(--color-ink);
  font-weight: 700;
}

@include position-category-detail;
@include financial-detail-table-heading(minmax(14rem, 1fr) auto auto);

.position-icon {
  background: var(--color-red-soft);
  color: var(--color-danger);
}

.position-value {
  min-width: 7rem;
  text-align: right;
}

.position-menu {
  min-width: 11rem;
}

.add-row {
  min-height: 4.6rem;
  padding: 0.9rem 1.4rem;
  font-weight: 750;
}

.add-row .q-icon {
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
}

@media (max-width: bp.$sm-max) {
  .position-row {
    grid-template-columns: minmax(0, 1fr) auto auto;
    @include mobile-financial-row;
  }

  .position-main {
    grid-column: 1;
    gap: 0.6rem;
  }

  .position-value {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
    font-size: 0.95rem;
  }

  .position-row > .q-btn {
    grid-column: 3;
    grid-row: 1;
  }
}
</style>
