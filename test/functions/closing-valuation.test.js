import { describe, expect, it } from 'vitest'
import { applyClosingValuations, lastDayOfPeriod } from '../../functions/shared/positions/close-valuation.js'
import { startOfFinancialDayMillis } from '../../functions/shared/core/dates.js'
import { applyModelToOpenMonth } from '../../functions/features/financial-years/projection.js'
import { buildPositionMonth } from '../../functions/shared/positions/month-builders.js'
import { calculateManagedValuesAt, calculatePositionsAt } from '../../functions/shared/positions/position-calculations.js'

const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }
const free = { tier: 'free', expiresAt: null, lastProEndedAt: '2026-06-01T12:00:00.000Z' }
const shares = { mode: 'shared', shares: [{ memberId: 'a', percentage: 60 }, { memberId: 'b', percentage: 40 }] }
// Written well before the month ended (Madrid is UTC+1 in November).
const writtenInTime = new Date('2026-11-03T10:00:00Z')

const mortgage = {
  id: 'home-loan',
  categoryId: 'mortgage',
  subcategoryId: 'mortgage',
  itemName: 'Home loan',
  balance: 10_000,
  valueSource: 'model',
  ownership: shares,
  updatedAt: writtenInTime,
  detail: {
    mortgage: {
      schemaVersion: 2,
      annualInterestRate: 12,
      monthlyPayment: 1_000,
      startDate: '2025-12-15',
      balanceAnchor: { amount: 10_000, date: '2026-01-15' },
    },
  },
}
const property = {
  id: 'flat',
  categoryId: 'real_estate',
  subcategoryId: 'rental_property',
  itemName: 'Flat',
  currentValue: 100_000,
  valueSource: 'model',
  ownership: shares,
  updatedAt: writtenInTime,
  detail: {
    realEstate: {
      schemaVersion: 2,
      purchasePrice: 100_000,
      purchaseDate: '2020-11-15',
      annualAppreciationRate: 10,
    },
  },
}
const savings = {
  id: 'savings',
  categoryId: 'cash',
  subcategoryId: 'current_account',
  itemName: 'Savings',
  currentValue: 5_000,
  ownership: shares,
  updatedAt: writtenInTime,
}
const config = {
  assets: { categories: { real_estate: { enabled: true }, cash: { enabled: true } } },
  liabilities: { categories: { mortgage: { enabled: true } } },
}
const flows = {
  income: { categories: { salary: { subcategories: { salary: { items: { job: { total: 3_000 } } } } } } },
  expenses: {
    categories: { food: { subcategories: { groceries: { items: { shop: { source: 'tracked', actual: 80 } } } } } },
  },
}

// The month as the open-month sync recorded it on 3 November.
function recordedMonth({ assets = [property, savings], liabilities = [mortgage], asOf = '2026-11-03' } = {}) {
  const positions = calculatePositionsAt({ assets, liabilities, asOfDate: asOf, workspaceEntitlement: pro })
  return {
    positionStatus: 'current',
    positionAsOf: asOf,
    assets: buildPositionMonth(config.assets.categories, positions.assets, 'currentValue'),
    liabilities: buildPositionMonth(config.liabilities.categories, positions.liabilities, 'balance'),
    ...flows,
  }
}
const close = (month, overrides = {}) =>
  applyClosingValuations(month, {
    period: '2026-11',
    assets: [property, savings],
    liabilities: [mortgage],
    workspaceEntitlement: pro,
    ...overrides,
  })
const loanOf = (month) => month.liabilities.categories.mortgage.subcategories.mortgage
const flatOf = (month) => month.assets.categories.real_estate.subcategories.rental_property

