import { EXPENSE_NECESSITIES } from './calculations.js'

const suggestion = (id, frequency, variability, recurrence, necessity) => ({
  id,
  nameKey: `expenses.suggestions.${id}`,
  defaults: { frequency, variability, recurrence, necessity },
})

/** Canonical ID of a category's Unclassified subcategory; the only place that builds it. */
export const unclassifiedSubcategoryId = (categoryId) => `${categoryId}_unclassified`

// Unclassified inherits its category's classification default.
const unclassifiedSuggestion = (categoryId, necessity) => ({
  ...suggestion(unclassifiedSubcategoryId(categoryId), 'monthly', 'variable', 'recurring', necessity),
  nameKey: 'expenses.suggestions.unclassified',
})

export const expenseCategories = [
  {
    id: 'housing',
    defaults: { necessity: 'essential' },
    icon: 'home',
    suggestions: [
      suggestion('mortgage_rent', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('property_taxes', 'yearly', 'fixed', 'recurring', 'essential'),
      suggestion('home_insurance', 'yearly', 'fixed', 'recurring', 'essential'),
      suggestion('home_repairs', 'yearly', 'variable', 'occasional', 'essential'),
      suggestion('community_fees', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('home_services', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('cleaning', 'monthly', 'variable', 'recurring', 'lifestyle'),
    ],
  },
  {
    id: 'transportation',
    defaults: { necessity: 'essential' },
    icon: 'directions_car',
    suggestions: [
      suggestion('vehicle_payment', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('vehicle_insurance', 'yearly', 'fixed', 'recurring', 'essential'),
      suggestion('fuel_charging', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('vehicle_maintenance', 'yearly', 'variable', 'occasional', 'essential'),
      suggestion('parking', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('vehicle_taxes', 'yearly', 'fixed', 'recurring', 'essential'),
      suggestion('public_transport', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('taxi_ride_sharing', 'monthly', 'variable', 'recurring', 'lifestyle'),
    ],
  },
  {
    id: 'food',
    defaults: { necessity: 'essential' },
    icon: 'restaurant',
    suggestions: [
      suggestion('groceries', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('restaurants_takeaway', 'monthly', 'variable', 'recurring', 'lifestyle'),
      suggestion('coffee_snacks', 'monthly', 'variable', 'recurring', 'lifestyle'),
    ],
  },
  {
    id: 'utilities',
    defaults: { necessity: 'essential' },
    icon: 'bolt',
    suggestions: [
      suggestion('electricity', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('water', 'every_two_months', 'variable', 'recurring', 'essential'),
      suggestion('gas_heating', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('phone', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('internet', 'monthly', 'fixed', 'recurring', 'essential'),
    ],
  },
  {
    id: 'healthcare',
    defaults: { necessity: 'essential' },
    icon: 'health_and_safety',
    suggestions: [
      suggestion('health_insurance', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('life_insurance', 'yearly', 'fixed', 'recurring', 'essential'),
      suggestion('medical_care', 'yearly', 'variable', 'occasional', 'essential'),
      suggestion('dental_vision', 'yearly', 'variable', 'occasional', 'essential'),
      suggestion('medication', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('medical_supplies', 'yearly', 'variable', 'occasional', 'essential'),
    ],
  },
  {
    id: 'debt',
    defaults: { necessity: 'essential' },
    icon: 'credit_score',
    suggestions: [
      suggestion('personal_loan', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('student_loan', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('credit_card', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('other_debt', 'monthly', 'fixed', 'recurring', 'essential'),
    ],
  },
  {
    id: 'personal',
    defaults: { necessity: 'lifestyle' },
    icon: 'person',
    suggestions: [
      suggestion('clothes_shoes', 'yearly', 'variable', 'occasional', 'essential'),
      suggestion('personal_care', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('gym_fitness', 'monthly', 'fixed', 'recurring', 'lifestyle'),
      suggestion('gifts', 'yearly', 'variable', 'occasional', 'lifestyle'),
      suggestion('subscriptions', 'monthly', 'fixed', 'recurring', 'lifestyle'),
      suggestion('pets', 'monthly', 'variable', 'recurring', 'essential'),
    ],
  },
  {
    id: 'leisure',
    defaults: { necessity: 'lifestyle' },
    icon: 'movie',
    suggestions: [
      suggestion('streaming', 'monthly', 'fixed', 'recurring', 'lifestyle'),
      suggestion('hobbies', 'monthly', 'variable', 'recurring', 'lifestyle'),
      suggestion('events', 'yearly', 'variable', 'occasional', 'lifestyle'),
      suggestion('entertainment', 'monthly', 'variable', 'recurring', 'lifestyle'),
    ],
  },
  {
    id: 'travel',
    defaults: { necessity: 'lifestyle' },
    icon: 'flight',
    suggestions: [
      suggestion('holidays', 'yearly', 'variable', 'recurring', 'lifestyle'),
      suggestion('accommodation', 'yearly', 'variable', 'occasional', 'lifestyle'),
      suggestion('flights_transport', 'yearly', 'variable', 'occasional', 'lifestyle'),
    ],
  },
  {
    id: 'education_childcare',
    defaults: { necessity: 'essential' },
    icon: 'school',
    suggestions: [
      suggestion('school_education', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('daycare', 'monthly', 'fixed', 'recurring', 'essential'),
      suggestion('babysitter', 'monthly', 'variable', 'recurring', 'essential'),
      suggestion('kids_clothes', 'yearly', 'variable', 'occasional', 'essential'),
      suggestion('activities', 'monthly', 'variable', 'recurring', 'lifestyle'),
    ],
  },
  {
    id: 'other',
    defaults: { necessity: 'lifestyle' },
    icon: 'category',
    suggestions: [suggestion('other', 'monthly', 'variable', 'recurring', 'lifestyle')],
  },
].map((category) => ({
  ...category,
  suggestions: [
    ...category.suggestions,
    unclassifiedSuggestion(category.id, category.defaults.necessity),
  ],
  nameKey: `expenses.categories.${category.id}.name`,
  descriptionKey: `expenses.categories.${category.id}.description`,
}))

export const expenseCategoryIds = expenseCategories.map((category) => category.id)

export function getExpenseCategory(categoryId) {
  return expenseCategories.find((category) => category.id === categoryId) || null
}

/**
 * Classification default for a new expense: its subcategory's, or its category's for a
 * category-level estimate. Returns null only for an unknown category.
 */
export function defaultExpenseNecessity(categoryId, subcategoryId = null) {
  const category = getExpenseCategory(categoryId)
  if (!category) return null
  const subcategory = category.suggestions.find(({ id }) => id === subcategoryId)
  return subcategory?.defaults.necessity ?? category.defaults.necessity
}

/**
 * Keeps a valid user choice and otherwise applies the taxonomy default. Planning flows call it
 * only for new or edited expenses, so stored history and residuals keep their classification.
 */
export function classifiedExpense(expense) {
  if (EXPENSE_NECESSITIES.includes(expense?.necessity)) return expense
  return { ...expense, necessity: defaultExpenseNecessity(expense?.categoryId, expense?.subcategoryId) }
}

export function getExpenseSubcategory(subcategoryId) {
  for (const category of expenseCategories) {
    const subcategory = category.suggestions.find(({ id }) => id === subcategoryId)
    if (subcategory) return { ...subcategory, categoryId: category.id }
  }
  return null
}
