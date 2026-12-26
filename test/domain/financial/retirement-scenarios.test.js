import { describe, expect, it } from 'vitest'
import {
  accumulationScenario,
  normalizeRetirementScenariosConfig,
} from '../../../src/domain/financial/retirement-scenarios.js'
import {
  DEFAULT_RETIREMENT_STATE,
  normalizeRetirementState,
} from '../../../src/domain/financial/retirement-plan.js'

// Every hypothesis of a scenario set by the user.
const EDITED = {
  retirementYear: 2050,
  years: 40,
  startingPortfolio: 700_000,
  startingCash: 20_000,
  annualCost: 36_000,
  allocationMode: 'custom',
  allocation: { stockMarket: 40, fixedIncome: 50, crypto: 0, other: 10 },
  surplusDestination: 'portfolio',
  targetWithdrawalRatePercent: 3.5,
  capitalGainsTaxPercent: 21,
  currentGainPercent: 30,
  gainPercent: { crypto: -20 },
  inflationPercent: 3,
  cashReturnPercent: 1.5,
  returnPercent: { stockMarket: 6 },
  dividendYieldPercent: { stockMarket: 2 },
  dividendGrowthPercent: { stockMarket: 3 },
  volatilityPercent: { stockMarket: 0 },
  sourceOverrides: { flat: { enabled: false, amount: 9000, startYear: 2051 } },
  customSources: [
    {
      id: 'pension',
      type: 'pension',
      name: 'State',
      enabled: true,
      amount: 18_000,
      growthPercent: 2,
      startYear: 2055,
      endYear: null,
    },
  ],
}
const config = (hypotheses, extra) => ({
  activeScenarioId: 'a',
  scenarios: [{ id: 'a', name: 'A', strategyScenarioId: 's', hypotheses, ...extra }],
})
/** As Firestore returns it: other key order. */
const reversed = (value) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value)
          .reverse()
          .map(([key, entry]) => [key, reversed(entry)]),
      )
    : value

describe('Retirement scenarios', () => {
  it('round-trips every hypothesis, manual or linked', () => {
    // A new hypothesis has to be added to this fixture.
    expect(Object.keys(EDITED).sort()).toEqual(Object.keys(DEFAULT_RETIREMENT_STATE).sort())
    const saved = normalizeRetirementScenariosConfig(
      config({ all: normalizeRetirementState(EDITED), ana: DEFAULT_RETIREMENT_STATE }),
    )
    expect(saved.scenarios[0].hypotheses).toEqual({ all: EDITED, ana: DEFAULT_RETIREMENT_STATE })
    const stored = reversed(JSON.parse(JSON.stringify(saved)))
    expect(normalizeRetirementScenariosConfig(stored)).toEqual(saved)
  })

  it('keeps a linked value linked instead of storing what it resolves to', () => {
    const { hypotheses } = normalizeRetirementScenariosConfig(
      config({ all: normalizeRetirementState({ annualCost: 1 }) }),
    ).scenarios[0]
    expect(hypotheses.all).toMatchObject({ annualCost: 1, startingPortfolio: null })
  })

  it('stores no result', () => {
    const [scenario] = normalizeRetirementScenariosConfig(
      config({ all: { ...DEFAULT_RETIREMENT_STATE, result: {} } }, { result: { years: [] } }),
    ).scenarios
    expect(Object.keys(scenario).sort()).toEqual(['hypotheses', 'id', 'name', 'strategyScenarioId'])
    expect(scenario.hypotheses.all).not.toHaveProperty('result')
  })

  it('reports an invalid stored value instead of replacing it', () => {
    expect(() => normalizeRetirementScenariosConfig(config({ all: { years: 17 } }))).toThrow(
      'years',
    )
    expect(() =>
      normalizeRetirementScenariosConfig(config({ all: { returnPercent: { stockMarket: 999 } } })),
    ).toThrow('returnPercent')
  })

  it('starts with one built-in scenario and keeps at most ten', () => {
    expect(normalizeRetirementScenariosConfig({ scenarios: [] })).toMatchObject({
      activeScenarioId: 'default',
      scenarios: [{ id: 'default', strategyScenarioId: null }],
    })
    const many = Array.from({ length: 12 }, (_, index) => ({ id: `s${index}`, name: 'x' }))
    expect(normalizeRetirementScenariosConfig({ scenarios: many }).scenarios).toHaveLength(10)
  })

  it('never replaces a deleted accumulation scenario with another one', () => {
    const strategies = { activeScenarioId: 'two', scenarios: [{ id: 'one' }, { id: 'two' }] }
    expect(accumulationScenario({ strategyScenarioId: 'one' }, strategies).id).toBe('one')
    expect(accumulationScenario({ strategyScenarioId: null }, strategies).id).toBe('two')
    expect(accumulationScenario({ strategyScenarioId: 'gone' }, strategies)).toBeNull()
  })
})