describe('ordinary close valuation', () => {
  it('moves active mortgage and real-estate models to the last day of the month', () => {
    const month = recordedMonth()
    const { month: closed, refreshed } = close(month)
    const atEnd = calculatePositionsAt({
      assets: [property],
      liabilities: [mortgage],
      asOfDate: '2026-11-30',
      workspaceEntitlement: pro,
    })

    expect(refreshed.sort()).toEqual(['assets:flat', 'liabilities:home-loan'])
    expect(loanOf(closed).items['home-loan'].total).toBe(atEnd.liabilities[0].balance)
    expect(loanOf(closed).items['home-loan'].total).toBeLessThan(loanOf(month).items['home-loan'].total)
    expect(flatOf(closed).items.flat.total).toBe(atEnd.assets[0].currentValue)
    expect(flatOf(closed).items.flat.total).toBeGreaterThan(flatOf(month).items.flat.total)
    expect(closed.positionAsOf).toBe('2026-11-30')
  })

  it('keeps the historical ownership proportions, aggregates and structure', () => {
    const { month: closed } = close(recordedMonth())
    const item = loanOf(closed).items['home-loan']

    expect(item.memberValues.a / item.total).toBeCloseTo(0.6, 2)
    expect(item.memberValues.a + item.memberValues.b).toBeCloseTo(item.total, 2)
    expect(loanOf(closed).total).toBe(item.total)
    expect(loanOf(closed).memberValues).toEqual(item.memberValues)
    expect(Object.keys(closed.assets.categories).sort()).toEqual(['cash', 'real_estate'])
    expect(item.itemName).toBe('Home loan')
  })

  it('does not take ownership changes made after the snapshot from the model', () => {
    const reassigned = { ...mortgage, ownership: { mode: 'single', shares: [{ memberId: 'a', percentage: 100 }] } }
    const { month: closed } = close(recordedMonth(), { liabilities: [reassigned] })
    const item = loanOf(closed).items['home-loan']

    expect(item.memberValues.b).toBeGreaterThan(0)
    expect(item.memberValues.a / item.total).toBeCloseTo(0.6, 2)
  })

  it('preserves manual and observed values, income, expenses and reconciliations untouched', () => {
    const month = recordedMonth()
    const { month: closed } = close(month)

    expect(closed.assets.categories.cash).toBe(month.assets.categories.cash)
    expect(closed.income).toBe(month.income)
    expect(closed.expenses).toBe(month.expenses)
  })

  it('keeps a manual, a paused and an unversioned model as recorded', () => {
    const month = recordedMonth()
    const manual = { ...mortgage, valueSource: 'manual' }

    expect(close(month, { liabilities: [manual], assets: [savings] }).refreshed).toEqual([])
    expect(close(month, { workspaceEntitlement: free }).refreshed).toEqual([])
    expect(
      close(month, { liabilities: [{ ...mortgage, detail: {} }], assets: [savings] }).refreshed,
    ).toEqual([])
  })

  it('ignores a model written after the month ended, even minutes after midnight', () => {
    const month = recordedMonth()
    const midnight = startOfFinancialDayMillis('2026-12-01')
    expect(new Date(midnight).toISOString()).toBe('2026-11-30T23:00:00.000Z')

    const justBefore = { ...mortgage, updatedAt: new Date(midnight - 1) }
    const justAfter = { ...mortgage, updatedAt: new Date(midnight + 5 * 60_000) }
    const unknown = { ...mortgage, updatedAt: undefined }

    expect(close(month, { assets: [savings], liabilities: [justBefore] }).refreshed).toEqual([
      'liabilities:home-loan',
    ])
    expect(close(month, { assets: [savings], liabilities: [justAfter] }).refreshed).toEqual([])
    expect(close(month, { assets: [savings], liabilities: [unknown] }).refreshed).toEqual([])
  })

  it('keeps the recorded value when the current model no longer reproduces it', () => {
    const month = recordedMonth()
    const edited = {
      ...mortgage,
      detail: { mortgage: { ...mortgage.detail.mortgage, monthlyPayment: 2_000 } },
    }

    const result = close(month, { assets: [savings], liabilities: [edited] })

    expect(result.refreshed).toEqual([])
    expect(result.month).toBe(month)
  })

  it('does nothing when the month already describes its last day or has no observation date', () => {
    const atEnd = recordedMonth({ asOf: '2026-11-30' })
    const undated = { ...recordedMonth(), positionAsOf: undefined }

    expect(close(atEnd).month).toBe(atEnd)
    expect(close(undated).month).toBe(undated)
  })

  it('is idempotent: closing the result again changes nothing', () => {
    const first = close(recordedMonth()).month
    const second = close(first)

    expect(second.refreshed).toEqual([])
    expect(second.month).toBe(first)
  })

  it('skips an item that is not in the snapshot instead of creating it', () => {
    const month = recordedMonth({ assets: [savings], liabilities: [] })

    expect(close(month).refreshed).toEqual([])
  })
})

describe('managed values in the shared engine', () => {
  it('reports only items an active model controls', () => {
    const values = calculateManagedValuesAt({
      assets: [property, savings],
      liabilities: [mortgage, { ...mortgage, id: 'other', valueSource: 'manual' }],
      asOfDate: '2026-11-30',
      workspaceEntitlement: pro,
    })

    expect(Object.keys(values.assets)).toEqual(['flat'])
    expect(Object.keys(values.liabilities)).toEqual(['home-loan'])
  })

  it('reports nothing while the models are paused', () => {
    const values = calculateManagedValuesAt({
      assets: [property],
      liabilities: [mortgage],
      asOfDate: '2026-11-30',
      workspaceEntitlement: free,
    })

    expect(values).toEqual({ assets: {}, liabilities: {} })
  })
})

