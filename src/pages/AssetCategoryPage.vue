<template>
  <q-page class="category-page">
    <main class="category-shell">
      <div v-if="pageLoading" class="loading-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('assets.loading') }}</span>
      </div>

      <section
        v-else-if="
          pageError ||
          model.hasError.value ||
          assetsStore.error ||
          (categoryId === 'real_estate' && liabilitiesStore.error)
        "
        class="error-state"
      >
        <q-icon name="cloud_off" />
        <h1>{{ t('assets.errors.loadTitle') }}</h1>
        <p>{{ t('assets.errors.load') }}</p>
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
          :back-label="t('assets.backToAssets')"
          :back-to="assetsRoute"
        />

        <FinancialCategoryOverviewCard
          tone="assets"
          :icon="category.icon"
          :label="t('assets.total')"
          :formatted-total="formatCurrency(categoryTotal)"
          :supporting-text="itemSummary"
          :chart-title="t('assets.categoryDetail.breakdownTitle')"
          :empty-label="t('assets.categoryDetail.breakdownEmpty')"
          :entries="breakdownEntries"
          :total="categoryTotal"
        />

        <section
          v-if="visibleAssets.length"
          class="financial-list financial-list--assets"
          :aria-label="t(category.nameKey)"
        >
          <div class="financial-list__heading" aria-hidden="true">
            <span>{{ t('assets.categoryDetail.item') }}</span>
            <span>{{ t('assets.categoryDetail.currentValue') }}</span>
          </div>
          <article
            v-for="asset in scopedAssets"
            :key="asset.id"
            class="financial-list__row"
            :class="{ 'financial-list__row--static': !assetRowIsInteractive(asset) }"
            :role="assetRowIsInteractive(asset) ? 'button' : undefined"
            :tabindex="assetRowIsInteractive(asset) ? 0 : undefined"
            v-on="assetRowListeners(asset)"
          >
            <div class="financial-list__main">
              <span class="financial-list__icon financial-list__icon--round">
                <q-icon :name="category.icon" />
              </span>
              <span class="financial-list__copy">
                <strong>{{ assetSubcategoryLabel(asset) }}</strong>
                <small>{{ breakdown.caption(asset) }}</small>
              </span>
            </div>

            <span class="financial-list__amount">
              <strong>{{ formatCurrency(asset.scopedValue) }}</strong>
            </span>

            <q-btn
              v-if="!readOnly || hasModel(asset)"
              flat
              round
              dense
              icon="more_vert"
              class="financial-list__menu"
              :aria-label="t('assets.moreActions', { name: assetDisplayName(asset) })"
              @click.stop
            >
              <q-menu anchor="bottom right" self="top right">
                <q-list dense class="position-menu">
                  <q-item v-if="!readOnly" clickable v-close-popup @click="edit(asset)">
                    <q-item-section avatar><q-icon name="edit" /></q-item-section>
                    <q-item-section>{{ t('assets.editDetails') }}</q-item-section>
                  </q-item>
                  <q-item
                    v-if="breakdown.status(asset)"
                    clickable
                    v-close-popup
                    :disable="breakdown.status(asset) !== 'ready'"
                    @click="breakdown.begin(asset)"
                  >
                    <q-item-section avatar><q-icon name="call_split" /></q-item-section>
                    <q-item-section>
                      <span>{{
                        asset.isUnclassified
                          ? t('assets.breakdown.continue')
                          : t('assets.breakdown.action')
                      }}</span>
                      <q-item-label v-if="breakdown.status(asset) !== 'ready'" caption>{{
                        breakdown.blockedText(asset)
                      }}</q-item-label>
                    </q-item-section>
                  </q-item>
                  <q-item v-if="hasModel(asset)" clickable v-close-popup @click="openModel(asset)">
                    <q-item-section avatar><q-icon name="account_tree" /></q-item-section>
                    <q-item-section>{{ t('assets.model') }}</q-item-section>
                  </q-item>
                  <q-item
                    v-if="canDeleteItem(asset)"
                    clickable
                    v-close-popup
                    class="text-negative"
                    @click="requestDelete(asset)"
                  >
                    <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
                    <q-item-section>{{ t('common.delete') }}</q-item-section>
                  </q-item>
                </q-list>
              </q-menu>
            </q-btn>
          </article>

          <button
            v-if="!readOnly && simpleAsset"
            type="button"
            class="financial-list__add"
            @click="breakdown.begin(simpleAsset)"
          >
            <q-icon name="call_split" />
            <span>{{ t('assets.breakdown.action') }}</span>
          </button>
          <button v-else-if="!readOnly" type="button" class="financial-list__add" @click="add">
            <q-icon name="add" />
            <span>{{ t(category.addLabelKey) }}</span>
          </button>
        </section>

        <AppEmptyState
          v-else
          :icon="category.icon"
          :title="t('assets.empty.contextualTitle', { items: t(category.itemNamePluralKey) })"
          :description="t('assets.empty.description')"
          :action-label="readOnly ? undefined : t(category.addLabelKey)"
          tone="positive"
          @action="add"
        />
      </template>
    </main>

    <q-dialog v-model="assetDialog" persistent :maximized="$q.screen.lt.sm">
      <AssetForm
        v-if="category"
        :category="category"
        :asset="editingAsset"
        :defaults="assetDefaults"
        :members="members"
        :saving="formSaving"
        :management-state="editingManagementState"
        :can-resume-model="workspaceHasPro && editingManagementState === 'manual'"
        :can-delete="canDeleteItem(editingAsset)"
        :workspace-entitlement="workspace?.entitlement"
        @save="saveAsset"
        @cancel="closeAssetDialog"
        @delete="requestDelete(editingAsset)"
        @switch-manual="confirmSwitchManual = true"
        @resume-model="confirmResumeModel = true"
      />
    </q-dialog>

    <PositionBreakdownDialog
      section="assets"
      v-if="category"
      v-model="breakdown.open.value"
      :category="category"
      :source="breakdown.source.value"
      :members="members"
      :workspace-entitlement="workspace?.entitlement"
      :saving="breakdown.saving.value"
      @save="breakdown.submit"
    />

    <AppConfirmDialog
      v-model="confirmSwitchManual"
      :title="t('modelManagement.switchTitle')"
      :message="t('modelManagement.switchDescription')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('modelManagement.switchManual')"
      :loading="formSaving"
      @confirm="switchAssetToManual"
    />

    <AppConfirmDialog
      v-model="confirmResumeModel"
      :title="t('modelManagement.resumeTitle')"
      :message="resumeAssetDescription"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('modelManagement.resume')"
      :loading="formSaving"
      @confirm="resumeAssetModel"
    />

    <AppConfirmDialog
      v-model="confirmDelete"
      :title="t('assets.delete.title')"
      :message="t('assets.delete.description', { name: assetDisplayName(deletingAsset) })"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('common.delete')"
      confirm-color="negative"
      confirm-first
      confirm-flat
      actions-align="between"
      :loading="formSaving"
      @confirm="deleteAsset"
    />
  </q-page>
