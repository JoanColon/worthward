import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { createModelWatch, groupModelItems } from '@/stores/model-watch'
import {
  createExpense as createExpenseDocument,
  deleteExpense as deleteExpenseDocument,
  deleteExpenseCategory as deleteExpenseCategoryDocuments,
  deleteExpenseSubcategory as deleteExpenseSubcategoryDocuments,
  updateExpense as updateExpenseDocument,
} from '@/services/firebase/expenses.service'
import { mutateExpensePlanning } from '@/services/firebase/financial-model-mutations.service'

export const useExpensesStore = defineStore('expenses', () => {
  const config = ref(null)
  const expensesByCategory = ref({})
  const loading = ref(false)
  const error = ref(null)
  const loadedWorkspaceId = ref(null)
  const modelStatus = ref('idle')
  const watchedWorkspaceId = ref(null)
  const modelWatch = createModelWatch('expenses')

  /** Every persisted source document of the section, regardless of the categories visited. */
  const allItems = computed(() => Object.values(expensesByCategory.value).flat())
  const setupCompleted = computed(() => Boolean(config.value?.setupCompleted))
  const enabledCategories = computed(() =>
    Object.entries(config.value?.categories || {})
      .filter(([, category]) => category.enabled)
      .map(([categoryId]) => categoryId),
  )

  async function completeSetup(workspaceId, categoryIds) {
    return planMutation(workspaceId, 'setupExpenses', { categoryIds })
  }

  async function planMutation(workspaceId, operation, planning, itemId) {
    const result = await mutateExpensePlanning(workspaceId, operation, planning, itemId)
    // Some operations only change a preference and return no model.
    if (!isCurrentWorkspace(workspaceId) || !result.config) return result
    config.value = result.config
    expensesByCategory.value = Object.fromEntries(
      Object.keys(result.config.categories).map((categoryId) => [
        categoryId,
        result.expenses.filter((item) => item.categoryId === categoryId),
      ]),
    )
    return result
  }

  async function addExpense(workspaceId, expense, memberIds) {
    const result = await createExpenseDocument(workspaceId, expense, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.expense
    expensesByCategory.value = {
      ...expensesByCategory.value,
      // The realtime subscription may have delivered the document before the callable returns.
      [expense.categoryId]: [
        ...itemsForCategory(expense.categoryId).filter(({ id }) => id !== result.expense.id),
        result.expense,
      ],
    }
    return result.expense
  }

  async function editExpense(workspaceId, expenseId, changes, memberIds) {
    const expense = findLoadedExpense(expenseId)
    if (!expense) throw new Error('Expense not found')
    const result = await updateExpenseDocument(workspaceId, expenseId, changes, memberIds)
    if (!isCurrentWorkspace(workspaceId)) return result.expense
    expensesByCategory.value = {
      ...expensesByCategory.value,
      [expense.categoryId]: itemsForCategory(expense.categoryId).map((candidate) =>
        candidate.id === expenseId ? result.expense : candidate,
      ),
    }
  }

  async function deleteExpense(workspaceId, expenseId) {
    if (!findLoadedExpense(expenseId)) throw new Error('Expense not found')
    const result = await deleteExpenseDocument(workspaceId, expenseId)
    if (!isCurrentWorkspace(workspaceId)) return
    expensesByCategory.value = {
      ...expensesByCategory.value,
      [result.categoryId]: itemsForCategory(result.categoryId).filter(
        (candidate) => candidate.id !== expenseId,
      ),
    }
  }

  async function deleteCategory(workspaceId, categoryId) {
    await deleteExpenseCategoryDocuments(workspaceId, categoryId)
    if (!isCurrentWorkspace(workspaceId)) return
    const categories = { ...(config.value?.categories || {}) }
    delete categories[categoryId]
    config.value = { ...config.value, categories }
    const nextItems = { ...expensesByCategory.value }
    delete nextItems[categoryId]
    expensesByCategory.value = nextItems
  }

  async function deleteSubcategory(workspaceId, categoryId, subcategoryId) {
    await deleteExpenseSubcategoryDocuments(workspaceId, categoryId, subcategoryId)
    if (!isCurrentWorkspace(workspaceId)) return
    expensesByCategory.value = {
      ...expensesByCategory.value,
      [categoryId]: itemsForCategory(categoryId).filter(
        (candidate) => candidate.subcategoryId !== subcategoryId,
      ),
    }
  }

  function itemsForCategory(categoryId) {
    return expensesByCategory.value[categoryId] || []
  }

  function findLoadedExpense(expenseId) {
    return Object.values(expensesByCategory.value)
      .flat()
      .find((expense) => expense.id === expenseId)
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
        expensesByCategory.value = groupModelItems(items, nextConfig)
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
    expensesByCategory.value = {}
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
    planMutation,
    addExpense,
    editExpense,
    deleteExpense,
    deleteCategory,
    deleteSubcategory,
    itemsForCategory,
    reset,
  }
})
