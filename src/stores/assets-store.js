import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { assetCategoryIds } from '@/config/asset-categories'
import {
  createAsset as createAssetDocument,
  getAssetsConfig,
  getCategoryAssets,
  deleteAsset as deleteAssetDocument,
  deleteAssetCategory as deleteAssetCategoryDocuments,
  saveAssetsSetup,
  updateAsset as updateAssetDocument,
  updateAssetsCategories,
  updateSimpleCategoryOwnership as updateSimpleCategoryOwnershipDocument,
  updateSimpleCategoryValue as updateSimpleCategoryValueDocument,
} from '@/services/firebase/assets.service'
import { buildModelCategories } from '@/domain/financial/model-categories'
import { roundMoneyOrZero } from '../../functions/shared/core/money.js'
import {
  disconnectInvestmentPortfolio as disconnectInvestmentPortfolioDocument,
  saveInvestmentPortfolio as saveInvestmentPortfolioDocument,
  syncInvestmentPortfolio as syncInvestmentPortfolioDocument,
} from '@/services/firebase/investment-portfolios.service'
import { setFinancialModelValueSource } from '@/services/firebase/financial-model-mutations.service'

export const useAssetsStore = defineStore('assets', () => {
  const config = ref(null)
  const assetsByCategory = ref({})
  const loading = ref(false)
  const categoryLoading = ref(false)
  const error = ref(null)
  const loadedWorkspaceId = ref(null)
  const loadedCategoryIds = ref(new Set())
  let configRequestId = 0
  let categoryRequestId = 0
  let pendingConfig = null
  const categoryRequestIds = new Map()
  const categoryRequests = new Map()
  const categoryLoadingKeys = new Set()

  const setupCompleted = computed(() => Boolean(config.value?.setupCompleted))
  const enabledCategories = computed(() =>
    Object.entries(config.value?.categories || {})
      .filter(([, category]) => category.enabled)
      .map(([categoryId]) => categoryId),
  )

  async function loadConfig(workspaceId, force = false) {
    if (!workspaceId || (!force && loadedWorkspaceId.value === workspaceId)) return
    if (!force && pendingConfig?.workspaceId === workspaceId) return pendingConfig.promise

    loading.value = true
    error.value = null
    loadedWorkspaceId.value = null
    config.value = null
    assetsByCategory.value = {}
    loadedCategoryIds.value = new Set()
    categoryRequestId += 1
    categoryRequestIds.clear()
    categoryRequests.clear()
    categoryLoadingKeys.clear()
    categoryLoading.value = false
    const requestId = ++configRequestId
    const promise = (async () => {
      try {
        const state = await getAssetsConfig(workspaceId)
        if (requestId !== configRequestId) return
        config.value = state
        loadedWorkspaceId.value = workspaceId
      } catch (loadError) {
        if (requestId !== configRequestId) return
        error.value = loadError
      } finally {
        if (requestId === configRequestId) loading.value = false
        if (pendingConfig?.promise === promise) pendingConfig = null
      }
    })()
    pendingConfig = { workspaceId, promise }
    return promise
  }

  async function loadCategory(workspaceId, categoryId, force = false) {
    await loadConfig(workspaceId)
    if (
      loadedWorkspaceId.value !== workspaceId ||
      error.value ||
      !config.value?.categories?.[categoryId]
    ) {
      return
    }
    if (!force && loadedCategoryIds.value.has(categoryId)) return

    const key = `${workspaceId}:${categoryId}`
    if (categoryRequests.has(key)) return categoryRequests.get(key)
    categoryLoading.value = true
    const requestId = ++categoryRequestId
    categoryRequestIds.set(key, requestId)
    categoryLoadingKeys.add(key)
    const request = (async () => {
      try {
        const assets = await getCategoryAssets(workspaceId, categoryId)
        if (categoryRequestIds.get(key) !== requestId || loadedWorkspaceId.value !== workspaceId) {
          return
        }
        assetsByCategory.value = { ...assetsByCategory.value, [categoryId]: assets }
        loadedCategoryIds.value = new Set(loadedCategoryIds.value).add(categoryId)
      } catch (loadError) {
        if (categoryRequestIds.get(key) !== requestId || loadedWorkspaceId.value !== workspaceId) {
          return
        }
        error.value = loadError
      } finally {
        if (categoryRequestIds.get(key) === requestId) {
          categoryRequestIds.delete(key)
          categoryLoadingKeys.delete(key)
          categoryLoading.value = categoryLoadingKeys.size > 0
        }
        if (categoryRequests.get(key) === request) categoryRequests.delete(key)
      }
    })()
    categoryRequests.set(key, request)
    return request
  }

  async function completeSetup(workspaceId, selectedCategoryIds, memberIds) {
    const categories = buildModelCategories(assetCategoryIds, selectedCategoryIds, {}, memberIds)
    await saveAssetsSetup(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { setupCompleted: true, categories }
    loadedWorkspaceId.value = workspaceId
  }

  async function saveCategorySelection(workspaceId, selectedCategoryIds, memberIds) {
    const categories = buildModelCategories(
      assetCategoryIds,
      selectedCategoryIds,
      config.value?.categories || {},
      memberIds,
    )
    await updateAssetsCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { ...(config.value || {}), setupCompleted: true, categories }
  }

  async function updateSimpleCategoryValue(workspaceId, categoryId, value) {
    const category = await updateSimpleCategoryValueDocument(workspaceId, categoryId, value)
    if (!isCurrentWorkspace(workspaceId)) return
    replaceCategory(categoryId, category)
  }

  async function updateSimpleCategoryOwnership(workspaceId, categoryId, ownership, memberIds) {
    const category = await updateSimpleCategoryOwnershipDocument(
      workspaceId,
      categoryId,
      ownership,
      memberIds,
    )
    if (!isCurrentWorkspace(workspaceId)) return
    replaceCategory(categoryId, category)
  }

  async function addAsset(workspaceId, asset, memberIds) {
    const result = await createAssetDocument(workspaceId, asset, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.asset
    const categoryAssets = itemsForCategory(asset.categoryId)
    assetsByCategory.value = {
      ...assetsByCategory.value,
      [asset.categoryId]: [...categoryAssets, result.asset],
    }
    loadedCategoryIds.value = new Set(loadedCategoryIds.value).add(asset.categoryId)
    return result.asset
  }

  async function editAsset(workspaceId, assetId, changes, memberIds) {
    const asset = findLoadedAsset(assetId)
    if (!asset) throw new Error('Asset not found')

    const result = await updateAssetDocument(workspaceId, assetId, changes, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.asset
    assetsByCategory.value = {
      ...assetsByCategory.value,
      [asset.categoryId]: itemsForCategory(asset.categoryId).map((candidate) =>
        candidate.id === assetId ? result.asset : candidate,
      ),
    }
  }

  async function deleteAsset(workspaceId, assetId) {
    const asset = findLoadedAsset(assetId)
    if (!asset) throw new Error('Asset not found')

    const result = await deleteAssetDocument(workspaceId, assetId)
    if (!isCurrentWorkspace(workspaceId)) return
    assetsByCategory.value = {
      ...assetsByCategory.value,
      [result.categoryId]: itemsForCategory(result.categoryId).filter(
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
    const nextLoadedIds = new Set(loadedCategoryIds.value)
    nextLoadedIds.delete(categoryId)
    loadedCategoryIds.value = nextLoadedIds
  }

  function itemsForCategory(categoryId) {
    return assetsByCategory.value[categoryId] || []
  }

  function replaceCategory(categoryId, category) {
    config.value = {
      ...(config.value || {}),
      categories: {
        ...(config.value?.categories || {}),
        [categoryId]: { ...(config.value?.categories?.[categoryId] || {}), ...category },
      },
    }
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

  function reset() {
    configRequestId += 1
    categoryRequestId += 1
    pendingConfig = null
    categoryRequestIds.clear()
    categoryRequests.clear()
    categoryLoadingKeys.clear()
    config.value = null
    assetsByCategory.value = {}
    loading.value = false
    categoryLoading.value = false
    error.value = null
    loadedWorkspaceId.value = null
    loadedCategoryIds.value = new Set()
  }

  async function refreshLoadedCategories(workspaceId) {
    if (loadedWorkspaceId.value !== workspaceId) return
    await Promise.all(
      [...loadedCategoryIds.value].map((categoryId) => loadCategory(workspaceId, categoryId, true)),
    )
  }

  return {
    config,
    assetsByCategory,
    loading,
    categoryLoading,
    error,
    loadedWorkspaceId,
    setupCompleted,
    enabledCategories,
    loadConfig,
    loadCategory,
    completeSetup,
    saveCategorySelection,
    updateSimpleCategoryValue,
    updateSimpleCategoryOwnership,
    addAsset,
    editAsset,
    deleteAsset,
    saveInvestmentPortfolio,
    disconnectInvestmentPortfolio,
    setAssetValueSource,
    resumeInvestmentPortfolio,
    applyInvestmentPortfolioSync,
    deleteCategory,
    itemsForCategory,
    refreshLoadedCategories,
    reset,
  }
})
