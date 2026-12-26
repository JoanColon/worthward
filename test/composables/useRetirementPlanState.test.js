import { beforeEach, describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useRetirementPlanState } from '../../src/composables/useRetirementPlanState.js'
import { DEFAULT_RETIREMENT_STATE } from '../../src/domain/financial/retirement-plan.js'

describe('useRetirementPlanState', () => {
  let saved
  let plan

  beforeEach(() => {
    saved = ref(DEFAULT_RETIREMENT_STATE)
    plan = useRetirementPlanState({
      source: () => saved.value,
      save: (next) => (saved.value = next),
    })
  })

  it('resets one field to linked without touching the others', () => {
    plan.update({ startingPortfolio: 700_000, annualCost: 60_000 })
    plan.resetField('startingPortfolio')
    expect(saved.value).toMatchObject({ startingPortfolio: null, annualCost: 60_000 })
  })

  it('edits and links a class assumption, a source of the model and a custom source', () => {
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
    plan.update({ startingPortfolio: 700_000, years: 40, surplusDestination: 'portfolio' })
    plan.saveCustomSource({ id: 'a', type: 'other', name: 'A', amount: 1 })
    plan.resetAll()
    expect(saved.value).toEqual(DEFAULT_RETIREMENT_STATE)
  })

  it('ignores invalid values', () => {
    plan.update({ years: 17, startingCash: -5, surplusDestination: 'x' })
    expect(saved.value).toEqual(DEFAULT_RETIREMENT_STATE)
  })
})
