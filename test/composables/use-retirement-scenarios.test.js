import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  strategies: vi.fn(),
  writeStrategies: vi.fn(),
}))
const workspaceId = ref('home')
const selectedMemberId = ref('all')
vi.mock('@/services/firebase/retirement-scenarios.service', () => ({
  getRetirementScenarios: mocks.read,
  saveRetirementScenarios: mocks.write,
}))
vi.mock('@/services/firebase/what-if.service', () => ({
  getWhatIfConfig: mocks.strategies,
  saveWhatIfStrategy: mocks.writeStrategies,
  saveWhatIfSimulation: vi.fn(),
}))
vi.mock('@/composables/useWorkspaceContext', () => ({
  useWorkspaceContext: () => ({ workspaceId, selectedMemberId }),
}))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }))
vi.mock('@/composables/useFinancialModel', () => ({
  useFinancialModel: () => ({ plan: ref(null) }),
}))
vi.mock('@/stores/assets-store', () => ({ useAssetsStore: () => ({ itemsForCategory: () => [] }) }))
vi.mock('@/stores/liabilities-store', () => ({ useLiabilitiesStore: () => ({ allItems: [] }) }))

import { useRetirementPlan } from '@/composables/useRetirementPlan'
import { normalizeRetirementScenariosConfig } from '@/domain/financial/retirement-scenarios'
import { useRetirementScenariosStore } from '@/stores/retirement-scenarios-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { normalizeWhatIfConfig } from '../../functions/shared/plan/what-if.js'

describe('Retirement scenarios of a workspace', () => {
  let store
  let whatIfStore
  let onSaveError
  let plan
  let scenarios

  async function open(id) {
    workspaceId.value = id
    await Promise.all([store.load(id), whatIfStore.load(id)])
  }

  beforeEach(async () => {
    let clock = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => ++clock)
    setActivePinia(createPinia())
    selectedMemberId.value = 'all'
    mocks.read.mockReset().mockImplementation(async () => normalizeRetirementScenariosConfig({}))
    mocks.write.mockReset().mockResolvedValue()
    mocks.writeStrategies.mockReset().mockResolvedValue()
    mocks.strategies.mockReset().mockResolvedValue(
      normalizeWhatIfConfig({
        activeScenarioId: 'balanced',
        scenarios: [
          { id: 'balanced', name: 'Balanced', horizonYears: 10 },
          { id: 'bold', name: 'Bold', horizonYears: 20 },
        ],
      }),
    )
    store = useRetirementScenariosStore()
    whatIfStore = useWhatIfStore()
    onSaveError = vi.fn()
    plan = useRetirementPlan({ onSaveError })
    scenarios = plan.scenarios
    await open('home')
  })

  it('writes nothing until something changes, then fixes the accumulation shown', async () => {
    expect(scenarios.strategyScenario.value.id).toBe('balanced')
    expect(mocks.write).not.toHaveBeenCalled()
    await plan.update({ years: 40 })
    await whatIfStore.saveStrategy('home', { activeScenarioId: 'bold' })
    expect(scenarios.strategyScenario.value.id).toBe('balanced')
    expect(plan.state.value.years).toBe(40)
  })

  it('creates linked scenarios, duplicates independent ones, renames and deletes', async () => {
    await plan.update({ annualCost: 30_000 })
    await scenarios.duplicate('Copy')
    await plan.update({ annualCost: 50_000 })
    await scenarios.selectStrategyScenario('bold')
    await scenarios.select('default')
    expect(plan.state.value.annualCost).toBe(30_000)
    expect(scenarios.strategyScenario.value.id).toBe('balanced')

    await scenarios.add('New')
    expect(plan.state.value.annualCost).toBeNull()
    await scenarios.rename('Renamed')
    expect(scenarios.scenarios.value.map(({ name }) => name)).toEqual([
      'Retirement plan',
      'Copy',
      'Renamed',
    ])
    await scenarios.remove()
    await scenarios.remove()
    expect(scenarios.activeScenario.value.name).toBe('Copy')
    expect(plan.state.value.annualCost).toBe(50_000)
    // The last one stays.
    expect(await scenarios.remove()).toBe(false)
    // Your Strategy never changes.
    expect(mocks.writeStrategies).not.toHaveBeenCalled()
    expect(whatIfStore.config.activeScenarioId).toBe('balanced')
  })

  it('keeps at most ten scenarios', async () => {
    for (let index = 0; index < 9; index += 1) expect(await scenarios.add('x')).toBe(true)
    expect(await scenarios.duplicate('x')).toBe(false)
    expect(scenarios.scenarios.value).toHaveLength(10)
  })

  it('never applies the amounts of one scope to another', async () => {
    await plan.update({ startingPortfolio: 700_000 })
    selectedMemberId.value = 'ana'
    expect(plan.state.value.startingPortfolio).toBeNull()
    await plan.update({ years: 20 })
    selectedMemberId.value = 'all'
    expect(plan.state.value).toMatchObject({ startingPortfolio: 700_000, years: 30 })
  })

  it('stops the projection when the accumulation scenario is deleted, until another is chosen', async () => {
    await scenarios.selectStrategyScenario('bold')
    await plan.update({ retirementYear: 2060 })
    expect(plan.plan.value.reason).not.toBe('strategyScenarioDeleted')
    await whatIfStore.saveStrategy('home', {
      scenarios: whatIfStore.config.scenarios.filter(({ id }) => id !== 'bold'),
    })
    expect(plan.plan.value).toEqual({ status: 'unavailable', reason: 'strategyScenarioDeleted' })
    expect(plan.issues.value).toMatchObject([{ id: 'strategyScenarioDeleted', level: 'error' }])
    // Editing something else does not choose one.
    await scenarios.rename('Orphan')
    expect(scenarios.strategyScenario.value).toBeNull()

    await scenarios.selectStrategyScenario('balanced')
    expect(plan.plan.value).toMatchObject({ year: 2060, yearSource: 'manual' })
  })

  it('goes back to what is saved and says so when a save fails', async () => {
    await plan.update({ years: 40 })
    mocks.write.mockRejectedValue(new Error('denied'))
    const saves = [plan.update({ years: 20 }), plan.update({ years: 50 })]
    expect(plan.state.value.years).toBe(50)
    await Promise.all(saves)
    expect(plan.state.value.years).toBe(40)
    expect(onSaveError).toHaveBeenCalled()
  })

  it('only writes the last of several quick edits', async () => {
    await Promise.all([1, 2, 3].map((rate) => plan.update({ targetWithdrawalRatePercent: rate })))
    expect(mocks.write).toHaveBeenCalledTimes(1)
    expect(mocks.write.mock.calls[0][1].scenarios[0].hypotheses.all).toMatchObject({
      targetWithdrawalRatePercent: 3,
    })
  })

  it('keeps workspaces apart, also with a save on its way', async () => {
    const pending = plan.update({ years: 40 })
    await open('other')
    expect(plan.state.value.years).toBe(30)
    await plan.update({ years: 20 })
    await pending
    expect(plan.state.value.years).toBe(20)
    expect(mocks.write.mock.calls.map(([id]) => id).sort()).toEqual(['home', 'other'])
  })

  it('changes the demo only in memory', async () => {
    await open('worthward_demo')
    await scenarios.duplicate('Mine')
    await plan.update({ years: 40 })
    expect(scenarios.activeScenario.value.name).toBe('Mine')
    expect(plan.state.value.years).toBe(40)
    expect(mocks.write).not.toHaveBeenCalled()
  })
})
