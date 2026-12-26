import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getModelConfig: vi.fn(), setDoc: vi.fn() }))
vi.mock('firebase/firestore', () => ({
  serverTimestamp: () => 'server-timestamp',
  setDoc: mocks.setDoc,
}))
vi.mock('@/firebase/firebase', () => ({ auth: { currentUser: { uid: 'user-a' } } }))
vi.mock('@/services/firebase/model-config.service', () => ({
  getModelConfig: mocks.getModelConfig,
  modelConfigRef: (workspaceId, configId) => ({ workspaceId, configId }),
}))

import {
  getRetirementScenarios,
  saveRetirementScenarios,
} from '../../src/services/firebase/retirement-scenarios.service'

const scenario = { id: 'a', name: 'A', strategyScenarioId: 's', hypotheses: {} }

describe('Retirement scenarios persistence', () => {
  beforeEach(() => {
    mocks.getModelConfig.mockReset()
    mocks.setDoc.mockReset().mockResolvedValue()
  })

  it('writes its own document, only with the inputs', async () => {
    await saveRetirementScenarios('workspace-a', {
      activeScenarioId: 'a',
      scenarios: [{ ...scenario, monteCarloResult: {} }],
    })
    expect(mocks.setDoc).toHaveBeenCalledWith(
      { workspaceId: 'workspace-a', configId: 'retirementScenarios' },
      {
        schemaVersion: 1,
        activeScenarioId: 'a',
        scenarios: [scenario],
        updatedAt: 'server-timestamp',
        updatedBy: 'user-a',
      },
    )
  })

  it('never writes the demo workspace', async () => {
    await expect(
      saveRetirementScenarios('worthward_demo', { scenarios: [scenario] }),
    ).rejects.toThrow()
    expect(mocks.setDoc).not.toHaveBeenCalled()
  })

  it('reads version 1 only', async () => {
    mocks.getModelConfig.mockResolvedValueOnce({ schemaVersion: 1, scenarios: [scenario] })
    expect((await getRetirementScenarios('workspace-a')).scenarios).toEqual([scenario])
    mocks.getModelConfig.mockResolvedValueOnce({ schemaVersion: 2, scenarios: [scenario] })
    await expect(getRetirementScenarios('workspace-a')).rejects.toThrow('version')
  })
})
