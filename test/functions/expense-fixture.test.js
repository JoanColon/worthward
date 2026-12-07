import { describe, expect, it } from 'vitest'
import { validateExpenseFixture } from '../../functions/shared/expenses/fixture-validation.js'

const root = 'workspaces/worthward_demo'
const fixture = () => ({
  [`${root}/modelExpenses/car-1`]: { entryMode: 'detailed' },
  [`${root}/expenseTracking/2026-10`]: {
    schemaVersion: 2,
    entries: [{ id: 'entry-a', itemId: 'car-1', amount: 135 }],
    reconciliation: { 'car-1': { decision: 'tracked' } },
  },
  [`${root}/financialYears/2026`]: {
    schemaVersion: 2,
    months: {
      '10': {
        expenses: {
          categories: {
            transportation: {
              subcategories: {
                fuel_charging: {
                  items: { 'car-1': { estimated: 120, actual: 135, effective: 135, source: 'tracked' } },
                },
              },
            },
          },
        },
      },
    },
  },
})

describe('canonical demo expense fixtures', () => {
  it('accepts a numeric zero in monthly expense snapshots', () => {
    const data = fixture()
    const snapshot = { estimated: 0, actual: 135, effective: 135, source: 'tracked' }
    data[`${root}/financialYears/2026`].months['10'] = { expenses: { categories: { transportation: { subcategories: { fuel_charging: { items: { 'car-1': snapshot } } } } } } }
    expect(() => validateExpenseFixture(data)).not.toThrow()
  })
  it('rejects pre-Unclassified names without translating them', () => {
    const legacyItem = fixture()
    legacyItem[`${root}/modelExpenses/car-1`] = { entryMode: 'detailed', isRemainingEstimate: true }
    expect(() => validateExpenseFixture(legacyItem)).toThrow('Legacy')
    const legacyId = fixture()
    legacyId[`${root}/modelExpenses/car-1`] = { entryMode: 'simple', categoryId: 'food', subcategoryId: 'food_other' }
    expect(() => validateExpenseFixture(legacyId)).toThrow('Legacy')
    const legacyPreference = fixture()
    legacyPreference[`${root}/modelConfig/expenseTracking`] = { schemaVersion: 2, enabledSubcategories: ['travel_other'] }
    expect(() => validateExpenseFixture(legacyPreference)).toThrow('Legacy')
    const legacySnapshot = fixture()
    legacySnapshot[`${root}/financialYears/2026`].months['10'].expenses.categories.transportation.subcategories.transportation_other = { items: {} }
    expect(() => validateExpenseFixture(legacySnapshot)).toThrow('Legacy')
    const current = fixture()
    current[`${root}/modelExpenses/car-1`] = { entryMode: 'simple', categoryId: 'other', subcategoryId: 'other_unclassified' }
    expect(() => validateExpenseFixture(current)).not.toThrow()
  })
  it('accepts a single canonical contract', () => expect(() => validateExpenseFixture(fixture())).not.toThrow())
  it('rejects tracking references missing from the month snapshot', () => {
    const data = fixture()
    data[`${root}/expenseTracking/2026-10`].reconciliation.ghost = { decision: 'model' }
    expect(() => validateExpenseFixture(data)).toThrow('Orphan')
  })
  it('accepts history whose item is no longer in the editable model', () => {
    const data = fixture()
    delete data[`${root}/modelExpenses/car-1`]
    expect(() => validateExpenseFixture(data)).not.toThrow()
  })
  it('rejects review state in reconciliation', () => {
    const data = fixture()
    data[`${root}/expenseTracking/2026-10`].reconciliation['car-1'].status = 'reviewed'
    expect(() => validateExpenseFixture(data)).toThrow('Non-canonical tracking reconciliation')
  })
  it('rejects a projected effective amount that does not follow the decision', () => {
    const data = fixture()
    data[`${root}/financialYears/2026`].months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].effective = 255
    expect(() => validateExpenseFixture(data)).toThrow('source mismatch')
  })
  it('rejects old tracking documents instead of converting them', () => {
    const data = fixture()
    data[`${root}/expenseTracking/2026-10`] = { schemaVersion: 1, categories: {} }
    expect(() => validateExpenseFixture(data)).toThrow('Unsupported')
  })
  it('rejects redundant persisted totals', () => {
    const data = fixture()
    data[`${root}/expenseTracking/2026-10`].total = 135
    expect(() => validateExpenseFixture(data)).toThrow('Derived')
  })
  it('rejects tracking without its matching FinancialYear month', () => {
    const data = fixture()
    delete data[`${root}/financialYears/2026`].months['10']
    expect(() => validateExpenseFixture(data)).toThrow('Missing expense projection')
  })
  it('rejects a Tracker decision inconsistent with the projected item source', () => {
    const data = fixture()
    data[`${root}/financialYears/2026`].months['10'].expenses.categories.transportation.subcategories.fuel_charging.items['car-1'].source = 'model'
    expect(() => validateExpenseFixture(data)).toThrow('source mismatch')
  })

  it('rejects data that does not follow the current Unclassified contract', () => {
    const invalid = (items) => {
      const data = fixture()
      for (const [id, item] of Object.entries(items)) data[`${root}/modelExpenses/${id}`] = item
      return () => validateExpenseFixture(data)
    }
    const simple = { entryMode: 'simple', categoryId: 'food', subcategoryId: 'food_unclassified' }
    const known = { entryMode: 'detailed', categoryId: 'food', subcategoryId: 'groceries' }
    const residual = { entryMode: 'detailed', categoryId: 'food', subcategoryId: 'food_unclassified', isUnclassified: true, unclassifiedLevel: 'category' }
    expect(invalid({ a: simple, b: known })).toThrow('simple total')
    expect(invalid({ a: { ...known, subcategoryId: 'food_unclassified' } })).toThrow('known detailed expense')
    expect(invalid({ a: { ...residual, unclassifiedLevel: undefined } })).toThrow('without level')
    expect(invalid({ a: { ...residual, entryMode: 'simple' } })).toThrow('must be detailed')
    expect(invalid({ a: { ...known, unclassifiedLevel: 'category' } })).toThrow('without isUnclassified')
    expect(invalid({ a: { ...known, isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'food_unclassified' } })).toThrow('subcategory Unclassified inside')
    expect(invalid({ a: { ...known, isUnclassified: true, unclassifiedLevel: 'subcategory' } })).not.toThrow()
    expect(invalid({ a: simple })).not.toThrow()
    expect(invalid({ a: known, b: residual })).not.toThrow()
  })
})
