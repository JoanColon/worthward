import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { composeCurrentYear } from '../../functions/shared/positions/annual-plan.js'
import {
  currentFinancialMonth,
  currentFinancialYear,
} from '../../functions/shared/positions/annual-projection.js'
import { withCurrentPosition } from '@/domain/financial/history'
import { primaryHomeMortgageLiabilityIds } from '@/domain/financial/investable-wealth'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import {
  activateMilestoneTracking as activateMilestoneTrackingDocuments,
  getAchievements,
  milestoneConfirmationDueAt,
  syncMilestoneAchievements,
} from '@/services/firebase/achievements.service'
import { getFinancialHistory } from '@/services/firebase/history.service'
import { useAssetsStore } from '@/stores/assets-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import {
  financialMonthForWorkspace,
  financialYearForWorkspace,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'

export const useMilestonesStore = defineStore('milestones', () => {
  const assetsStore = useAssetsStore()
  const model = useFinancialModel()
  const financialYearsStore = useFinancialYearsStore()
  const liabilitiesStore = useLiabilitiesStore()
  const workspaceStore = useWorkspaceStore()
  const workspaceId = ref(null)
  const loadedKey = ref(null)
  const currentYear = ref(currentFinancialYear())
  const currentMonth = ref(currentFinancialMonth())
  const historyDocuments = ref([])
  const achievements = ref([])
  const historyLoading = ref(false)
  const achievementsLoading = ref(false)
  const historyError = ref(null)
  const achievementsError = ref(null)
  const achievementsReady = ref(false)
  const achievementSyncing = ref(false)
  const activationLoading = ref(false)
  let requestId = 0
  let achievementSyncPending = false
  let confirmationTimer = null

  // The current situation (positions, cost of life) comes only from the Financial Model.
  const financialYear = computed(() =>
    workspaceId.value && model.workspaceId.value === workspaceId.value ? model.plan.value : null,
  )
  const recordedCurrentYear = computed(() =>
    workspaceId.value ? financialYearsStore.get(workspaceId.value, currentYear.value) : null,
  )
  // Recorded history as stored: the read history with the live record of the current year.
  // Nothing is estimated or completed from the model.
  const recordedHistory = computed(() => {
    const live = recordedCurrentYear.value
    if (!live) return historyDocuments.value
    const year = Number(live.year || live.id)
    return [
      ...historyDocuments.value.filter(
        (document) => Number(document?.year || document?.id) !== year,
      ),
      live,
    ]
  })
  // Progress composition (D-9): recorded months through the open month plus model estimates.
  const progressDocuments = computed(() => {
    if (!financialYear.value) return historyDocuments.value
    const year = Number(financialYear.value.year)
    // The live record (kept current by the Tracker and the backend) wins over the history read.
    const recorded =
      recordedCurrentYear.value ||
      historyDocuments.value.find((document) => Number(document?.year || document?.id) === year)
    // Positions of the open month are the live ones (as in the Dashboard); the record keeps its
    // flows and reconciliations.
    return withCurrentPosition(
      [
        ...historyDocuments.value.filter(
          (document) => Number(document?.year || document?.id) !== year,
        ),
        composeCurrentYear({ recorded, plan: financialYear.value, month: currentMonth.value }),
      ],
      financialYear.value,
      currentMonth.value,
    )
  })
  const workspace = computed(
    () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
  )
  const trackingActive = computed(() => workspace.value?.milestoneTracking?.status === 'active')
  const liabilities = computed(() => liabilitiesStore.itemsForCategory('mortgage'))
  const realEstateAssets = computed(() => assetsStore.itemsForCategory('real_estate'))
  const excludedLiabilityIds = computed(() =>
    primaryHomeMortgageLiabilityIds(realEstateAssets.value),
  )
  const progress = computed(() => {
    if (!financialYear.value || !achievementsReady.value) return []
    return calculateMilestoneProgress({
      financialYear: financialYear.value,
      financialHistory: historyDocuments.value,
      liabilities: liabilities.value,
      excludedLiabilityIds: excludedLiabilityIds.value,
      achievements: trackingActive.value ? achievements.value : [],
      month: currentMonth.value,
    })
  })
  const loading = computed(
    () =>
      model.isPending.value ||
      assetsStore.loading ||
      liabilitiesStore.loading ||
      historyLoading.value ||
      achievementsLoading.value,
  )
  const error = computed(
    () =>
      (model.hasError.value && model.error.value) || historyError.value || achievementsError.value,
  )

  watch([financialYear, liabilities, excludedLiabilityIds, trackingActive], () =>
    syncAchievements(progress.value),
  )

  async function load(id, force = false) {
    if (!id) return

    const year = financialYearForWorkspace(id, currentFinancialYear())
    const month = financialMonthForWorkspace(id, currentFinancialMonth())
    const key = `${id}:${year}-${month}`
    workspaceId.value = id
    currentYear.value = year
    currentMonth.value = month

    // Recorded months of the current year follow the Tracker live; never blocks the model.
    void financialYearsStore.load(id, year, force).catch(() => {})

    if (!force && loadedKey.value === key) {
      await model.ensureLoaded(id).catch(() => {})
      await syncAchievements(progress.value)
      return
    }

    const currentRequest = ++requestId
    historyDocuments.value = []
    achievements.value = []
    historyError.value = null
    achievementsError.value = null
    achievementsReady.value = false
    historyLoading.value = true
    achievementsLoading.value = true

    try {
      await model.ensureLoaded(id, { force }).catch(() => {})
      const [historyResult, achievementsResult] = await Promise.allSettled([
        getFinancialHistory(id),
        getAchievements(id),
      ])
      if (currentRequest !== requestId) return

      if (historyResult.status === 'fulfilled') historyDocuments.value = historyResult.value
      else historyError.value = historyResult.reason
      if (achievementsResult.status === 'fulfilled') {
        achievements.value = achievementsResult.value
        achievementsReady.value = true
      } else achievementsError.value = achievementsResult.reason

      loadedKey.value = key
      await syncAchievements(progress.value)
    } finally {
      if (currentRequest === requestId) {
        historyLoading.value = false
        achievementsLoading.value = false
      }
    }
  }

  // Re-reads the recorded history after an explicit historical correction. It keeps the current
  // list visible while loading and feeds Progress, Dashboard history and Milestones alike.
  async function refreshHistory() {
    const id = workspaceId.value
    if (!id) return
    const documents = await getFinancialHistory(id)
    if (workspaceId.value === id) historyDocuments.value = documents
  }

  async function syncAchievements(currentProgress) {
    if (isDemoWorkspaceId(workspaceId.value)) return
    if (!trackingActive.value || !currentProgress.length) return
    if (achievementSyncing.value) {
      achievementSyncPending = true
      return
    }

    const activeWorkspaceId = workspaceId.value
    achievementSyncing.value = true
    try {
      const resolved = await syncMilestoneAchievements(
        activeWorkspaceId,
        currentProgress,
        achievements.value,
      )
      if (workspaceId.value !== activeWorkspaceId) return
      achievements.value = resolved
    } catch (syncError) {
      achievementsError.value = syncError
    } finally {
      achievementSyncing.value = false
      schedulePendingConfirmation()
      if (achievementSyncPending) {
        achievementSyncPending = false
        syncAchievements(progress.value)
      }
    }
  }

  function revalidateAchievements() {
    if (isDemoWorkspaceId(workspaceId.value)) return Promise.resolve()
    if (!workspaceId.value || !achievementsReady.value) return Promise.resolve()
    return syncAchievements(progress.value)
  }

  function schedulePendingConfirmation() {
    clearTimeout(confirmationTimer)
    confirmationTimer = null
    if (!trackingActive.value || isDemoWorkspaceId(workspaceId.value)) return

    const nextDueAt = achievements.value
      .filter(({ status }) => status === 'pending')
      .map(({ qualifiedAt }) => milestoneConfirmationDueAt(qualifiedAt))
      .filter((dueAt) => dueAt !== null)
      .sort((left, right) => left - right)[0]
    if (nextDueAt == null) return

    confirmationTimer = setTimeout(
      () => {
        confirmationTimer = null
        revalidateAchievements()
      },
      Math.max(0, nextDueAt - Date.now()),
    )
  }

  async function activateTracking() {
    if (isDemoWorkspaceId(workspaceId.value)) return
    if (!workspaceId.value || trackingActive.value || activationLoading.value) return

    const activeWorkspaceId = workspaceId.value
    activationLoading.value = true
    achievementsError.value = null
    try {
      const result = await activateMilestoneTrackingDocuments(
        activeWorkspaceId,
        progress.value,
        achievements.value,
      )
      if (workspaceId.value !== activeWorkspaceId) return
      achievements.value = result.achievements
      workspaceStore.setMilestoneTracking(activeWorkspaceId, result.milestoneTracking)
    } catch (activationError) {
      achievementsError.value = activationError
      throw activationError
    } finally {
      activationLoading.value = false
    }
  }

  function reset() {
    requestId += 1
    achievementSyncPending = false
    clearTimeout(confirmationTimer)
    confirmationTimer = null
    workspaceId.value = null
    loadedKey.value = null
    currentYear.value = currentFinancialYear()
    currentMonth.value = currentFinancialMonth()
    historyDocuments.value = []
    achievements.value = []
    historyLoading.value = false
    achievementsLoading.value = false
    historyError.value = null
    achievementsError.value = null
    achievementsReady.value = false
    achievementSyncing.value = false
    activationLoading.value = false
  }

  return {
    achievements,
    achievementsLoading,
    activateTracking,
    activationLoading,
    currentMonth,
    currentYear,
    error,
    financialYear,
    progressDocuments,
    historyDocuments,
    recordedHistory,
    historyError,
    historyLoading,
    refreshHistory,
    liabilities,
    realEstateAssets,
    excludedLiabilityIds,
    load,
    loading,
    progress,
    revalidateAchievements,
    reset,
    trackingActive,
  }
})
