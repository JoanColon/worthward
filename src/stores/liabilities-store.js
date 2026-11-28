import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { liabilityCategoryIds } from '@/config/liability-categories'
import {
  createLiability as createLiabilityDocument,
  getCategoryLiabilities,
  getLiabilitiesConfig,
  deleteLiability as deleteLiabilityDocument,
  deleteLiabilityCategory as deleteLiabilityCategoryDocuments,
  saveLiabilitiesSetup,
  updateLiability as updateLiabilityDocument,
  updateLiabilityCategories,
  updateSimpleLiabilityOwnership as updateSimpleLiabilityOwnershipDocument,
  updateSimpleLiabilityValue as updateSimpleLiabilityValueDocument,
} from '@/services/firebase/liabilities.service'
import { buildModelCategories } from '@/domain/financial/model-categories'
import { setFinancialModelValueSource } from '@/services/firebase/financial-model-mutations.service'

export const useLiabilitiesStore = defineStore('liabilities', () => {
  const config = ref(null)
  const liabilitiesByCategory = ref({})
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
    liabilitiesByCategory.value = {}
    loadedCategoryIds.value = new Set()
    categoryRequestId += 1
    categoryRequestIds.clear()
    categoryRequests.clear()
    categoryLoadingKeys.clear()
    categoryLoading.value = false
    const requestId = ++configRequestId
    const promise = (async () => {
      try {
        const state = await getLiabilitiesConfig(workspaceId)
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
        const liabilities = await getCategoryLiabilities(workspaceId, categoryId)
        if (categoryRequestIds.get(key) !== requestId || loadedWorkspaceId.value !== workspaceId) {
          return
        }
        liabilitiesByCategory.value = {
          ...liabilitiesByCategory.value,
          [categoryId]: liabilities,
        }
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
    const categories = buildModelCategories(
      liabilityCategoryIds,
      selectedCategoryIds,
      {},
      memberIds,
    )
    await saveLiabilitiesSetup(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { setupCompleted: true, categories }
    loadedWorkspaceId.value = workspaceId
  }

  async function saveCategorySelection(workspaceId, selectedCategoryIds, memberIds) {
    const categories = buildModelCategories(
      liabilityCategoryIds,
      selectedCategoryIds,
      config.value?.categories || {},
      memberIds,
    )
    await updateLiabilityCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { ...(config.value || {}), setupCompleted: true, categories }
  }

  async function updateSimpleCategoryValue(workspaceId, categoryId, value) {
    const category = await updateSimpleLiabilityValueDocument(workspaceId, categoryId, value)
    if (!isCurrentWorkspace(workspaceId)) return
    replaceCategory(categoryId, category)
  }

  async function updateSimpleCategoryOwnership(workspaceId, categoryId, ownership, memberIds) {
    const category = await updateSimpleLiabilityOwnershipDocument(
      workspaceId,
      categoryId,
      ownership,
      memberIds,
    )
    if (!isCurrentWorkspace(workspaceId)) return
    replaceCategory(categoryId, category)
  }

  async function addLiability(workspaceId, liability, memberIds) {
    const result = await createLiabilityDocument(workspaceId, liability, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.liability
    liabilitiesByCategory.value = {
      ...liabilitiesByCategory.value,
      [liability.categoryId]: [...itemsForCategory(liability.categoryId), result.liability],
    }
    loadedCategoryIds.value = new Set(loadedCategoryIds.value).add(liability.categoryId)
    return result.liability
  }

  async function editLiability(workspaceId, liabilityId, changes, memberIds, options) {
    const liability = findLoadedLiability(liabilityId)
    if (!liability) throw new Error('Liability not found')
    const result = await updateLiabilityDocument(
      workspaceId,
      liabilityId,
      changes,
      memberIds,
      options,
    )
    if (!isCurrentWorkspace(workspaceId)) return result.liability
    liabilitiesByCategory.value = {
      ...liabilitiesByCategory.value,
      [liability.categoryId]: itemsForCategory(liability.categoryId).map((candidate) =>
        candidate.id === liabilityId ? result.liability : candidate,
      ),
    }
  }

  async function deleteLiability(workspaceId, liabilityId) {
    if (!findLoadedLiability(liabilityId)) throw new Error('Liability not found')
    const result = await deleteLiabilityDocument(workspaceId, liabilityId)
    if (!isCurrentWorkspace(workspaceId)) return
    liabilitiesByCategory.value = {
      ...liabilitiesByCategory.value,
      [result.categoryId]: itemsForCategory(result.categoryId).filter(
        (candidate) => candidate.id !== liabilityId,
      ),
    }
  }

  async function setLiabilityValueSource(workspaceId, liabilityId, valueSource, resumeMode) {
    const liability = findLoadedLiability(liabilityId)
    if (!liability) throw new Error('Liability not found')
    const result = await setFinancialModelValueSource(
      workspaceId,
      'liabilities',
      liabilityId,
      valueSource,
      resumeMode,
    )
    if (!isCurrentWorkspace(workspaceId)) return result.liability
    liabilitiesByCategory.value = {
      ...liabilitiesByCategory.value,
      [liability.categoryId]: itemsForCategory(liability.categoryId).map((candidate) =>
        candidate.id === liabilityId ? result.liability : candidate,
      ),
    }
    return result.liability
  }

  async function deleteCategory(workspaceId, categoryId) {
    await deleteLiabilityCategoryDocuments(workspaceId, categoryId)
    if (!isCurrentWorkspace(workspaceId)) return
    const categories = { ...(config.value?.categories || {}) }
    delete categories[categoryId]
    config.value = { ...config.value, categories }
    const nextItems = { ...liabilitiesByCategory.value }
    delete nextItems[categoryId]
    liabilitiesByCategory.value = nextItems
    const nextLoadedIds = new Set(loadedCategoryIds.value)
    nextLoadedIds.delete(categoryId)
    loadedCategoryIds.value = nextLoadedIds
  }

  function itemsForCategory(categoryId) {
    return liabilitiesByCategory.value[categoryId] || []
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

  function findLoadedLiability(liabilityId) {
    return Object.values(liabilitiesByCategory.value)
      .flat()
      .find((liability) => liability.id === liabilityId)
  }

  function isCurrentWorkspace(workspaceId) {
    return loadedWorkspaceId.value === workspaceId
  }

  function reset() {
    configRequestId += 1
    categoryRequestId += 1
    pendingConfig = null
    categoryRequestIds.clear()
    categoryRequests.clear()
    categoryLoadingKeys.clear()
    config.value = null
    liabilitiesByCategory.value = {}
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
    loading,
    categoryLoading,
    error,
    setupCompleted,
    enabledCategories,
    loadConfig,
    loadCategory,
    completeSetup,
    saveCategorySelection,
    updateSimpleCategoryValue,
    updateSimpleCategoryOwnership,
    addLiability,
    editLiability,
    deleteLiability,
    setLiabilityValueSource,
    deleteCategory,
    itemsForCategory,
    refreshLoadedCategories,
    reset,
  }
})
