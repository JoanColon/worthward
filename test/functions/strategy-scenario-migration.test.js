import { describe, expect, it } from 'vitest'
import {
  migrateScenario,
  planScenarioMigration,
} from '../../functions/scripts/lib/strategy-scenario-migration.mjs'
import { normalizeStrategyScenario } from '../../functions/shared/plan/what-if.js'

const legacy = {
  id: 'balanced',
  name: 'Balanced',
  allocation: { cash: 20, invest: 60, debt: 20 },
  horizonYears: 20,
  selectedLiabilityId: 'mortgage',
}

describe('strategy scenario migration', () => {
  it('adds the default mode and drops the selected debt', () => {
    expect(migrateScenario(legacy)).toEqual({
      id: 'balanced',
      name: 'Balanced',
      allocation: { cash: 20, invest: 60, debt: 20 },
      horizonYears: 20,
      freedDebtPayments: 'spend',
    })
  })

  it('keeps an explicit mode and leaves other fields untouched', () => {
    const migrated = migrateScenario({ ...legacy, freedDebtPayments: 'save', custom: { a: 1 } })
    expect(migrated.freedDebtPayments).toBe('save')
    expect(migrated.custom).toEqual({ a: 1 })
    expect(migrated).not.toHaveProperty('selectedLiabilityId')
  })

  it('drops the manual investment yields', () => {
    const migrated = migrateScenario({
      id: 'x',
      freedDebtPayments: 'save',
      investmentYields: { stockMarket: 3 },
    })
    expect(migrated).toEqual({ id: 'x', freedDebtPayments: 'save' })
  })

  it('replaces an invalid mode with the default', () => {
    expect(migrateScenario({ id: 'x', freedDebtPayments: 'maybe' }).freedDebtPayments).toBe('spend')
  })

  it('returns the same object when the scenario already complies', () => {
    const current = { id: 'x', freedDebtPayments: 'save' }
    expect(migrateScenario(current)).toBe(current)
  })

  it('plans only the documents and scenarios that change', () => {
    const current = { id: 'current', freedDebtPayments: 'spend' }
    const plan = planScenarioMigration({
      schemaVersion: 2,
      activeScenarioId: 'balanced',
      updatedBy: 'user',
      scenarios: [legacy, current],
    })
    expect(plan.scenarios).toEqual([
      {
        id: 'balanced',
        addsFreedDebtPayments: true,
        removesSelectedLiabilityId: true,
        removesInvestmentYields: false,
      },
    ])
    expect(plan.after.scenarios[1]).toBe(current)
    expect(plan.after.updatedBy).toBe('user')
    expect(plan.after.activeScenarioId).toBe('balanced')
  })

  it('is idempotent', () => {
    const first = planScenarioMigration({ scenarios: [legacy] })
    expect(planScenarioMigration(first.after).after).toBeNull()
  })

  it('blocks a document without scenarios', () => {
    expect(planScenarioMigration({ schemaVersion: 2 }).blockers).toEqual(['no-scenarios'])
  })

  it('produces scenarios that the normalizer keeps as they are', () => {
    const migrated = migrateScenario(legacy)
    expect(normalizeStrategyScenario(migrated).freedDebtPayments).toBe('spend')
  })
})

describe('freedDebtPayments in the scenario contract', () => {
  it('defaults to spend and accepts only the two modes', () => {
    expect(normalizeStrategyScenario({ id: 'a' }).freedDebtPayments).toBe('spend')
    expect(normalizeStrategyScenario({ id: 'a', freedDebtPayments: 'save' }).freedDebtPayments).toBe(
      'save',
    )
    expect(normalizeStrategyScenario({ id: 'a', freedDebtPayments: 'other' }).freedDebtPayments).toBe(
      'spend',
    )
  })
})
