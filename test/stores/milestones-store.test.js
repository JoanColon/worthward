import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const {
  modelMock,
  activateMilestoneTracking,
  calculateMilestoneProgress,
  ensureFinancialYear,
  getAchievements,
  getFinancialHistory,
  subscribeFinancialYear,
  syncMilestoneAchievements,
} = vi.hoisted(() => ({
  modelMock: { ensureLoaded: vi.fn(), current: null },
  activateMilestoneTracking: vi.fn(),
  calculateMilestoneProgress: vi.fn(),
  ensureFinancialYear: vi.fn(),
  getAchievements: vi.fn(),
  getFinancialHistory: vi.fn(),
  subscribeFinancialYear: vi.fn(),
  syncMilestoneAchievements: vi.fn(),
}))

vi.mock('@/domain/milestones/calculations', () => ({ calculateMilestoneProgress }))
vi.mock('@/services/firebase/achievements.service', () => ({
  activateMilestoneTracking,
  getAchievements,
  milestoneConfirmationDueAt: vi.fn(() => null),
  syncMilestoneAchievements,
}))
vi.mock('@/services/firebase/history.service', () => ({ getFinancialHistory }))
vi.mock('@/services/firebase/financial-years.service', () => ({
  ensureFinancialYear,
  subscribeFinancialYear,
}))
// The milestones store reads the current situation only from the Financial Model.
vi.mock('@/composables/useFinancialModel', async () => {
  const { computed, ref } = await import('vue')
  const workspaceId = ref(null)
  const plan = ref({
    schemaVersion: 2,
    year: 2026,
    months: Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [
        String(index + 1).padStart(2, '0'),
        { marker: 'plan' },
      ]),
    ),
  })
  modelMock.plan = plan.value
  const model = {
    workspaceId,
    plan,
    isPending: computed(() => false),
    hasError: computed(() => false),
    error: computed(() => null),
    ensureLoaded: (id, options) => {
      workspaceId.value = id
      return modelMock.ensureLoaded(id, options)
    },
  }
  return { useFinancialModel: () => model }
})

import { currentFinancialMonth } from '../../functions/shared/positions/annual-projection.js'
import { useMilestonesStore } from '../../src/stores/milestones-store'
import { useWorkspaceStore } from '../../src/stores/workspace-store'

function deliverYear(value) {
  subscribeFinancialYear.mockImplementation((_workspaceId, _year, next) => {
    next(value, { exists: true, fromCache: false })
    return vi.fn()
  })
}

