import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearRetirementPlanState,
  useRetirementPlanState,
} from '../../src/composables/useRetirementPlanState.js'

describe('useRetirementPlanState', () => {
  let scope
  const use = () => useRetirementPlanState(() => scope)

  beforeEach(() => {
    scope = 'workspace-a|all|balanced'
    clearRetirementPlanState()
  })

  it('starts linked, fixed, at 4% and 30 years', () => {
    expect(use().state.value).toMatchObject({
      retirementYear: null,
      startingPortfolio: null,
      annualCost: null,
      strategy: 'fixed',
      ratePercent: 4,
      years: 30,
      otherIncome: 0,
    })
  })

  it('keeps the edits of the session for the same scope', () => {
    use().update({ startingPortfolio: 700_000, ratePercent: 3.5 })
    expect(use().state.value).toMatchObject({ startingPortfolio: 700_000, ratePercent: 3.5 })
  })

  it('never shares edits across workspaces, members or scenarios', () => {
    use().update({ annualCost: 60_000 })
    for (const other of [
      'workspace-b|all|balanced',
      'workspace-a|member-1|balanced',
      'workspace-a|all|bold',
    ]) {
      scope = other
      expect(use().state.value.annualCost).toBeNull()
    }
    scope = 'workspace-a|all|balanced'
    expect(use().state.value.annualCost).toBe(60_000)
  })

  it('resets one field to linked without touching the others', () => {
    const plan = use()
    plan.update({ startingPortfolio: 700_000, annualCost: 60_000, otherIncome: 12_000 })
    plan.resetField('startingPortfolio')
    expect(plan.state.value).toMatchObject({
      startingPortfolio: null,
      annualCost: 60_000,
      otherIncome: 12_000,
    })
  })

  it('resets the whole hypothesis to the defaults', () => {
    const plan = use()
    plan.update({
      strategy: 'percentage',
      ratePercent: 6,
      annualCost: 60_000,
      retirementYear: 2040,
    })
    plan.resetAll()
    expect(plan.state.value).toMatchObject({
      strategy: 'fixed',
      ratePercent: 4,
      annualCost: null,
      retirementYear: null,
    })
  })

  it('rejects invalid edits and keeps what was there', () => {
    const plan = use()
    plan.update({ ratePercent: 3 })
    plan.update({ ratePercent: 50, years: 7 })
    expect(plan.state.value).toMatchObject({ ratePercent: 3, years: 30 })
  })
})
