import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { createModelWatch, groupModelItems } from '@/stores/model-watch'
import { liabilityCategoryIds } from '@/config/liability-categories'
import {
  breakdownLiability as breakdownLiabilityDocuments,
  createLiability as createLiabilityDocument,
  deleteLiability as deleteLiabilityDocument,
  deleteLiabilityCategory as deleteLiabilityCategoryDocuments,
  saveLiabilitiesCategories,
  updateLiability as updateLiabilityDocument,
} from '@/services/firebase/liabilities.service'
import {
  effectivePositionContext,
  withEffectiveLiability,
} from '@/domain/financial/effective-positions'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { buildModelCategories } from '@/domain/financial/model-categories'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import { setFinancialModelValueSource } from '@/services/firebase/financial-model-mutations.service'

export const useLiabilitiesStore = defineStore('liabilities', () => {
  const workspaceStore = useWorkspaceStore()
  const entitlementsStore = useEntitlementsStore()
  const config = ref(null)
  const liabilitiesByCategory = ref({})
  const loading = ref(false)
  const error = ref(null)
  const loadedWorkspaceId = ref(null)
  const modelStatus = ref('idle')
  const watchedWorkspaceId = ref(null)
  const modelWatch = createModelWatch('liabilities')

  /** Every persisted source document of the section, regardless of the categories visited. */
  const allItems = computed(() => Object.values(liabilitiesByCategory.value).flat())
  const setupCompleted = computed(() => Boolean(config.value?.setupCompleted))
  const enabledCategories = computed(() =>
    Object.entries(config.value?.categories || {})
      .filter(([, category]) => category.enabled)
      .map(([categoryId]) => categoryId),
  )

  async function completeSetup(workspaceId, selectedCategoryIds) {
    const categories = buildModelCategories(liabilityCategoryIds, selectedCategoryIds)
    await saveLiabilitiesCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { setupCompleted: true, categories }
    loadedWorkspaceId.value = workspaceId
  }

  async function saveCategorySelection(workspaceId, selectedCategoryIds) {
    const categories = buildModelCategories(liabilityCategoryIds, selectedCategoryIds)
    await saveLiabilitiesCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { ...(config.value || {}), setupCompleted: true, categories }
  }

  async function addLiability(workspaceId, liability, memberIds) {
    const result = await createLiabilityDocument(workspaceId, liability, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.liability
    liabilitiesByCategory.value = {
      ...liabilitiesByCategory.value,
      // The realtime subscription may have delivered the document before the callable returns.
      [liability.categoryId]: [
        ...itemsForCategory(liability.categoryId).filter(({ id }) => id !== result.liability.id),
        result.liability,
      ],
    }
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

  /**
   * The category state a user reviews when opening a breakdown; the server compares it on save.
   * Persisted documents, not the read-time effective view, are what the server holds.
   */
  function breakdownBaseline(sourceId) {
    const source = findLoadedLiability(sourceId)
    if (!source) return null
    return categoryPreviewState(liabilitiesByCategory.value[source.categoryId] || [], config.value)
  }

  /** Explicit breakdown of one liability against the state reviewed when the dialog was opened. */
  async function breakdownLiability(workspaceId, sourceId, items, expected) {
    const source = findLoadedLiability(sourceId)
    if (!source) throw new Error('Liability not found')
    const current = liabilitiesByCategory.value[source.categoryId] || []
    const result = await breakdownLiabilityDocuments(workspaceId, sourceId, items, expected)
    if (!isCurrentWorkspace(workspaceId)) return result
    const changed = new Map(result.items.map((liability) => [liability.id, liability]))
    liabilitiesByCategory.value = {
      ...liabilitiesByCategory.value,
      [source.categoryId]: [
        ...current.map((candidate) => changed.get(candidate.id) || candidate),
        ...result.items.filter(({ id }) => !current.some((candidate) => candidate.id === id)),
      ],
    }
    return result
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
  }

  // Documents are stored as persisted; the effective mortgage balance is a read-time view.
  function itemsForCategory(categoryId) {
    const items = liabilitiesByCategory.value[categoryId] || []
    if (!items.some((liability) => liability.detail?.mortgage)) return items
    const workspaceId = loadedWorkspaceId.value
    const workspace = workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId)
    const context = effectivePositionContext({
      workspace,
      workspaceId,
      now: entitlementsStore.now,
    })
    return items.map((liability) => withEffectiveLiability(liability, context))
  }

  function findLoadedLiability(liabilityId) {
    return Object.values(liabilitiesByCategory.value)
      .flat()
      .find((liability) => liability.id === liabilityId)
  }

  function isCurrentWorkspace(workspaceId) {
    return loadedWorkspaceId.value === workspaceId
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
        liabilitiesByCategory.value = groupModelItems(items, nextConfig)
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
    liabilitiesByCategory.value = {}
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
    loading,
    error,
    setupCompleted,
    enabledCategories,
    completeSetup,
    saveCategorySelection,
    addLiability,
    editLiability,
    breakdownBaseline,
    breakdownLiability,
    deleteLiability,
    setLiabilityValueSource,
    deleteCategory,
    itemsForCategory,
    reset,
  }
})
