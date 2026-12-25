import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file) => readFileSync(file, 'utf8')

describe('Retirement Sustainability page', () => {
  const page = read('src/pages/RetirementPage.vue')

  it('chooses its accumulation scenario locally and never persists a change', () => {
    expect(page).toMatch(/selectedScenarioId/)
    expect(page).not.toMatch(/saveStrategy|activeScenarioId:/)
  })

  it('does not import Your Strategy page state', () => {
    expect(page).not.toMatch(/WhatIfStrategyPage/)
  })

  it('reads the financial assumptions without editing them', () => {
    const assumptions = read('src/components/retirement/RetirementFinancialAssumptions.vue')
    expect(assumptions).not.toMatch(/emit\(|update:|useScenarioDraft/)
  })
})

describe('Your Strategy after the extraction', () => {
  const strategy = read('src/pages/WhatIfStrategyPage.vue')

  it('keeps no Retirement Sustainability code', () => {
    expect(strategy).not.toMatch(/retirement/i)
    expect(strategy).not.toMatch(/freedomView/)
  })
})
