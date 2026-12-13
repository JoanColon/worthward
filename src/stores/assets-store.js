import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { createModelWatch, groupModelItems } from '@/stores/model-watch'
import { assetCategoryIds } from '@/config/asset-categories'
import {
  breakdownAsset as breakdownAssetDocuments,
  createAsset as createAssetDocument,
  deleteAsset as deleteAssetDocument,
  deleteAssetCategory as deleteAssetCategoryDocuments,
  saveAssetsCategories,
  updateAsset as updateAssetDocument,
} from '@/services/firebase/assets.service'
import {
  effectivePositionContext,
  withEffectiveAsset,
} from '@/domain/financial/effective-positions'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { buildModelCategories } from '@/domain/financial/model-categories'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import { roundMoneyOrZero } from '../../functions/shared/core/money.js'
import {
  disconnectInvestmentPortfolio as disconnectInvestmentPortfolioDocument,
  saveInvestmentPortfolio as saveInvestmentPortfolioDocument,
  syncInvestmentPortfolio as syncInvestmentPortfolioDocument,
} from '@/services/firebase/investment-portfolios.service'
import { setFinancialModelValueSource } from '@/services/firebase/financial-model-mutations.service'

export const useAssetsStore = defineStore('assets', () => {
  const workspaceStore = useWorkspaceStore()
  const entitlementsStore = useEntitlementsStore()
  const config = ref(null)
  const assetsByCategory = ref({})
  const loading = ref(false)
  const error = ref(null)
  const loadedWorkspaceId = ref(null)
  const modelStatus = ref('idle')
  const watchedWorkspaceId = ref(null)
  const modelWatch = createModelWatch('assets')

  /** Every persisted source document of the section, regardless of the categories visited. */
  const allItems = computed(() => Object.values(assetsByCategory.value).flat())
  const setupCompleted = computed(() => Boolean(config.value?.setupCompleted))
  const enabledCategories = computed(() =>
    Object.entries(config.value?.categories || {})
      .filter(([, category]) => category.enabled)
      .map(([categoryId]) => categoryId),
  )

  async function completeSetup(workspaceId, selectedCategoryIds) {
    const categories = buildModelCategories(assetCategoryIds, selectedCategoryIds)
    await saveAssetsCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { setupCompleted: true, categories }
    loadedWorkspaceId.value = workspaceId
  }

  async function saveCategorySelection(workspaceId, selectedCategoryIds) {
    const categories = buildModelCategories(assetCategoryIds, selectedCategoryIds)
    await saveAssetsCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { ...(config.value || {}), setupCompleted: true, categories }
  }

  async function addAsset(workspaceId, asset, memberIds) {
    const result = await createAssetDocument(workspaceId, asset, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.asset
    const categoryAssets = rawItems(asset.categoryId)
    assetsByCategory.value = {
      ...assetsByCategory.value,
      // The realtime subscription may have delivered the document before the callable returns.
      [asset.categoryId]: [
        ...categoryAssets.filter(({ id }) => id !== result.asset.id),
        result.asset,
      ],
    }
    return result.asset
  }

  async function editAsset(workspaceId, assetId, changes, memberIds) {
    const asset = findLoadedAsset(assetId)
    if (!asset) throw new Error('Asset not found')

    const result = await updateAssetDocument(workspaceId, assetId, changes, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.asset
    assetsByCategory.value = {
      ...assetsByCategory.value,
      [asset.categoryId]: rawItems(asset.categoryId).map((candidate) =>
        candidate.id === assetId ? result.asset : candidate,
      ),
    }
  }

  /** The category state a user reviews when opening a breakdown; the server compares it on save. */
  function breakdownBaseline(sourceId) {
    const source = findLoadedAsset(sourceId)
    return source ? categoryPreviewState(rawItems(source.categoryId), config.value) : null
  }

  /** Explicit breakdown of one asset against the state reviewed when the dialog was opened. */
  async function breakdownAsset(workspaceId, sourceId, items, expected) {
    const source = findLoadedAsset(sourceId)
    if (!source) throw new Error('Asset not found')
    const current = rawItems(source.categoryId)
    const result = await breakdownAssetDocuments(workspaceId, sourceId, items, expected)
    if (!isCurrentWorkspace(workspaceId)) return result
    const changed = new Map(result.items.map((asset) => [asset.id, asset]))
    assetsByCategory.value = {
      ...assetsByCategory.value,
      [source.categoryId]: [
        ...current.map((candidate) => changed.get(candidate.id) || candidate),
        ...result.items.filter(({ id }) => !current.some((candidate) => candidate.id === id)),
      ],
    }
    return result
  }

  async function deleteAsset(workspaceId, assetId) {
    const asset = findLoadedAsset(assetId)
    if (!asset) throw new Error('Asset not found')

    const result = await deleteAssetDocument(workspaceId, assetId)
    if (!isCurrentWorkspace(workspaceId)) return
    assetsByCategory.value = {
      ...assetsByCategory.value,
      [result.categoryId]: rawItems(result.categoryId).filter(
        (candidate) => candidate.id !== assetId,
      ),
    }
  }

  async function saveInvestmentPortfolio(workspaceId, assetId, spreadsheetUrl) {
    const asset = findLoadedAsset(assetId)
    if (!asset || asset.categoryId !== 'investment') throw new Error('Investment not found')

    const result = await saveInvestmentPortfolioDocument(workspaceId, assetId, spreadsheetUrl)
    if (!isCurrentWorkspace(workspaceId)) return result
    replaceAsset(assetId, {
      ...asset,
      currentValue: result.currentValue,
      detail: { ...(asset.detail || {}), portfolio: result.portfolio },
    })
    return result
  }

  async function disconnectInvestmentPortfolio(workspaceId, assetId) {
    const asset = findLoadedAsset(assetId)
    if (!asset || asset.categoryId !== 'investment') throw new Error('Investment not found')

    await disconnectInvestmentPortfolioDocument(workspaceId, assetId)
    if (!isCurrentWorkspace(workspaceId)) return
    const detail = { ...(asset.detail || {}) }
    delete detail.portfolio
    replaceAsset(assetId, { ...asset, detail })
  }

  async function setAssetValueSource(workspaceId, assetId, valueSource) {
    const result = await setFinancialModelValueSource(workspaceId, 'assets', assetId, valueSource)
    if (isCurrentWorkspace(workspaceId) && result.asset) replaceAsset(assetId, result.asset)
    return result.asset
  }

  async function resumeInvestmentPortfolio(workspaceId, assetId) {
    const result = await syncInvestmentPortfolioDocument(workspaceId, assetId, true, true)
    if (isCurrentWorkspace(workspaceId)) applyInvestmentPortfolioSync(assetId, result)
    return result
  }

  function applyInvestmentPortfolioSync(assetId, result) {
    const asset = findLoadedAsset(assetId)
    const totalPortfolioValue = Number(result?.currentValue)
    if (!asset || !result?.portfolio || !Number.isFinite(totalPortfolioValue)) return

    replaceAsset(assetId, {
      ...asset,
      currentValue: roundMoneyOrZero(totalPortfolioValue),
      valueSource: 'model',
      detail: {
        ...(asset.detail || {}),
        portfolio: result.portfolio,
      },
    })
  }

  async function deleteCategory(workspaceId, categoryId) {
    await deleteAssetCategoryDocuments(workspaceId, categoryId)
    if (!isCurrentWorkspace(workspaceId)) return

    const categories = { ...(config.value?.categories || {}) }
    delete categories[categoryId]
    config.value = { ...config.value, categories }

    const nextAssetsByCategory = { ...assetsByCategory.value }
    delete nextAssetsByCategory[categoryId]
    assetsByCategory.value = nextAssetsByCategory
  }

  function rawItems(categoryId) {
    return assetsByCategory.value[categoryId] || []
  }

  function itemsForCategory(categoryId) {
    return rawItems(categoryId).map(withEffectiveValue)
  }

  // Documents are stored as persisted; the effective model valuation is a read-time view.
  function withEffectiveValue(asset) {
    if (!asset.detail?.realEstate) return asset
    const workspaceId = loadedWorkspaceId.value
    const workspace = workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId)
    return withEffectiveAsset(
      asset,
      effectivePositionContext({ workspace, workspaceId, now: entitlementsStore.now }),
    )
  }

  function findLoadedAsset(assetId) {
    return Object.values(assetsByCategory.value)
      .flat()
      .find((asset) => asset.id === assetId)
  }

  function isCurrentWorkspace(workspaceId) {
    return loadedWorkspaceId.value === workspaceId
  }

  function replaceAsset(assetId, nextAsset) {
    assetsByCategory.value = Object.fromEntries(
      Object.entries(assetsByCategory.value).map(([categoryId, assets]) => [
        categoryId,
        assets.map((asset) => (asset.id === assetId ? nextAsset : asset)),
      ]),
    )
  }

  function watchesWorkspace(workspaceId) {
    return watchedWorkspaceId.value === workspaceId && modelStatus.value !== 'error'
  }

  /**
   * Loads the whole section and keeps it live: one config and one collection subscription per
   * workspace, which also serve as the initial load for every category page.
   */
  function watchModel(workspaceId, force = false) {
    if (!workspaceId) return Promise.resolve()
    if (!force && watchesWorkspace(workspaceId)) return modelWatch.ready()
    reset()
    watchedWorkspaceId.value = workspaceId
    modelStatus.value = 'loading'
    loading.value = true
    return modelWatch.start(workspaceId, {
      apply: ({ config: nextConfig, items }) => {
        config.value = nextConfig
        assetsByCategory.value = groupModelItems(items, nextConfig)
        loadedWorkspaceId.value = workspaceId
        error.value = null
        loading.value = false
        modelStatus.value = 'ready'
      },
      onError: (watchError) => {
        error.value = watchError
        loading.value = false
        modelStatus.value = 'error'
      },
    })
  }

  function stopModelWatch() {
    modelWatch.stop()
    watchedWorkspaceId.value = null
    modelStatus.value = 'idle'
  }

  function reset() {
    stopModelWatch()
    config.value = null
    assetsByCategory.value = {}
    loading.value = false
    error.value = null
    loadedWorkspaceId.value = null
  }

  return {
    config,
    allItems,
    modelStatus,
    watchedWorkspaceId,
    watchModel,
    stopModelWatch,
    assetsByCategory,
    loading,
    error,
    loadedWorkspaceId,
    setupCompleted,
    enabledCategories,
    completeSetup,
    saveCategorySelection,
    addAsset,
    editAsset,
    breakdownBaseline,
    breakdownAsset,
    deleteAsset,
    saveInvestmentPortfolio,
    disconnectInvestmentPortfolio,
    setAssetValueSource,
    resumeInvestmentPortfolio,
    applyInvestmentPortfolioSync,
    deleteCategory,
    itemsForCategory,
    reset,
  }
})