</template>

<script setup>
import { simpleCategoryItem } from '../../functions/shared/core/breakdown.js'
import { useEditFromQuery } from '@/composables/useEditFromQuery'
import { useItemBreakdown } from '@/composables/useItemBreakdown'
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import PositionBreakdownDialog from '@/components/financial/PositionBreakdownDialog.vue'
import AssetForm from '@/components/assets/AssetForm.vue'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import { getAssetCategory } from '@/config/asset-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import {
  currentFinancialMonth,
  financialYearMonthCategoryValue,
} from '../../functions/shared/positions/annual-projection.js'
import { authUser } from '@/services/auth'
import { useAssetsStore } from '@/stores/assets-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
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
  createEqualMemberOwnership,
  createSingleMemberOwnership,
} from '../../functions/shared/core/ownership.js'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { financialMonthForWorkspace } from '@/domain/access/demo-workspace'
import { isEmptyResidual } from '../../functions/shared/core/breakdown.js'
import { calculateAnniversaryRealEstateValuation } from '../../functions/shared/assets/real-estate.js'
import { dateInFinancialTimeZone } from '../../functions/shared/core/dates.js'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const assetsStore = useAssetsStore()
const model = useFinancialModel()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const liabilitiesStore = useLiabilitiesStore()
const entitlementsStore = useEntitlementsStore()
const preparing = ref(false)
const pageError = ref(null)
const assetDialog = ref(false)
const editingAsset = ref(null)
const deletingAsset = ref(null)
const confirmDelete = ref(false)
const formSaving = ref(false)
const confirmSwitchManual = ref(false)
const confirmResumeModel = ref(false)
let preparationId = 0
const routeWorkspaceId = String(route.params.workspaceId)
const currentMonth = financialMonthForWorkspace(routeWorkspaceId, currentFinancialMonth())

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const categoryId = computed(() => String(route.params.category))
const assetsRoute = computed(() => ({ name: 'assets', params: { workspaceId: workspaceId.value } }))
const category = computed(() => getAssetCategory(categoryId.value))
const categoryConfig = computed(() => assetsStore.config?.categories?.[categoryId.value])
const workspace = computed(
  () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
)
const workspaceHasPro = computed(() =>
  resolveWorkspaceHasPro(workspace.value, { now: entitlementsStore.now }),
)
const editingManagementState = computed(() => {
  if (!financialItemHasControllingModel('assets', editingAsset.value)) return ''
  return resolveModelManagement({
    hasModel: true,
    valueSource: editingAsset.value?.valueSource,
    workspaceEntitlement: workspace.value?.entitlement,
    now: entitlementsStore.now,
  })
})
function canDeleteItem(asset) {
  return Boolean(
    asset && !readOnly.value && (workspaceHasPro.value || !financialItemHasAdvancedDetail(asset)),
  )
}
const resumeAssetDescription = computed(() => {
  const asset = editingAsset.value
  if (asset?.detail?.portfolio?.spreadsheetUrl) {
    return t('modelManagement.portfolioResumeDescription')
  }
  if (asset?.detail?.realEstate?.schemaVersion === 2) {
    try {
      const value = calculateAnniversaryRealEstateValuation(
        asset.detail.realEstate,
        dateInFinancialTimeZone(),
      )
      return t('modelManagement.realEstateResumeDescription', {
        value: formatCurrency(value),
      })
    } catch {
      return t('modelManagement.resumeDescription')
    }
  }
  return t('modelManagement.resumeDescription')
})
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map((member) => member.id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
const allCategoryAssets = computed(() => assetsStore.itemsForCategory(categoryId.value))
const financialYear = computed(() => model.plan.value)
const assetDefaults = computed(() => {
  if (!categoryConfig.value) return null

  const ownership =
    memberIds.value.length === 1
      ? createSingleMemberOwnership(authUser.value?.uid)
      : createEqualMemberOwnership(memberIds.value)
  return {
    categoryId: category.value?.id,
    subcategoryId: category.value?.subcategories?.[0] || null,
    itemName: '',
    notes: '',
    currentValue: 0,
    ownership,
  }
})
// An Unclassified or Remaining estimate with nothing left stays stored, ready to be reused, but is
// not listed.
const visibleAssets = computed(() =>
  allCategoryAssets.value.filter((asset) => !isEmptyResidual(asset, Number(asset.currentValue))),
)
const simpleAsset = computed(() => simpleCategoryItem(visibleAssets.value))
const breakdown = useItemBreakdown({
  section: 'assets',
  readOnly,
  selectedMemberId,
  memberIds,
  baseline: (sourceId) => assetsStore.breakdownBaseline(sourceId),
  save: (sourceId, items, expected) =>
    assetsStore.breakdownAsset(workspaceId.value, sourceId, items, expected),
  savedMessage: () => t('assets.saved'),
  errorMessage: () => t('assets.errors.save'),
})
const scopedAssets = computed(() =>
  visibleAssets.value
    .map((asset) => ({
      ...asset,
      scopedValue: moneyForOwnershipScope(
        asset.currentValue,
        asset.ownership,
        selectedMemberId.value,
      ),
    }))
    .sort((left, right) => Number(right.scopedValue || 0) - Number(left.scopedValue || 0)),
)
const categoryTotal = computed(() =>
  financialYearMonthCategoryValue(
    financialYear.value,
    currentMonth,
    'assets',
    categoryId.value,
    selectedMemberId.value,
  ),
)
const breakdownEntries = computed(() =>
  scopedAssets.value.map((asset) => ({
    id: asset.id,
    name: assetDisplayName(asset),
    value: Number(asset.scopedValue || 0),
  })),
)
const itemSummary = computed(() => {
  const count = allCategoryAssets.value.length
  const itemKey = count === 1 ? category.value.itemNameKey : category.value.itemNamePluralKey
  return t('assets.itemSummary', { count, items: t(itemKey) })
})
const pageLoading = computed(
  () => preparing.value || assetsStore.loading || liabilitiesStore.loading,
)

watch([workspaceId, categoryId], () => preparePage(), { immediate: true })

async function preparePage(force = false) {
  const currentPreparation = ++preparationId
  preparing.value = true
  pageError.value = null

  try {
    await model.ensureLoaded(workspaceId.value, { force })
    if (currentPreparation !== preparationId) return

    const currentCategory = category.value
    const config = categoryConfig.value
    if (!assetsStore.setupCompleted || !currentCategory || !config?.enabled) {
      await router.replace(assetsRoute.value)
      return
    }
  } catch (error) {
    pageError.value = error
  } finally {
    if (currentPreparation === preparationId) preparing.value = false
  }
}

function assetDisplayName(asset) {
  return breakdown.label(asset, asset?.itemName) || assetSubcategoryLabel(asset)
}

function assetSubcategoryLabel(asset) {
  return breakdown.label(
    asset,
    asset?.subcategoryId ? t(`assets.subtypes.${asset.subcategoryId}`) : '',
  )
}

function add() {
  if (readOnly.value) return
  editingAsset.value = null
  assetDialog.value = true
}

function edit(asset) {
  if (readOnly.value) return
  editingAsset.value = asset
  assetDialog.value = true
}
function assetRowIsInteractive(asset) {
  return !readOnly.value || hasModel(asset)
}
function activateAssetRow(asset) {
  if (!assetRowIsInteractive(asset)) return
  if (readOnly.value) openModel(asset)
  else edit(asset)
}
function assetRowListeners(asset) {
  return assetRowIsInteractive(asset) ? interactiveRowListeners(() => activateAssetRow(asset)) : {}
}
function interactiveRowListeners(activate) {
  return {
    click: activate,
    keydown: (event) => {
      if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return
      if (event.key === ' ') event.preventDefault()
      activate()
    },
  }
}

function openModel(asset) {
  if (asset.categoryId === 'real_estate') {
    router.push({
      name: 'real-estate-model',
      params: { workspaceId: workspaceId.value, assetId: asset.id },
    })
    return
  }
  if (asset.categoryId === 'cash') {
    router.push({
      name: 'cash-model',
      params: { workspaceId: workspaceId.value, assetId: asset.id },
    })
    return
  }
  router.push({
    name: 'investment-portfolio',
    params: { workspaceId: workspaceId.value, assetId: asset.id },
  })
}

function hasModel(asset) {
  return (
    asset.entryMode !== 'simple' && ['investment', 'real_estate', 'cash'].includes(asset.categoryId)
  )
}

function closeAssetDialog() {
  assetDialog.value = false
  editingAsset.value = null
}

async function switchAssetToManual() {
  if (!editingAsset.value || formSaving.value) return
  formSaving.value = true
  const saved = await persist(() =>
    assetsStore.setAssetValueSource(workspaceId.value, editingAsset.value.id, 'manual'),
  )
  formSaving.value = false
  if (saved) {
    editingAsset.value =
      assetsStore
        .itemsForCategory(editingAsset.value.categoryId)
        .find(({ id }) => id === editingAsset.value.id) || editingAsset.value
    confirmSwitchManual.value = false
  }
}

async function resumeAssetModel() {
  if (!editingAsset.value || formSaving.value) return
  formSaving.value = true
  const action = editingAsset.value.detail?.portfolio?.spreadsheetUrl
    ? () => assetsStore.resumeInvestmentPortfolio(workspaceId.value, editingAsset.value.id)
    : () => assetsStore.setAssetValueSource(workspaceId.value, editingAsset.value.id, 'model')
  const saved = await persist(action)
  formSaving.value = false
  if (saved) {
    editingAsset.value =
      assetsStore
        .itemsForCategory(editingAsset.value.categoryId)
        .find(({ id }) => id === editingAsset.value.id) || editingAsset.value
    confirmResumeModel.value = false
  }
}

async function saveAsset(payload) {
  if (formSaving.value) return
  const assetId = editingAsset.value?.id
  formSaving.value = true
  const saved = await persist(() => {
    if (assetId) {
      return assetsStore.editAsset(workspaceId.value, assetId, payload, memberIds.value)
    }
    return assetsStore.addAsset(
      workspaceId.value,
      { ...payload, entryMode: 'detailed' },
      memberIds.value,
    )
  })
  formSaving.value = false
  if (saved) closeAssetDialog()
}

function requestDelete(asset) {
  if (!asset) return
  deletingAsset.value = asset
  confirmDelete.value = true
}

async function deleteAsset() {
  if (!deletingAsset.value) return
  formSaving.value = true
  const saved = await persist(() =>
    assetsStore.deleteAsset(workspaceId.value, deletingAsset.value.id),
  )
  formSaving.value = false
  if (saved) {
    confirmDelete.value = false
    deletingAsset.value = null
    closeAssetDialog()
  }
}

async function persist(action) {
  try {
    const result = await action()
    $q.notify({ type: 'positive', message: t('assets.saved'), position: 'top' })
    return result ?? true
  } catch {
    $q.notify({ type: 'negative', message: t('assets.errors.save'), position: 'top' })
    return false
  }
}

// A link from another item's Settings opens this item's form.
useEditFromQuery({ items: allCategoryAssets, open: edit })
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.category-page {
  @include financial-page;
}

.category-shell {
  @include financial-shell(wide);
}

@include financial-page-states;

.position-menu {
  min-width: 12rem;
}
</style>