describe('milestones store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    modelMock.ensureLoaded.mockReset().mockResolvedValue([])
    ensureFinancialYear.mockReset().mockResolvedValue({})
    subscribeFinancialYear.mockReset()
    deliverYear({ year: 2026, months: {} })
    getFinancialHistory.mockReset().mockResolvedValue([{ year: 2025, months: {} }])
    getAchievements.mockReset().mockResolvedValue([])
    activateMilestoneTracking.mockReset().mockResolvedValue({
      achievements: [],
      milestoneTracking: { status: 'active', activatedAt: new Date() },
    })
    syncMilestoneAchievements.mockReset().mockResolvedValue([])
    calculateMilestoneProgress.mockReset().mockReturnValue([
      {
        id: 'safety_1_month',
        family: 'safety',
        progress: 0.5,
        reached: false,
        achieved: false,
      },
    ])
  })

  it('shares a cached workspace load between consumers', async () => {
    const store = useMilestonesStore()

    await store.load('workspace-a')
    await store.load('workspace-a')

    expect(getFinancialHistory).toHaveBeenCalledTimes(1)
    expect(getAchievements).toHaveBeenCalledTimes(1)
    expect(store.progress).toHaveLength(1)
  })

  it('reflects a historical correction in the shared history without touching the model', async () => {
    const store = useMilestonesStore()
    await store.load('workspace-a')
    const plan = store.financialYear
    const corrected = [
      { year: 2025, months: { 10: { positionStatus: 'closed', marker: 'corrected' } } },
    ]
    getFinancialHistory.mockResolvedValueOnce(corrected)
    modelMock.ensureLoaded.mockClear()

    await store.refreshHistory()

    expect(store.historyDocuments).toEqual(corrected)
    expect(store.progressDocuments.find((document) => document.year === 2025)).toEqual(corrected[0])
    // Current situation and plan are independent of history: no model reload, same plan object.
    expect(store.financialYear).toBe(plan)
    expect(modelMock.ensureLoaded).not.toHaveBeenCalled()
  })

  it('ignores a history refresh that resolves after the workspace changed', async () => {
    const store = useMilestonesStore()
    await store.load('workspace-a')
    let resolveRead
    getFinancialHistory.mockReturnValueOnce(new Promise((resolve) => (resolveRead = resolve)))

    const pending = store.refreshHistory()
    store.reset()
    resolveRead([{ year: 2025, months: { stale: true } }])
    await pending

    expect(store.historyDocuments).toEqual([])
  })

  it('clears milestone state when the application resets', async () => {
    const store = useMilestonesStore()

    await store.load('workspace-a')
    store.reset()

    expect(store.achievements).toEqual([])
    expect(store.historyDocuments).toEqual([])
    expect(store.progress).toEqual([])
  })

  it('clears loading state and can retry when the initial financial load fails', async () => {
    getFinancialHistory.mockRejectedValueOnce(new Error('Temporary Firestore error'))
    const store = useMilestonesStore()

    await store.load('workspace-a')
    expect(store.historyError).toBeTruthy()
    expect(store.historyLoading).toBe(false)
    expect(store.achievementsLoading).toBe(false)

    await store.load('workspace-a', true)

    expect(getFinancialHistory).toHaveBeenCalledTimes(2)
    expect(store.historyError).toBeNull()
    expect(store.progress).toHaveLength(1)
  })

  it('keeps setup progress as a preview until tracking is explicitly activated', async () => {
    const workspaceStore = useWorkspaceStore()
    workspaceStore.workspaces = [{ id: 'workspace-a', milestoneTracking: { status: 'setup' } }]
    calculateMilestoneProgress.mockReturnValue([
      {
        id: 'safety_1_month',
        family: 'safety',
        reached: true,
        currentValue: 2,
        achieved: false,
      },
    ])
    const store = useMilestonesStore()

    await store.load('workspace-a')

    expect(store.trackingActive).toBe(false)
    expect(syncMilestoneAchievements).not.toHaveBeenCalled()

    await store.activateTracking()

    expect(activateMilestoneTracking).toHaveBeenCalledWith(
      'workspace-a',
      expect.arrayContaining([expect.objectContaining({ id: 'safety_1_month', reached: true })]),
      [],
    )
    expect(store.trackingActive).toBe(true)
  })

  it('composes the current year from the live record of the Tracker, not the history read', async () => {
    const live = { year: 2026, months: { '01': { marker: 'live', positionStatus: 'closed' } } }
    deliverYear(live)
    getFinancialHistory.mockResolvedValue([{ year: 2026, months: { '01': { marker: 'history' } } }])
    const store = useMilestonesStore()

    await store.load('workspace-a')
    await vi.waitFor(() => expect(store.progressDocuments.at(-1).months['01']).toBeDefined())

    expect(store.progressDocuments.at(-1).months['01']).toEqual(live.months['01'])
    expect(store.progressDocuments.at(-1).months['12']).toMatchObject({ marker: 'plan' })
  })

  it('exposes the recorded history with the live current year and no model estimates', async () => {
    const live = { year: 2026, months: { '01': { marker: 'live', positionStatus: 'closed' } } }
    const older = { year: 2025, months: { 12: { marker: 'old', positionStatus: 'closed' } } }
    deliverYear(live)
    getFinancialHistory.mockResolvedValue([
      older,
      { year: 2026, months: { '01': { marker: 'history' } } },
    ])
    const store = useMilestonesStore()

    await store.load('workspace-a')
    await vi.waitFor(() => expect(store.recordedHistory.at(-1).months['01'].marker).toBe('live'))

    expect(store.recordedHistory).toEqual([older, live])
    expect(store.recordedHistory.at(-1).months['12']).toBeUndefined()
  })

  it('shows live model positions for the open month while keeping the record flows', async () => {
    const month = currentFinancialMonth()
    const livePositions = {
      assets: { marker: 'live-assets' },
      liabilities: { marker: 'live-debt' },
    }
    const planMonth = modelMock.plan.months[month]
    Object.assign(planMonth, livePositions)
    const recorded = {
      year: 2026,
      months: {
        [month]: {
          positionStatus: 'current',
          assets: { marker: 'stale-assets' },
          liabilities: { marker: 'stale-debt' },
          expenses: { marker: 'reconciled-expenses' },
          income: { marker: 'recorded-income' },
        },
      },
    }
    deliverYear(recorded)
    getFinancialHistory.mockResolvedValue([recorded])
    const store = useMilestonesStore()

    try {
      await store.load('workspace-a')
      await vi.waitFor(() => expect(store.progressDocuments.at(-1).months[month]).toBeDefined())

      expect(store.progressDocuments.at(-1).months[month]).toEqual({
        positionStatus: 'current',
        ...livePositions,
        expenses: { marker: 'reconciled-expenses' },
        income: { marker: 'recorded-income' },
      })
    } finally {
      delete planMonth.assets
      delete planMonth.liabilities
    }
  })

  it('loads frozen demo achievements without maintenance or synchronization', async () => {
    const workspaceStore = useWorkspaceStore()
    workspaceStore.workspaces = [{ id: 'worthward_demo', milestoneTracking: { status: 'active' } }]
    const store = useMilestonesStore()

    await store.load('worthward_demo')

    expect(subscribeFinancialYear.mock.calls[0].slice(0, 2)).toEqual(['worthward_demo', 2026])
    expect(modelMock.ensureLoaded).toHaveBeenCalledWith('worthward_demo', { force: false })
    expect(ensureFinancialYear).not.toHaveBeenCalled()
    expect(syncMilestoneAchievements).not.toHaveBeenCalled()
  })
})
