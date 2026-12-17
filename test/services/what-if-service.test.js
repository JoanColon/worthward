import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getModelConfig: vi.fn(),
  setDoc: vi.fn(),
}))

vi.mock('firebase/firestore', () => ({
  serverTimestamp: vi.fn(() => 'server-timestamp'),
  setDoc: mocks.setDoc,
}))
vi.mock('@/firebase/firebase', () => ({ auth: { currentUser: { uid: 'user-a' } } }))
vi.mock('@/services/firebase/model-config.service', () => ({
  getModelConfig: mocks.getModelConfig,
  modelConfigRef: vi.fn((workspaceId, configId) => ({ workspaceId, configId })),
}))

import {
  getWhatIfConfig,
  saveWhatIfSimulation,
  saveWhatIfStrategy,
} from '../../src/services/firebase/what-if.service'

describe('What If persistence', () => {
  beforeEach(() => {
    mocks.getModelConfig.mockReset()
    mocks.setDoc.mockReset().mockResolvedValue()
  })

  it('loads the Free simulation inputs without reading the Pro strategy', async () => {
    mocks.getModelConfig.mockResolvedValueOnce({
      discretionaryReductionPercent: 25,
      extraMonthlySavings: 100,
    })

    const config = await getWhatIfConfig('workspace-a', { includeStrategy: false })

    expect(mocks.getModelConfig).toHaveBeenCalledOnce()
    expect(mocks.getModelConfig).toHaveBeenCalledWith('workspace-a', 'whatIf')
    expect(config).toMatchObject({
      discretionaryReductionPercent: 25,
      extraMonthlySavings: 100,
    })
  })

  it('loads the Free inputs and Pro strategy together when both cards need them', async () => {
    mocks.getModelConfig.mockResolvedValueOnce({
      discretionaryReductionPercent: 25,
      extraMonthlySavings: 100,
    })
    mocks.getModelConfig.mockResolvedValueOnce({
      activeScenarioId: 'custom',
      scenarios: [
        {
          id: 'custom',
          name: 'Custom',
          allocation: { cash: 10, invest: 90, debt: 0 },
          investmentMix: { stockMarket: { allocation: 100, annualReturnPercent: 6 } },
        },
      ],
    })

    const config = await getWhatIfConfig('workspace-a')

    expect(config.discretionaryReductionPercent).toBe(25)
    expect(config.activeScenarioId).toBe('custom')
  })

  it('writes only the Free simulation inputs to their document', async () => {
    await saveWhatIfSimulation('workspace-a', {
      discretionaryReductionPercent: 25,
      extraMonthlySavings: 100,
    })

    expect(mocks.setDoc).toHaveBeenCalledWith(
      { workspaceId: 'workspace-a', configId: 'whatIf' },
      {
        schemaVersion: 2,
        discretionaryReductionPercent: 25,
        extraMonthlySavings: 100,
        discretionaryExpenseIds: [],
        updatedAt: 'server-timestamp',
        updatedBy: 'user-a',
      },
    )
  })

  it('persists the selected discretionary expense ids, not an aggregated amount', async () => {
    await saveWhatIfSimulation('workspace-a', {
      discretionaryReductionPercent: 0,
      extraMonthlySavings: 0,
      discretionaryExpenseIds: ['expense-1', 'expense-2', 'expense-1'],
    })

    expect(mocks.setDoc).toHaveBeenCalledWith(
      { workspaceId: 'workspace-a', configId: 'whatIf' },
      expect.objectContaining({
        extraMonthlySavings: 0,
        discretionaryExpenseIds: ['expense-1', 'expense-2'],
      }),
    )
  })

  it('persists only the volatility assumptions with each scenario, without simulation output', async () => {
    await saveWhatIfStrategy('workspace-a', {
      activeScenarioId: 'risky',
      scenarios: [
        {
          id: 'risky',
          name: 'Risky',
          investmentVolatilities: { stockMarket: 0, crypto: 120, other: 999 },
          monteCarloResult: { years: [] },
        },
      ],
    })

    const [, document] = mocks.setDoc.mock.calls[0]
    expect(document.schemaVersion).toBe(2)
    expect(document.scenarios[0].investmentVolatilities).toEqual({
      stockMarket: 0,
      realEstate: 15,
      fixedIncome: 6,
      crypto: 120,
      businessEquity: 25,
      other: 15,
    })
    expect(document.scenarios[0]).not.toHaveProperty('monteCarloResult')
  })

  it('reads scenarios stored before volatilities existed with the default assumptions', async () => {
    mocks.getModelConfig.mockResolvedValueOnce({})
    mocks.getModelConfig.mockResolvedValueOnce({
      activeScenarioId: 'old',
      scenarios: [{ id: 'old', name: 'Old', investmentReturns: { stockMarket: 9 } }],
    })

    const config = await getWhatIfConfig('workspace-a')

    expect(config.scenarios[0].investmentVolatilities.stockMarket).toBe(18)
    expect(config.scenarios[0].investmentReturns.stockMarket).toBe(9)
  })

  it('writes strategy changes to the Rules-protected Pro document', async () => {
    await saveWhatIfStrategy('workspace-a', {
      activeScenarioId: 'default',
      scenarios: [
        {
          id: 'default',
          name: 'Balanced',
          allocation: { cash: 20, invest: 60, debt: 20 },
          investmentMix: { stockMarket: { allocation: 100, annualReturnPercent: 6 } },
        },
      ],
    })

    expect(mocks.setDoc).toHaveBeenCalledWith(
      { workspaceId: 'workspace-a', configId: 'whatIfStrategies' },
      expect.objectContaining({
        schemaVersion: 2,
        activeScenarioId: 'default',
        updatedBy: 'user-a',
      }),
    )
  })
})
