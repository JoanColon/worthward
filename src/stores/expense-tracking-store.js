import { ref } from 'vue'
import { defineStore } from 'pinia'
import { trackingTotal } from '@/domain/financial/expense-tracking'
import {
  createTrackedExpense,
  getExpenseTrackingMonth,
  getExpenseTrackingPreferences,
  getExpenseTrackingYear,
  removeTrackedExpense,
  saveExpenseTrackingPreferences,
  saveTrackingReconciliation,
  saveTrackingReconciliations,
  updateTrackedExpense,
} from '@/services/firebase/expense-tracking.service'

export const useExpenseTrackingStore = defineStore('expense-tracking', () => {
  const month = ref(null)
  const enabledSubcategories = ref([])
  const yearMonths = ref({})
  const loading = ref(false)
  const saving = ref(false)
  const error = ref(null)
  const loadedKey = ref(null)
  const loadedPreferencesWorkspaceId = ref(null)
  const loadedYearKey = ref(null)
  let requestId = 0
  let preferencesRequestId = 0
  let yearRequestId = 0
  let pendingPreferences = null

  async function load(workspaceId, period, force = false) {
    const key = `${workspaceId}:${period}`
    if (!force && loadedKey.value === key) return loadPreferences(workspaceId)
    const currentRequest = ++requestId
    loading.value = true
    error.value = null
    try {
      const [trackingMonth] = await Promise.all([
        getExpenseTrackingMonth(workspaceId, period),
        loadPreferences(workspaceId),
      ])
      if (currentRequest !== requestId) return
      month.value = trackingMonth
      loadedKey.value = key
    } catch (loadError) {
      if (currentRequest !== requestId) return
      error.value = loadError
    } finally {
      if (currentRequest === requestId) loading.value = false
    }
  }

  async function loadPreferences(workspaceId, force = false) {
    if (!force && loadedPreferencesWorkspaceId.value === workspaceId) return
    if (!force && pendingPreferences?.workspaceId === workspaceId) {
      return pendingPreferences.promise
    }

    const currentRequest = ++preferencesRequestId
    const promise = getExpenseTrackingPreferences(workspaceId)
    pendingPreferences = { workspaceId, promise }
    try {
      const preferences = await promise
      if (currentRequest !== preferencesRequestId) return
      enabledSubcategories.value = preferences.enabledSubcategories
      loadedPreferencesWorkspaceId.value = workspaceId
    } finally {
      if (currentRequest === preferencesRequestId) pendingPreferences = null
    }
  }

  async function loadYear(workspaceId, year, force = false) {
    const key = `${workspaceId}:${year}`
    if (!force && loadedYearKey.value === key) return
    const currentRequest = ++yearRequestId
    error.value = null
    try {
      const months = await getExpenseTrackingYear(workspaceId, year)
      if (currentRequest !== yearRequestId) return
      yearMonths.value = months
      loadedYearKey.value = key
    } catch (loadError) {
      if (currentRequest !== yearRequestId) return
      error.value = loadError
      throw loadError
    }
  }

  function invalidatePreferences(workspaceId) {
    if (
      loadedPreferencesWorkspaceId.value !== workspaceId &&
      pendingPreferences?.workspaceId !== workspaceId
    ) {
      return
    }
    preferencesRequestId += 1
    yearRequestId += 1
    pendingPreferences = null
    loadedPreferencesWorkspaceId.value = null
  }

  async function savePreferences(workspaceId, categoryIds) {
    saving.value = true
    try {
      enabledSubcategories.value = await saveExpenseTrackingPreferences(workspaceId, categoryIds)
      loadedPreferencesWorkspaceId.value = workspaceId
    } finally {
      saving.value = false
    }
  }

  async function add(workspaceId, period, subcategoryId, input, memberIds, expenseItems) {
    await mutate(workspaceId, period, () =>
      createTrackedExpense(workspaceId, period, subcategoryId, input, memberIds, expenseItems),
    )
  }

  async function edit(
    workspaceId,
    period,
    subcategoryId,
    trackingEntryId,
    input,
    memberIds,
    expenseItems,
  ) {
    await mutate(workspaceId, period, () =>
      updateTrackedExpense(
        workspaceId,
        period,
        subcategoryId,
        trackingEntryId,
        input,
        memberIds,
        expenseItems,
      ),
    )
  }

  async function remove(workspaceId, period, subcategoryId, itemId) {
    await mutate(workspaceId, period, () =>
      removeTrackedExpense(workspaceId, period, subcategoryId, itemId),
    )
  }

  async function saveReconciliation(workspaceId, period, itemId, decision) {
    await mutate(workspaceId, period, () =>
      saveTrackingReconciliation(workspaceId, period, itemId, decision),
    )
  }

  async function saveReconciliations(workspaceId, period, decisions) {
    await mutate(workspaceId, period, () =>
      saveTrackingReconciliations(workspaceId, period, decisions),
    )
  }

  function itemsFor(itemIds = []) {
    const selected = new Set(itemIds)
    return (month.value?.entries || []).filter(({ itemId }) => selected.has(itemId))
  }

  function totalFor(itemIds = []) {
    return trackingTotal(itemsFor(itemIds))
  }

  function totalForItem(itemId) {
    return trackingTotal((month.value?.entries || []).filter((entry) => entry.itemId === itemId))
  }

  function total() {
    return trackingTotal(month.value?.entries || [])
  }

  async function mutate(workspaceId, period, operation) {
    const key = `${workspaceId}:${period}`
    saving.value = true
    try {
      const updatedMonth = await operation()
      if (loadedKey.value === key) month.value = updatedMonth
      if (loadedYearKey.value === `${workspaceId}:${period.slice(0, 4)}`) {
        yearMonths.value = { ...yearMonths.value, [period.slice(5, 7)]: updatedMonth }
      }
    } finally {
      saving.value = false
    }
  }

  function reset() {
    requestId += 1
    preferencesRequestId += 1
    yearRequestId += 1
    pendingPreferences = null
    month.value = null
    enabledSubcategories.value = []
    yearMonths.value = {}
    loading.value = false
    saving.value = false
    error.value = null
    loadedKey.value = null
    loadedPreferencesWorkspaceId.value = null
    loadedYearKey.value = null
  }

  return {
    month,
    yearMonths,
    enabledSubcategories,
    loading,
    saving,
    error,
    load,
    loadPreferences,
    loadYear,
    invalidatePreferences,
    savePreferences,
    add,
    edit,
    remove,
    saveReconciliation,
    saveReconciliations,
    itemsFor,
    totalFor,
    totalForItem,
    total,
    reset,
  }
})
