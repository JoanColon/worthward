/**
 * Simple estimate of an Assets or Liabilities category: one `simple` document that stands for the
 * whole category until it is broken down. Its classification is the category's generic
 * subcategory, never a synthetic one, so the taxonomy stays the single source of subcategories.
 */
const SIMPLE_ESTIMATES = {
  assets: {
    valueField: 'currentValue',
    categories: {
      real_estate: { subcategoryId: 'real_estate_other', name: 'Real estate' },
      investment: { subcategoryId: 'investment_other', name: 'Investments' },
      cash: { subcategoryId: 'cash_other', name: 'Cash & savings' },
      business: { subcategoryId: 'business_other', name: 'Business' },
      vehicle_valuable: { subcategoryId: 'vehicle_valuable_other', name: 'Vehicles & valuables' },
      other: { subcategoryId: 'other', name: 'Other' },
    },
  },
  liabilities: {
    valueField: 'balance',
    categories: {
      mortgage: { subcategoryId: 'mortgage', name: 'Mortgage' },
      car_loan: { subcategoryId: 'car_loan', name: 'Car loan' },
      student_loan: { subcategoryId: 'student_loan', name: 'Student loan' },
      personal_loan: { subcategoryId: 'personal_loan', name: 'Personal loan' },
      credit_card_debt: { subcategoryId: 'credit_card_debt', name: 'Credit card debt' },
      other_debt: { subcategoryId: 'other_debt', name: 'Other debt' },
    },
  },
}

export const POSITION_SECTIONS = Object.freeze(Object.keys(SIMPLE_ESTIMATES))

export function positionValueField(section) {
  return SIMPLE_ESTIMATES[section]?.valueField ?? null
}

export function positionCategoryIds(section) {
  return Object.keys(SIMPLE_ESTIMATES[section]?.categories ?? {})
}

/** Canonical document of a category's simple estimate; null when the category is unknown. */
export function buildSimplePositionItem(section, categoryId, { value, ownership }) {
  const definition = SIMPLE_ESTIMATES[section]
  const category = definition?.categories[categoryId]
  if (!category) return null
  return {
    categoryId,
    subcategoryId: category.subcategoryId,
    itemName: category.name,
    notes: '',
    [definition.valueField]: value,
    // Liabilities only carry a detail when a model (mortgage) defines them.
    ...(section === 'assets' ? { detail: {} } : {}),
    valueSource: 'manual',
    entryMode: 'simple',
    ownership,
  }
}
