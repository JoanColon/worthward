import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file) => readFileSync(file, 'utf8')

describe('Retirement Sustainability page', () => {
  const page = read('src/pages/RetirementPage.vue')

  it('saves its accumulation scenario without ever changing Your Strategy', () => {
    expect(page).toMatch(/scenarioActions\.selectStrategyScenario/)
    expect(page).not.toMatch(/saveStrategy|activeScenarioId:/)
  })

  it('manages its scenarios with the controls of Your Strategy', () => {
    expect(page).toMatch(/<ScenarioActions/)
    expect(read('src/pages/WhatIfStrategyPage.vue')).toMatch(/<ScenarioActions/)
  })

  it('does not import Your Strategy page state', () => {
    expect(page).not.toMatch(/WhatIfStrategyPage/)
  })

  const component = (name) => read(`src/components/retirement/${name}.vue`)

  it('edits the financial assumptions through events, never the scenario of Your Strategy', () => {
    for (const name of [
      'RetirementReturnAssumptions',
      'RetirementAdvancedAssumptions',
      'RetirementSettings',
    ]) {
      expect(component(name)).toMatch(/emit\(/)
      expect(component(name)).not.toMatch(/useScenarioDraft|whatIfStore/)
    }
  })

  it('orders the assumptions from basic to advanced', () => {
    const tabs = component('RetirementFinancialAssumptionsDialog').matchAll(/name: '(\w+)', icon/g)
    expect([...tabs].map(([, name]) => name)).toEqual(['returns', 'income', 'advanced'])
  })

  it('keeps every parameter: the simple ones in the setup, the rest in the assumptions', () => {
    const setup = component('RetirementSettings')
    for (const field of [
      'retirementYear',
      'years',
      'startingPortfolio',
      'startingCash',
      'annualCost',
    ]) {
      expect(setup).toContain(field)
    }
    expect(setup).not.toContain('targetWithdrawalRatePercent')
    const returns = component('RetirementReturnAssumptions')
    for (const field of [
      'returnPercent',
      'dividendYieldPercent',
      'dividendGrowthPercent',
      'cashReturnPercent',
      'inflationPercent',
    ]) {
      expect(returns).toContain(field)
    }
    const advanced = component('RetirementAdvancedAssumptions')
    for (const field of [
      'targetWithdrawalRatePercent',
      'surplusDestination',
      'capitalGainsTaxPercent',
      'currentGainPercent',
      'gainPercent',
    ]) {
      expect(advanced).toContain(field)
    }
  })

  it('edits every share on its own and only applies a total of 100%', () => {
    expect(component('RetirementAdvancedAssumptions')).toMatch(/<RetirementPortfolioAllocation/)
    const allocation = component('RetirementPortfolioAllocation')
    expect(allocation).toMatch(/v-if="allocation.mode === 'custom'"[\s\S]*<q-input/)
    expect(allocation).toMatch(/if \(!valid\.value\) return/)
    expect(allocation).toMatch(/role="alert"/)
    expect(allocation).not.toMatch(/useScenarioDraft|whatIfStore/)
  })

  it('offers Monte Carlo only with a ready plan, and edits its volatilities in the Retirement scenario', () => {
    const ready = page.slice(
      page.indexOf(`<template v-if="retirementPlan?.status === 'ready'">`),
      page.indexOf('<AppCard v-else padded'),
    )
    expect(ready).toMatch(/@click="openMonteCarlo"/)
    expect(ready).toMatch(/<RetirementMonteCarloDialog/)
    expect(page.match(/<RetirementMonteCarloDialog/g)).toHaveLength(1)
    const dialog = read('src/components/retirement/RetirementMonteCarloDialog.vue')
    expect(dialog).toMatch(/emit\('set-class', 'volatilityPercent'/)
    expect(dialog).not.toMatch(/useScenarioDraft|whatIfStore/)
  })
})

describe('Your Strategy after the extraction', () => {
  const strategy = read('src/pages/WhatIfStrategyPage.vue')

  it('keeps no Retirement Sustainability code', () => {
    expect(strategy).not.toMatch(/retirement/i)
    expect(strategy).not.toMatch(/freedomView/)
  })
})
