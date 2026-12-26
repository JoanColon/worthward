import { describe, expect, it } from 'vitest'
import { resolveStrategyAssumptions } from '../../functions/shared/plan/strategy-assumptions.js'
import { upgradeStrategyScenario } from '../../functions/scripts/lib/strategy-scenario-upgrade.mjs'
import {
  defaultInvestmentReturns,
  normalizeStrategyScenario,
} from '../../functions/shared/plan/what-if.js'

// A version 2 document stores a total for every class, next to the fields that did not change.
const saved = ({ investmentReturns, ...changes } = {}) => ({
  ...normalizeStrategyScenario({ id: 'plan-a', name: 'Plan A', horizonYears: 15 }),
  ...changes,
  investmentReturns: { ...defaultInvestmentReturns, ...investmentReturns },
})
const linked = {
  stockMarket: { netYieldPercent: 2.25, taxPercent: 25 },
  realEstate: { rentYieldPercent: 3 },
}
const upgrade = (changes, model = linked) => upgradeStrategyScenario(saved(changes), model)
const reportOf = ({ classes }, id) => classes.find(({ type }) => type === id)

describe('scenario upgrade to version 3', () => {
  it('keeps the decisions of the user and removes the replaced fields', () => {
    const before = saved({ freedDebtPayments: 'save', cashTargetMonths: 6 })
    const copy = structuredClone(before)
    const { scenario } = upgradeStrategyScenario(before, linked)
    const { investmentReturns: _removed, ...kept } = before
    expect(scenario).toEqual(kept)
    expect(before).toEqual(copy)
  })

  it('leaves a total equal to the estimate following the model', () => {
    const { scenario } = upgrade({})
    const { stockMarket } = resolveStrategyAssumptions({ scenario, linked }).classes
    expect(stockMarket.appreciation).toEqual({ value: 4, source: 'estimate' })
  })

  it('keeps any other total: the appreciation is what the linked income leaves', () => {
    const { scenario } = upgrade({
      investmentReturns: { stockMarket: 8, realEstate: 6, crypto: 10 },
    })
    expect(scenario.assumptions).toEqual({
      stockMarket: { appreciationPercent: 5 },
      realEstate: { appreciationPercent: 3 },
      crypto: { appreciationPercent: 10 },
    })
    const { classes } = resolveStrategyAssumptions({ scenario, linked })
    expect(classes.stockMarket.grossTotalPercent).toBe(8)
  })

  it('keeps the tax only where it had an effect', () => {
    const tax = { dividendTaxPercent: { stockMarket: 10 } }
    const followed = upgrade({
      ...tax,
      returnSources: { stockMarket: 'model' },
      investmentReturns: { stockMarket: 8 },
    })
    expect(followed.scenario.assumptions.stockMarket).toEqual({
      incomeTaxPercent: 10,
      appreciationPercent: 5.5,
    })
    const ignored = upgrade(tax)
    expect(ignored.scenario).not.toHaveProperty('assumptions')
    expect(reportOf(ignored, 'stockMarket').removedTaxPercent).toBe(10)
  })

  it('moves the Cash return, its tax and the valuation of real estate', () => {
    expect(
      upgrade({
        cashAnnualReturnPercent: 0,
        cashTaxPercent: 19,
        returnSources: { realEstate: 'scenario' },
      }).scenario,
    ).toMatchObject({
      realEstateValuation: 'scenario',
      assumptions: { cash: { grossYieldPercent: 0, incomeTaxPercent: 19 } },
    })
    expect(upgrade({ cashAnnualReturnPercent: -1 }).scenario.assumptions.cash).toEqual({
      appreciationPercent: -1,
      grossYieldPercent: 0,
    })
  })

  it('reports what a person has to review', () => {
    const report = upgrade(
      { investmentReturns: { stockMarket: 2 } },
      { ...linked, fixedIncome: { netYieldPercent: 4, taxPercent: 0 } },
    )
    expect(reportOf(report, 'stockMarket')).toMatchObject({
      appreciationPercent: -1,
      negativeAppreciation: true,
    })
    expect(reportOf(report, 'fixedIncome').flooredEstimate).toBe(true)
  })
})
