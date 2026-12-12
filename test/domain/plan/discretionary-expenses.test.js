import { describe, expect, it } from 'vitest'
import {
  listDiscretionaryExpenses,
  normalizeDiscretionaryExpenseIds,
  resolveDiscretionarySelection,
  resolveWhatIfSavingsInputs,
} from '../../../functions/shared/plan/discretionary-expenses.js'
import { financialYearExpenseNecessityValue } from '../../../functions/shared/positions/annual-projection.js'
import {
  calculateSavingsCapacityScenario,
  normalizeWhatIfConfig,
} from '../../../functions/shared/plan/what-if.js'

const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'))

function item(
  itemName,
  necessity,
  effective,
  memberValues = { ana: effective / 2, leo: effective / 2 },
) {
  return { itemName, necessity, effective, memberValues }
}

// Builds a year from per-month category maps; `perMonth(month)` returns the categories of that month.
function year(perMonth) {
  return {
    months: Object.fromEntries(
      MONTHS.map((month) => [month, { expenses: { categories: perMonth(month) } }]),
    ),
  }
}

const model = year((month) => ({
  food: {
    subcategories: {
      dining: {
        items: {
          restaurants: item('Restaurants', 'lifestyle', 120),
          groceries: item('Groceries', 'essential', 400),
        },
      },
    },
  },
  leisure: {
    subcategories: {
      leisure_unclassified: { items: { leisureTotal: item('', 'lifestyle', 60) } },
      streaming: {
        // Quarterly subscription: only three months carry an amount.
        items: { tv: item('TV', 'lifestyle', ['03', '06', '09', '12'].includes(month) ? 90 : 0) },
      },
    },
  },
  personal: {
    subcategories: {
      misc: { items: { unknown: item('Unknown', null, 75), free: item('Free', 'lifestyle', 0) } },
    },
  },
}))

const ids = (entries) => entries.map(({ id }) => id).sort()

describe('discretionary expenses of the financial model', () => {
  it('lists only non-zero lifestyle expenses, one entry per model item', () => {
    const entries = listDiscretionaryExpenses(model)
    expect(ids(entries)).toEqual(['leisureTotal', 'restaurants', 'tv'])
    expect(entries.find(({ id }) => id === 'restaurants')).toMatchObject({
      categoryId: 'food',
      name: 'Restaurants',
      annual: 1440,
      monthly: 120,
    })
  })

  it('derives the monthly equivalent from the annual amount, respecting periodicity', () => {
    const tv = listDiscretionaryExpenses(model).find(({ id }) => id === 'tv')
    expect(tv.annual).toBe(360)
    expect(tv.monthly).toBe(30)
  })

  it('selecting everything matches the Discretionary spending total', () => {
    const entries = listDiscretionaryExpenses(model)
    const all = resolveDiscretionarySelection(entries, ids(entries))
    expect(all.annual).toBe(financialYearExpenseNecessityValue(model, 'lifestyle'))
    expect(all.monthly).toBe(all.annual / 12)
  })

  it('respects the member scope', () => {
    const entries = listDiscretionaryExpenses(model, 'ana')
    const all = resolveDiscretionarySelection(entries, ids(entries))
    expect(all.annual).toBe(financialYearExpenseNecessityValue(model, 'lifestyle', 'ana'))
    expect(entries.find(({ id }) => id === 'restaurants').monthly).toBe(60)
  })

  it('never counts a simple total and its detailed items together', () => {
    // A subcategory whose items exist is read through its items; the subcategory itself is only used
    // when it has none.
    const mixed = year(() => ({
      food: {
        subcategories: {
          detailed: {
            necessity: 'lifestyle',
            effective: 999,
            items: { a: item('A', 'lifestyle', 10) },
          },
          simple: { necessity: 'lifestyle', effective: 25, memberValues: { ana: 25 }, items: {} },
        },
      },
    }))
    const entries = listDiscretionaryExpenses(mixed)
    expect(ids(entries)).toEqual(['a', 'food:simple'])
    expect(resolveDiscretionarySelection(entries, ids(entries)).annual).toBe(
      financialYearExpenseNecessityValue(mixed, 'lifestyle'),
    )
  })
})

