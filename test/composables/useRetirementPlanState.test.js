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

  it('starts linked to the model, with 30 years and the surplus going to cash', () => {
    expect(use().state.value).toMatchObject({
      retirementYear: null,
      years: 30,
      startingPortfolio: null,
      startingCash: null,
      annualCost: null,
      surplusDestination: 'cash',
      inflationPercent: null,
      returnPercent: {},
      dividendYieldPercent: {},
      sourceOverrides: {},
      customSources: [],
    })
  })

  it('keeps the edits of the session for the same scope', () => {
    use().update({ startingPortfolio: 700_000, startingCash: 20_000 })
    expect(use().state.value).toMatchObject({ startingPortfolio: 700_000, startingCash: 20_000 })
  })

  it('never shares edits across workspaces, members or scenarios', () => {
    use().update({ annualCost: 60_000 })
    use().setClassValue('returnPercent', 'stockMarket', 6)
    for (const other of [
      'workspace-b|all|balanced',
      'workspace-a|member-1|balanced',
      'workspace-a|all|bold',
    ]) {
      scope = other
      expect(use().state.value.annualCost).toBeNull()
      expect(use().state.value.returnPercent).toEqual({})
    }
    scope = 'workspace-a|all|balanced'
    expect(use().state.value.annualCost).toBe(60_000)
  })

  it('resets one field to linked without touching the others', () => {
    const plan = use()
    plan.update({ startingPortfolio: 700_000, annualCost: 60_000 })
    plan.resetField('startingPortfolio')
    expect(plan.state.value).toMatchObject({ startingPortfolio: null, annualCost: 60_000 })
  })

  it('edits and links a class assumption, a source of the model and a custom source', () => {
    const plan = use()
    plan.setClassValue('returnPercent', 'stockMarket', 6)
    plan.setClassValue('dividendYieldPercent', 'stockMarket', 2)
    plan.setSourceOverride('flat', { enabled: false })
    plan.saveCustomSource({ id: 'pension', type: 'pension', name: 'State', amount: 18_000 })
    expect(plan.state.value).toMatchObject({
      returnPercent: { stockMarket: 6 },
      dividendYieldPercent: { stockMarket: 2 },
      sourceOverrides: { flat: { enabled: false } },
    })
    expect(plan.state.value.customSources).toHaveLength(1)

    plan.setClassValue('returnPercent', 'stockMarket', null)
    plan.setSourceOverride('flat', null)
    plan.removeCustomSource('pension')
    expect(plan.state.value).toMatchObject({
      returnPercent: {},
      sourceOverrides: {},
      customSources: [],
    })
  })

  it('resets the whole hypothesis to the defaults', () => {
    const plan = use()
    plan.update({ startingPortfolio: 700_000, years: 40, surplusDestination: 'portfolio' })
    plan.saveCustomSource({ id: 'a', type: 'other', name: 'A', amount: 1 })
    plan.resetAll()
    expect(plan.state.value).toMatchObject({
      startingPortfolio: null,
      years: 30,
      surplusDestination: 'cash',
      customSources: [],
    })
  })

  it('ignores invalid values', () => {
    const plan = use()
    plan.update({ years: 17, startingCash: -5, surplusDestination: 'x' })
    expect(plan.state.value).toMatchObject({
      years: 30,
      startingCash: null,
      surplusDestination: 'cash',
    })
  })
})
