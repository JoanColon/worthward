import { ref } from 'vue'
import { defineStore } from 'pinia'
import {
  createTrackedExpense,
  getExpenseTrackingPreferences,
  removeTrackedExpense,
  saveTrackingReconciliations,
  subscribeExpenseTrackingMonth,
  updateTrackedExpense,
} from '@/services/firebase/expense-tracking.service'
import { watchDocument } from '@/stores/live-document'

export const useExpenseTrackingStore = defineStore('expense-tracking', () => {
  const month = ref(null)
  const enabledSubcategories = ref([])
  const loading = ref(false)
  const saving = ref(false)
  const error = ref(null)
  const loadedPreferencesWorkspaceId = ref(null)
  let monthWatch = null
  let mutationEpoch = 0
  let preferencesRequestId = 0
  let pendingPreferences = null

  /** Loads one month and keeps it live, so it is not read again while it stays selected. */
  async function load(workspaceId, period) {
    const key = `${workspaceId}:${period}`
    if (monthWatch?.key !== key) watchMonth(workspaceId, period, key)
    const watch = monthWatch
    error.value = null
    try {
      await Promise.all([watch.ready, loadPreferences(workspaceId)])
    } catch (loadError) {
      if (!monthWatch || monthWatch === watch) error.value = loadError
    } finally {
      if (!monthWatch || monthWatch === watch) loading.value = false
    }
  }

  function watchMonth(workspaceId, period, key) {
    stopMonthWatch()
    month.value = null
    loading.value = true
    monthWatch = {
      key,
      ...watchDocument(
        (next, fail) => subscribeExpenseTrackingMonth(workspaceId, period, next, fail),
        {
          onValue: (value) => {
            month.value = value
          },
          // A later load subscribes again.
          onError: (watchError) => {
            monthWatch = null
            error.value = watchError
          },
        },
      ),
    }
  }

  function stopMonthWatch() {
    monthWatch?.stop()
    monthWatch = null
  }

  /** Releases the month of a workspace that the user can no longer read. */
  function stopWorkspace(workspaceId) {
    if (!monthWatch?.key.startsWith(`${workspaceId}:`)) return
    stopMonthWatch()
    month.value = null
    loading.value = false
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

  // Only accept the confirmed server selection for the workspace still being displayed.
  function acceptCommittedPreferences(workspaceId, subcategories) {
    if (loadedPreferencesWorkspaceId.value !== workspaceId) return
    preferencesRequestId += 1
    pendingPreferences = null
    enabledSubcategories.value = subcategories
  }

  function invalidatePreferences(workspaceId) {
    if (
      loadedPreferencesWorkspaceId.value !== workspaceId &&
      pendingPreferences?.workspaceId !== workspaceId
    ) {
      return
    }
    preferencesRequestId += 1
    pendingPreferences = null
    loadedPreferencesWorkspaceId.value = null
  }

  async function add(workspaceId, period, subcategoryId, input, memberIds, expenseItems) {
    await mutate(() =>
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
    await mutate(() =>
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
    await mutate(() => removeTrackedExpense(workspaceId, period, subcategoryId, itemId))
  }

  async function saveReconciliations(
    workspaceId,
    period,
    decisions,
    expected,
    confirmedZeroItemIds,
  ) {
    await mutate(() =>
      saveTrackingReconciliations(workspaceId, period, decisions, expected, confirmedZeroItemIds),
    )
  }

  async function mutate(operation) {
    if (saving.value) throw new Error('A tracking operation is already in progress')
    const epoch = mutationEpoch
    saving.value = true
    try {
      await operation()
    } finally {
      if (epoch === mutationEpoch) saving.value = false
    }
  }

  function reset() {
    mutationEpoch += 1
    preferencesRequestId += 1
    pendingPreferences = null
    stopMonthWatch()
    month.value = null
    enabledSubcategories.value = []
    loading.value = false
    saving.value = false
    error.value = null
    loadedPreferencesWorkspaceId.value = null
  }

  return {
    month,
    enabledSubcategories,
    loading,
    saving,
    error,
    load,
    loadPreferences,
    acceptCommittedPreferences,
    invalidatePreferences,
    add,
    edit,
    remove,
    saveReconciliations,
    stopWorkspace,
    reset,
  }
})