describe('selection of expenses', () => {
  const entries = listDiscretionaryExpenses(model)

  it('sums one or several selected expenses and updates on deselection', () => {
    expect(resolveDiscretionarySelection(entries, ['restaurants']).monthly).toBe(120)
    expect(resolveDiscretionarySelection(entries, ['restaurants', 'tv']).monthly).toBe(150)
    expect(resolveDiscretionarySelection(entries, ['tv']).monthly).toBe(30)
    expect(resolveDiscretionarySelection(entries, []).monthly).toBe(0)
  })

  it('ignores removed or reclassified expenses instead of producing stale amounts', () => {
    const resolved = resolveDiscretionarySelection(entries, ['restaurants', 'groceries', 'deleted'])
    expect(resolved.monthly).toBe(120)
    expect(resolved.missingIds).toEqual(['groceries', 'deleted'])
  })

  it('derives the savings from current model amounts, not from a stored amount', () => {
    const config = { discretionaryExpenseIds: ['restaurants'], extraMonthlySavings: 999 }
    expect(resolveWhatIfSavingsInputs(config, entries).extraMonthlySavings).toBe(120)
    const raised = listDiscretionaryExpenses(
      year(() => ({
        food: {
          subcategories: {
            dining: { items: { restaurants: item('Restaurants', 'lifestyle', 200) } },
          },
        },
      })),
    )
    expect(resolveWhatIfSavingsInputs(config, raised).extraMonthlySavings).toBe(200)
  })

  it('keeps percentage presets and legacy amounts working without a selection', () => {
    expect(resolveWhatIfSavingsInputs({ discretionaryReductionPercent: 25 }, entries)).toEqual({
      reductionPercent: 25,
      extraMonthlySavings: 0,
      source: 'percentage',
    })
    expect(
      resolveWhatIfSavingsInputs(
        { discretionaryReductionPercent: 25, extraMonthlySavings: 80 },
        entries,
      ),
    ).toMatchObject({ reductionPercent: 0, extraMonthlySavings: 80, source: 'amount' })
  })

  it('feeds the existing simulation: every expense selected equals a 100% reduction', () => {
    const base = {
      availableIncome: 60000,
      costOfLife: 30000,
      discretionary: financialYearExpenseNecessityValue(model, 'lifestyle'),
    }
    const inputs = resolveWhatIfSavingsInputs({ discretionaryExpenseIds: ids(entries) }, entries)
    const fromSelection = calculateSavingsCapacityScenario({ ...base, ...inputs })
    const fullReduction = calculateSavingsCapacityScenario({ ...base, reductionPercent: 100 })
    expect(fromSelection.extraSavings).toBe(fullReduction.extraSavings)
    expect(fromSelection.simulatedSavingsCapacity).toBe(fullReduction.simulatedSavingsCapacity)
  })
})

describe('what if configuration', () => {
  it('normalises, deduplicates and bounds the saved expense ids', () => {
    expect(normalizeDiscretionaryExpenseIds(['a', 'a', ' b ', '', 3, null])).toEqual(['a', 'b'])
    expect(normalizeDiscretionaryExpenseIds('nope')).toEqual([])
    expect(
      normalizeDiscretionaryExpenseIds(Array.from({ length: 500 }, (_, i) => `id${i}`)),
    ).toHaveLength(200)
  })

  it('defaults legacy documents to no selection', () => {
    expect(
      normalizeWhatIfConfig({ discretionaryReductionPercent: 10 }).discretionaryExpenseIds,
    ).toEqual([])
    expect(
      normalizeWhatIfConfig({ discretionaryExpenseIds: ['x'] }).discretionaryExpenseIds,
    ).toEqual(['x'])
  })
})
