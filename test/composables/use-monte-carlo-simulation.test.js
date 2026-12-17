import { describe, expect, it } from 'vitest'
import { effectScope, ref } from 'vue'
import { useMonteCarloSimulation } from '../../src/composables/useMonteCarloSimulation.js'
import { buildStrategyCalculationContext } from '../../src/domain/financial/calculation-context.js'
import { DEFAULT_MONTE_CARLO_SEED } from '../../functions/shared/plan/monte-carlo.js'

function setup() {
  const inputs = ref({
    workspaceId: 'workspace-a',
    memberId: 'all',
    simulation: {
      startingPosition: { cash: 1000, investmentBalances: { stockMarket: 5000 } },
      scenario: {
        id: 'base',
        allocation: { cash: 20, invest: 80, debt: 0 },
        investmentMix: { stockMarket: { allocation: 100 } },
        investmentReturns: { stockMarket: 7 },
        investmentVolatilities: { stockMarket: 18 },
        horizonYears: 20,
      },
      simulatedMonthlySavings: 500,
    },
  })
  const workers = []
  const createWorker = () => {
    const worker = {
      messages: [],
      terminated: false,
      postMessage(message) {
        structuredClone(message)
        this.messages.push(message)
      },
      terminate() {
        this.terminated = true
      },
      reply(result = { years: [] }) {
        this.onmessage({ data: { ok: true, result } })
      },
    }
    workers.push(worker)
    return worker
  }
  const scope = effectScope()
  let seed = 100
  const simulation = scope.run(() =>
    useMonteCarloSimulation({
      inputs: () => inputs.value,
      createWorker,
      createSeed: () => (seed += 1),
    }),
  )
  return { inputs, workers, scope, ...simulation }
}

describe('useMonteCarloSimulation', () => {
  it('does not simulate until it is opened', () => {
    const { inputs, workers, status } = setup()
    inputs.value.simulation.scenario.horizonYears = 30
    expect(workers).toHaveLength(0)
    expect(status.value).toBe('idle')
  })

  it('runs on open with the default seed and publishes the aggregate', () => {
    const { workers, status, result, open } = setup()
    open()
    expect(status.value).toBe('running')
    expect(workers[0].messages[0]).toMatchObject({
      seed: DEFAULT_MONTE_CARLO_SEED,
      simulatedMonthlySavings: 500,
    })
    workers[0].reply({ years: [1] })
    expect(status.value).toBe('ready')
    expect(result.value).toEqual({ years: [1] })
    expect(workers[0].terminated).toBe(true)
  })

  it('reuses the result when reopened with unchanged inputs', () => {
    const { workers, open, close, status } = setup()
    open()
    workers[0].reply()
    close()
    open()
    expect(workers).toHaveLength(1)
    expect(status.value).toBe('ready')
  })

  it('uses a different seed to run again', () => {
    const { workers, open, runAgain } = setup()
    open()
    workers[0].reply()
    runAgain()
    expect(workers[1].messages[0].seed).toBe(101)
  })

  it.each([
    ['the workspace', (value) => (value.workspaceId = 'workspace-b')],
    ['the selected member', (value) => (value.memberId = 'member-1')],
    ['the active scenario', (value) => (value.simulation.scenario.id = 'other')],
    ['a starting balance', (value) => (value.simulation.startingPosition.cash = 2000)],
    ['the allocation', (value) => (value.simulation.scenario.allocation.invest = 70)],
    ['the investment mix', (value) => (value.simulation.scenario.investmentMix.crypto = 1)],
    ['a return', (value) => (value.simulation.scenario.investmentReturns.stockMarket = 6)],
    ['a volatility', (value) => (value.simulation.scenario.investmentVolatilities.stockMarket = 0)],
    ['the horizon', (value) => (value.simulation.scenario.horizonYears = 10)],
  ])('discards the result when %s changes, without re-running by itself', (_name, change) => {
    const { inputs, workers, open, status, result } = setup()
    open()
    workers[0].reply()
    change(inputs.value)
    inputs.value = { ...inputs.value }
    expect(result.value).toBeNull()
    expect(status.value).toBe('stale')
    expect(workers).toHaveLength(1)
  })

  it('keeps the result when the inputs are rebuilt with the same content', () => {
    const { inputs, workers, open, status } = setup()
    open()
    workers[0].reply()
    inputs.value = structuredClone(JSON.parse(JSON.stringify(inputs.value)))
    expect(status.value).toBe('ready')
  })

  it('cancels a run in flight when inputs change and ignores its late reply', () => {
    const { inputs, workers, open, status, result } = setup()
    open()
    inputs.value = { ...inputs.value, workspaceId: 'workspace-b' }
    expect(workers[0].terminated).toBe(true)
    workers[0].reply({ years: ['from workspace-a'] })
    expect(result.value).toBeNull()
    expect(status.value).toBe('stale')
  })

  it('ignores the reply of a run superseded by another', () => {
    const { workers, open, runAgain, result } = setup()
    open()
    runAgain()
    workers[0].reply({ years: ['old'] })
    expect(result.value).toBeNull()
    workers[1].reply({ years: ['new'] })
    expect(result.value).toEqual({ years: ['new'] })
  })

  it('terminates the worker on close and on scope disposal', () => {
    const first = setup()
    first.open()
    first.close()
    expect(first.workers[0].terminated).toBe(true)
    expect(first.status.value).toBe('idle')

    const second = setup()
    second.open()
    second.scope.stop()
    expect(second.workers[0].terminated).toBe(true)
  })

  it('reports worker failures and can retry', () => {
    const { workers, open, runAgain, status } = setup()
    const original = console.error
    console.error = () => {}
    try {
      open()
      workers[0].onmessage({ data: { ok: false, message: 'boom' } })
      expect(status.value).toBe('error')
      runAgain()
      workers[1].onerror(new Error('crashed'))
      expect(status.value).toBe('error')
      runAgain()
      workers[2].reply()
      expect(status.value).toBe('ready')
    } finally {
      console.error = original
    }
  })
})

describe('Monte Carlo member isolation', () => {
  it('starts each member scope from that member’s own balances', () => {
    const financialYear = {
      months: {
        12: {
          assets: {
            categories: {
              investment: {
                subcategories: {
                  brokerage: { total: 100000, memberValues: { ana: 70000, ben: 30000 } },
                },
              },
            },
          },
        },
      },
    }
    const total = (memberId) =>
      buildStrategyCalculationContext({ financialYear, month: '12', memberId }).startingPosition
        .investmentTotal
    expect([total('all'), total('ana'), total('ben')]).toEqual([100000, 70000, 30000])
  })
})
