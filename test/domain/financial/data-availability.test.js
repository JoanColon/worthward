import { describe, expect, it } from 'vitest'
import {
  availableValue,
  buildDataAvailability,
  isModuleKnown,
} from '@/domain/financial/data-availability'
import { financialModuleSetupStatus } from '@/domain/financial/model-categories'
import {
  calculateCostOfLifeRatioPercent,
  calculateFundedYears,
  calculateSafetyCoverageMonths,
  calculateSavingsRatePercent,
} from '../../../functions/shared/positions/metrics.js'

const MODULES = ['assets', 'liabilities', 'income', 'expenses']
// All 16 combinations of known (ready) / unknown (not-configured) ALIE modules.
const combinations = Array.from({ length: 16 }, (_, mask) =>
  Object.fromEntries(MODULES.map((key, index) => [key, Boolean(mask & (1 << index))])),
)
const statuses = (combination) =>
  Object.fromEntries(MODULES.map((key) => [key, combination[key] ? 'ready' : 'not-configured']))

describe('module knowledge', () => {
  it('knows a module only when it holds information or was explicitly declared empty', () => {
    expect(isModuleKnown('ready')).toBe(true)
    expect(isModuleKnown('not-applicable')).toBe(true)
    expect(isModuleKnown('empty')).toBe(false)
    expect(isModuleKnown('not-configured')).toBe(false)
    expect(isModuleKnown(undefined)).toBe(false)
  })

  it('derives knowledge from the canonical module status', () => {
    const status = (input) => financialModuleSetupStatus(input)
    expect(status({ setupCompleted: false, enabledCategories: [], total: 0 })).toBe(
      'not-configured',
    )
    expect(status({ setupCompleted: true, enabledCategories: [], total: 0 })).toBe('not-applicable')
    expect(status({ setupCompleted: true, enabledCategories: ['cash'], total: 0 })).toBe('empty')
    expect(
      status({ setupCompleted: true, enabledCategories: ['cash'], total: 0, hasInformation: true }),
    ).toBe('ready')
  })
})

describe.each(combinations.map((combination, index) => [index, combination]))(
  'ALIE combination %i',
  (_index, combination) => {
    const availability = buildDataAvailability(statuses(combination))
    const { assets, liabilities, income, expenses } = combination

    it('shows Financial Position as soon as Assets or Liabilities are known', () => {
      expect(availability.position).toBe(assets || liabilities)
      expect(availability.netWorth.available).toBe(assets || liabilities)
      expect(availability.netWorth.partial).toBe(
        (assets || liabilities) && !(assets && liabilities),
      )
    })

    it('shows Cost of Life as soon as Income or Expenses are known', () => {
      expect(availability.cashFlow).toBe(income || expenses)
      expect(availability.costAmount).toBe(expenses)
      expect(availability.incomeAmount).toBe(income)
    })

    it('derives each KPI only from the data it needs', () => {
      expect(availability.savingsCapacity).toBe(income && expenses)
      expect(availability.savingsRate).toBe(income && expenses)
      expect(availability.safetyCoverage).toBe(assets && expenses)
      expect(availability.fundedYears).toBe(assets && expenses)
      expect(availability.complete).toBe(assets && liabilities && income && expenses)
    })
  },
)

describe('indicator values', () => {
  it('never reports a 100 % savings rate when only income is known', () => {
    const availability = buildDataAvailability({ income: 'ready' })
    expect(availability.savingsRate).toBe(false)
    expect(availability.costAmount).toBe(false)
  })

  it('treats a zero income denominator as undefined even when both modules are known', () => {
    expect(calculateSavingsRatePercent(-500, 0)).toBeNull()
    expect(calculateCostOfLifeRatioPercent(500, 0)).toBeNull()
  })

  it('keeps an explicit zero as 0 and an unknown value as null', () => {
    expect(availableValue(true, 0)).toBe(0)
    expect(availableValue(false, 0)).toBeNull()
    expect(availableValue(true, null)).toBeNull()
    expect(availableValue(true, Number.NaN)).toBeNull()
  })

  it('leaves coverage undefined without a positive cost of life', () => {
    expect(calculateSafetyCoverageMonths(10_000, 0)).toBeNull()
    expect(calculateFundedYears(10_000, 0)).toBeNull()
  })

  it('reacts when data is added or removed', () => {
    const only = (key, status) => ({
      assets: 'not-configured',
      liabilities: 'not-configured',
      income: 'not-configured',
      expenses: 'not-configured',
      [key]: status,
    })
    expect(buildDataAvailability(only('expenses', 'not-configured')).cashFlow).toBe(false)
    expect(buildDataAvailability(only('expenses', 'ready')).cashFlow).toBe(true)
    expect(buildDataAvailability(only('expenses', 'not-configured')).cashFlow).toBe(false)
  })
})

describe('explicit zeros within the module-level contract', () => {
  const status = (input) => financialModuleSetupStatus({ enabledCategories: ['x'], ...input })

  it('reads a module with items valued at zero as a known zero', () => {
    const moduleStatus = status({ setupCompleted: true, total: 0, hasInformation: true })
    expect(moduleStatus).toBe('ready')
    expect(isModuleKnown(moduleStatus)).toBe(true)
  })

  it('reads "none selected" after completed setup as a known zero', () => {
    const moduleStatus = financialModuleSetupStatus({
      setupCompleted: true,
      enabledCategories: [],
      total: 0,
    })
    expect(isModuleKnown(moduleStatus)).toBe(true)
  })

  it('does not read selected categories without any amount as a zero', () => {
    expect(isModuleKnown(status({ setupCompleted: true, total: 0 }))).toBe(false)
  })

  it('computes a real 100 % savings rate only when both income and expenses are known', () => {
    const both = buildDataAvailability({ income: 'ready', expenses: 'ready' })
    expect(both.savingsRate).toBe(true)
    expect(calculateSavingsRatePercent(1_000 - 0, 1_000)).toBe(100)
    expect(buildDataAvailability({ income: 'ready', expenses: 'empty' }).savingsRate).toBe(false)
  })
})
