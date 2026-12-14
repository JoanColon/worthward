import { getIncomeCategory } from './categories.js'

/**
 * Simple estimate of an Income category: one `simple` document that stands for the whole category
 * until it is broken down. Its classification is the category's generic subcategory, never a
 * synthetic one, and its calculation mode the first mode of the category in the taxonomy.
 */

/** Calculation of a simple income that yields `annualValue` a year in the given mode. */
export function simpleIncomeCalculation(mode, annualValue) {
  if (mode === 'annual_salary') return { mode, annualAmount: annualValue, paymentsPerYear: 12 }
  if (mode === 'monthly_schedule') {
    return { mode, monthlyAmount: annualValue / 12, extrasByMonth: {} }
  }
  if (mode === 'one_time') return { mode, amount: annualValue, month: 'january' }
  return { mode: 'recurring', amount: annualValue, frequency: 'yearly' }
}

/** Canonical document of a category's simple estimate; null when the category is unknown. */
export function buildSimpleIncomeItem(categoryId, { annualValue, ownership }) {
  const category = getIncomeCategory(categoryId)
  if (!category) return null
  return {
    categoryId,
    subcategoryId: category.subcategories.at(-1),
    itemName: category.simpleItemName,
    notes: '',
    calculation: simpleIncomeCalculation(category.calculationModes[0], annualValue),
    entryMode: 'simple',
    ownership,
  }
}
