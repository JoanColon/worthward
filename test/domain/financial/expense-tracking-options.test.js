import { describe, expect, it } from 'vitest'
import {
  expenseCategories,
  unclassifiedSubcategoryId,
} from '../../../functions/shared/expenses/categories.js'
import { buildMonthlyExpenseSchedule } from '../../../functions/shared/expenses/calculations.js'
import { isEmptyUnclassified } from '../../../functions/shared/expenses/planning.js'
import { expenseTrackingOptions } from '../../../src/domain/financial/expense-tracking-options.js'

const variants = [
  { estimate: { amount: 0, frequency: 'monthly' }, necessity: 'essential' },
  {
    estimate: { amount: 120, frequency: 'yearly' },
    necessity: 'lifestyle',
    recurrence: 'occasional',
  },
  { estimate: { amount: 5, frequency: 'weekly' }, necessity: null, ownership: { mode: 'shared' } },
]
const itemFor = (categoryId, subcategoryId, index, extra = {}) => ({
  id: `${subcategoryId}-${index}`,
  categoryId,
  subcategoryId,
  entryMode: 'detailed',
  estimate: { amount: 10, frequency: 'monthly' },
  monthlyAmounts: {},
  ...extra,
})
const enabledConfig = {
  categories: Object.fromEntries(expenseCategories.map(({ id }) => [id, { enabled: true }])),
}

describe('expense tracking options', () => {
  it('offers every Planning subcategory of every enabled category regardless of amount, necessity, frequency or ownership', () => {
    const items = expenseCategories.flatMap((category) =>
      category.suggestions.map(({ id }, index) =>
        itemFor(category.id, id, index, variants[index % variants.length]),
      ),
    )
    const options = expenseTrackingOptions(enabledConfig, (id) =>
      items.filter((item) => item.categoryId === id),
    )
    for (const category of expenseCategories) {
      const option = options.find(({ id }) => id === category.id)
      expect(option.rows.map(({ id }) => id).sort()).toEqual(
        category.suggestions.map(({ id }) => id).sort(),
      )
      expect(option.rows.find(({ unclassified }) => unclassified).id).toBe(
        unclassifiedSubcategoryId(category.id),
      )
    }
  })

  it('offers a simple category as a direct toggle and a zero-amount Unclassified item', () => {
    const items = [
      itemFor('food', unclassifiedSubcategoryId('food'), 0, {
        entryMode: 'simple',
        estimate: { amount: 0, frequency: 'monthly' },
      }),
    ]
    const [option] = expenseTrackingOptions(enabledConfig, (id) =>
      items.filter((item) => item.categoryId === id),
    )
    expect(option).toMatchObject({ id: 'food', simpleId: 'food_unclassified' })
  })

  it('does not depend on the selected month or on tracking preferences', () => {
    const items = [
      itemFor('food', 'groceries', 0),
      itemFor('food', 'food_unclassified', 1, { estimate: { amount: 0, frequency: 'monthly' } }),
    ]
    const [option] = expenseTrackingOptions(enabledConfig, (id) =>
      items.filter((item) => item.categoryId === id),
    )
    expect(option.simpleId).toBe('')
    expect(option.rows.map(({ id }) => id)).toEqual(['groceries', 'food_unclassified'])
  })

  it('excludes disabled categories and archived items, and never translates pre-Unclassified ids', () => {
    const items = [
      itemFor('food', 'groceries', 0, { archived: true }),
      itemFor('food', 'food_other', 1),
      itemFor('housing', 'mortgage_rent', 2),
    ]
    const config = { categories: { food: { enabled: true }, housing: { enabled: false } } }
    expect(
      expenseTrackingOptions(config, (id) => items.filter((item) => item.categoryId === id)),
    ).toEqual([])
  })

  it('offers a category Unclassified with a zero budget although Planning hides it as empty', () => {
    const estimate = { amount: 0, frequency: 'monthly' }
    const unclassified = itemFor('food', 'food_unclassified', 0, {
      estimate,
      monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
      isUnclassified: true,
      unclassifiedLevel: 'category',
    })
    expect(isEmptyUnclassified(unclassified)).toBe(true)
    const [option] = expenseTrackingOptions(enabledConfig, () => [
      itemFor('food', 'groceries', 1),
      unclassified,
    ])
    expect(option.rows.map(({ id }) => id)).toEqual(['groceries', 'food_unclassified'])
  })
})