describe('period and day helpers', () => {
  it('finds the last day of a period', () => {
    expect(lastDayOfPeriod('2026-11')).toBe('2026-11-30')
    expect(lastDayOfPeriod('2028-02')).toBe('2028-02-29')
  })

  it('finds the first instant of a day in Madrid in winter and summer time', () => {
    expect(new Date(startOfFinancialDayMillis('2026-12-01')).toISOString()).toBe('2026-11-30T23:00:00.000Z')
    expect(new Date(startOfFinancialDayMillis('2026-07-01')).toISOString()).toBe('2026-06-30T22:00:00.000Z')
  })
})

describe('flow updates and the recorded position date', () => {
  const update = (month, sections, today) => {
    const positions = calculatePositionsAt({
      assets: [property, savings], liabilities: [mortgage], asOfDate: today, workspaceEntitlement: pro,
    })
    return applyModelToOpenMonth(
      { schemaVersion: 2, year: 2026, months: { 11: month } },
      {
        year: 2026, month: '11', today, sections, config,
        assets: positions.assets, liabilities: positions.liabilities, workspaceEntitlement: pro,
      },
    ).financialYear.months['11']
  }

  it('keeps positionAsOf on an Income-only or Expenses-only update and still refreshes at the close', () => {
    for (const sections of [['income'], ['expenses']]) {
      const edited = update(recordedMonth(), sections, '2026-11-20')
      expect(edited.positionAsOf).toBe('2026-11-03')
      expect(loanOf(edited).items['home-loan'].total).toBe(loanOf(recordedMonth()).items['home-loan'].total)
      const { month: closed, refreshed } = close(edited)
      expect(refreshed).toContain('liabilities:home-loan')
      expect(loanOf(closed).items['home-loan'].total).toBeLessThan(loanOf(edited).items['home-loan'].total)
    }
  })

  it('refreshes when assets and liabilities were rebuilt on different days', () => {
    const month = recordedMonth()
    // Liabilities rebuilt on day 20 (after the day-15 payment), assets-only update on day 25.
    const withLoan = update(month, ['liabilities'], '2026-11-20')
    const edited = update(withLoan, ['assets'], '2026-11-25')
    expect(edited.positionAsOf).toBe('2026-11-25')
    const { month: closed, refreshed } = close(edited)
    // Both already reflect everything that happens before the month end (appreciation and payment).
    expect(refreshed).toEqual([])
    expect(flatOf(closed).items.flat.total).toBe(flatOf(edited).items.flat.total)
    // Liability already reflects the payment: nothing left to refresh, and no invented history.
    expect(loanOf(closed).items['home-loan'].total).toBe(loanOf(withLoan).items['home-loan'].total)
    // Reverse: liabilities-only update after an earlier assets refresh.
    const e2 = update(update(month, ['assets'], '2026-11-10'), ['liabilities'], '2026-11-12')
    expect(close(e2).refreshed).toContain('assets:flat')
    expect(close(e2).refreshed).toContain('liabilities:home-loan')
  })

  it('never writes an undefined positionAsOf when the month has none', () => {
    const { positionAsOf, ...withoutDate } = recordedMonth()
    expect(positionAsOf).toBeDefined()
    expect('positionAsOf' in update(withoutDate, ['income'], '2026-11-20')).toBe(false)
  })

  it('refreshes a month whose last flow mutation happened on the last day', () => {
    const edited = update(recordedMonth(), ['income'], '2026-11-30')
    expect(edited.positionAsOf).toBe('2026-11-03')
    expect(close(edited).refreshed).toContain('liabilities:home-loan')
  })
})

describe('entitlement changes around the close', () => {
  it('does not refresh when the entitlement changed after the month ended', () => {
    const entitlement = { ...pro, updatedAt: new Date('2026-12-01T00:30:00Z') }
    const { refreshed } = close(recordedMonth(), { workspaceEntitlement: entitlement })
    expect(refreshed).toEqual([])
  })
  it('refreshes when the entitlement was last written during the month', () => {
    const entitlement = { ...pro, updatedAt: new Date('2026-11-03T09:00:00Z') }
    expect(close(recordedMonth(), { workspaceEntitlement: entitlement }).refreshed.length).toBe(2)
  })
})
