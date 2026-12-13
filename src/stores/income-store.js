import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { createModelWatch, groupModelItems } from '@/stores/model-watch'
import { incomeCategoryIds } from '@/config/income-categories'
import {
  breakdownIncome as breakdownIncomeDocuments,
  createIncome as createIncomeDocument,
  deleteIncome as deleteIncomeDocument,
  deleteIncomeCategory as deleteIncomeCategoryDocuments,
  saveIncomeCategories,
  updateIncome as updateIncomeDocument,
} from '@/services/firebase/income.service'
import { buildModelCategories } from '@/domain/financial/model-categories'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'

export const useIncomeStore = defineStore('income', () => {
  const config = ref(null)
  const incomeByCategory = ref({})
  const loading = ref(false)
  const error = ref(null)
  const loadedWorkspaceId = ref(null)
  const modelStatus = ref('idle')
  const watchedWorkspaceId = ref(null)
  const modelWatch = createModelWatch('income')

  /** Every persisted source document of the section, regardless of the categories visited. */
  const allItems = computed(() => Object.values(incomeByCategory.value).flat())
  const setupCompleted = computed(() => Boolean(config.value?.setupCompleted))
  const enabledCategories = computed(() =>
    Object.entries(config.value?.categories || {})
      .filter(([, category]) => category.enabled)
      .map(([categoryId]) => categoryId),
  )

  async function completeSetup(workspaceId, selectedCategoryIds) {
    const categories = buildModelCategories(incomeCategoryIds, selectedCategoryIds)
    await saveIncomeCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { setupCompleted: true, categories }
    loadedWorkspaceId.value = workspaceId
  }

  async function saveCategorySelection(workspaceId, selectedCategoryIds) {
    const categories = buildModelCategories(incomeCategoryIds, selectedCategoryIds)
    await saveIncomeCategories(workspaceId, categories)
    if (!isCurrentWorkspace(workspaceId)) return
    config.value = { ...(config.value || {}), setupCompleted: true, categories }
  }

  async function addIncome(workspaceId, income, memberIds) {
    const result = await createIncomeDocument(workspaceId, income, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.income
    incomeByCategory.value = {
      ...incomeByCategory.value,
      // The realtime subscription may have delivered the document before the callable returns.
      [income.categoryId]: [
        ...itemsForCategory(income.categoryId).filter(({ id }) => id !== result.income.id),
        result.income,
      ],
    }
    return result.income
  }

  async function editIncome(workspaceId, incomeId, changes, memberIds) {
    const income = findLoadedIncome(incomeId)
    if (!income) throw new Error('Income source not found')
    const result = await updateIncomeDocument(workspaceId, incomeId, changes, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.income
    incomeByCategory.value = {
      ...incomeByCategory.value,
      [income.categoryId]: itemsForCategory(income.categoryId).map((candidate) =>
        candidate.id === incomeId ? result.income : candidate,
      ),
    }
  }

  /** The category state a user reviews when opening a breakdown; the server compares it on save. */
  function breakdownBaseline(sourceId) {
    const source = findLoadedIncome(sourceId)
    return source ? categoryPreviewState(itemsForCategory(source.categoryId), config.value) : null
  }

  /** Explicit breakdown of one source against the state reviewed when the dialog was opened. */
  async function breakdownIncome(workspaceId, sourceId, items, expected) {
    const source = findLoadedIncome(sourceId)
    if (!source) throw new Error('Income source not found')
    const result = await breakdownIncomeDocuments(workspaceId, sourceId, items, expected)
    if (!isCurrentWorkspace(workspaceId)) return result
    const changed = new Map(result.items.map((income) => [income.id, income]))
    incomeByCategory.value = {
      ...incomeByCategory.value,
      [source.categoryId]: [
        ...itemsForCategory(source.categoryId).map(
          (candidate) => changed.get(candidate.id) || candidate,
        ),
        ...result.items.filter(
          ({ id }) => !itemsForCategory(source.categoryId).some((candidate) => candidate.id === id),
        ),
      ],
    }
    return result
  }

  async function deleteIncome(workspaceId, incomeId) {
    if (!findLoadedIncome(incomeId)) throw new Error('Income source not found')
    const result = await deleteIncomeDocument(workspaceId, incomeId)
    if (!isCurrentWorkspace(workspaceId)) return
    incomeByCategory.value = {
      ...incomeByCategory.value,
      [result.categoryId]: itemsForCategory(result.categoryId).filter(
        (candidate) => candidate.id !== incomeId,
      ),
    }
  }

  async function deleteCategory(workspaceId, categoryId) {
    await deleteIncomeCategoryDocuments(workspaceId, categoryId)
    if (!isCurrentWorkspace(workspaceId)) return
    const categories = { ...(config.value?.categories || {}) }
    delete categories[categoryId]
    config.value = { ...config.value, categories }
    const nextItems = { ...incomeByCategory.value }
    delete nextItems[categoryId]
    incomeByCategory.value = nextItems
  }

  function itemsForCategory(categoryId) {
    return incomeByCategory.value[categoryId] || []
  }

  function findLoadedIncome(incomeId) {
    return Object.values(incomeByCategory.value)
      .flat()
      .find((income) => income.id === incomeId)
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
        incomeByCategory.value = groupModelItems(items, nextConfig)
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
    incomeByCategory.value = {}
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
    addIncome,
    editIncome,
    breakdownBaseline,
    breakdownIncome,
    deleteIncome,
    deleteCategory,
    itemsForCategory,
    reset,
  }
})
