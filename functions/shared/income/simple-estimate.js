/**
 * Simple estimate of an Income category: one `simple` document that stands for the whole category
 * until it is broken down. Its classification is the category's generic subcategory, never a
 * synthetic one, and its calculation mode the first mode of the catalog in
 * `src/config/income-categories.js`.
 */
const SIMPLE_INCOME = {
  employment: { subcategoryId: 'other_employment', mode: 'annual_salary', name: 'Employment' },
  business: { subcategoryId: 'other_business', mode: 'recurring', name: 'Business' },
  rental: { subcategoryId: 'other_rental', mode: 'recurring', name: 'Rental' },
  investments: { subcategoryId: 'other_investment', mode: 'recurring', name: 'Investments' },
  pensions_benefits: { subcategoryId: 'other_pension_benefit', mode: 'annual_salary', name: 'Pensions & benefits' },
  other: { subcategoryId: 'other', mode: 'recurring', name: 'Other' },
}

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
  const category = SIMPLE_INCOME[categoryId]
  if (!category) return null
  return {
    categoryId,
    subcategoryId: category.subcategoryId,
    itemName: category.name,
    notes: '',
    calculation: simpleIncomeCalculation(category.mode, annualValue),
    entryMode: 'simple',
    ownership,
  }
}
