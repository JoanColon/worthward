import { describe, expect, it } from 'vitest'
import { planScenarioMigration } from '../../functions/scripts/lib/strategy-scenario-migration.mjs'
import { upgradeStrategyScenario } from '../../functions/scripts/lib/strategy-scenario-upgrade.mjs'

const linked = { stockMarket: { netYieldPercent: 2.25, taxPercent: 25 } }
const upgrade = (scenario) => upgradeStrategyScenario(scenario, linked)
const document = (...scenarios) => ({
  schemaVersion: 2,
  activeScenarioId: 'growth',
  updatedAt: 'then',
  updatedBy: 'user',
  scenarios,
})
const growth = {
  id: 'growth',
  name: 'Growth',
  horizonYears: 20,
  custom: { a: 1 },
  selectedLiabilityId: 'mortgage',
  investmentYields: { stockMarket: 3 },
  investmentReturns: { stockMarket: 9 },
}

describe('strategy scenario migration', () => {
  it('changes the version and the replaced fields only', () => {
    const { after, blockers } = planScenarioMigration(document(growth, { id: 'other' }), upgrade)
    expect(blockers).toEqual([])
    expect(after).toEqual({
      schemaVersion: 3,
      activeScenarioId: 'growth',
      updatedAt: 'then',
      updatedBy: 'user',
      scenarios: [
        {
          id: 'growth',
          name: 'Growth',
          horizonYears: 20,
          custom: { a: 1 },
          // 9% less the 3% gross yield of the linked income.
          assumptions: { stockMarket: { appreciationPercent: 6 } },
        },
        { id: 'other' },
      ],
    })
  })

  it('is idempotent by version', () => {
    const { after } = planScenarioMigration(document(growth), upgrade)
    expect(planScenarioMigration(after, upgrade)).toEqual({
      after: null,
      scenarios: [],
      blockers: [],
    })
  })

  it('reports each split total and what a person has to review', () => {
    const { scenarios } = planScenarioMigration(
      document({ id: 'low', investmentReturns: { stockMarket: 2 } }),
      upgrade,
    )
    expect(scenarios).toEqual([
      {
        id: 'low',
        assumptions: { stockMarket: { appreciationPercent: -1 } },
        classes: [
          {
            type: 'stockMarket',
            totalReturnPercent: 2,
            grossYieldPercent: 3,
            appreciationPercent: -1,
          },
        ],
        review: ['stockMarket: negative-appreciation'],
      },
    ])
  })

  it.each([
    ['another version', { schemaVersion: 1, scenarios: [growth] }, 'unsupported-version'],
    ['no version', { scenarios: [growth] }, 'unsupported-version'],
    ['no scenarios', document(), 'no-scenarios'],
    ['a scenario without id', document({ name: 'x' }), '#0: A scenario needs an id'],
    [
      'a value the app would reject',
      document(growth, { id: 'wild', investmentReturns: { crypto: 150 } }),
      'wild: Strategy assumption "crypto.appreciationPercent" must be between -99 and 100',
    ],
  ])('blocks the whole document with %s', (_name, data, blocker) => {
    expect(planScenarioMigration(data, upgrade)).toMatchObject({ after: null, blockers: [blocker] })
  })
})
