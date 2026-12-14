import { assetCategories, getAssetCategory } from '../assets/categories.js'
import { getLiabilityCategory, liabilityCategories } from '../liabilities/categories.js'

/**
 * Simple estimate of an Assets or Liabilities category: one `simple` document that stands for the
 * whole category until it is broken down. Its classification is the generic subcategory of the
 * category taxonomy, never a synthetic one.
 */
const POSITION_SECTION_DEFINITIONS = {
  assets: { valueField: 'currentValue', categories: assetCategories, getCategory: getAssetCategory },
  liabilities: {
    valueField: 'balance',
    categories: liabilityCategories,
    getCategory: getLiabilityCategory,
  },
}

export const POSITION_SECTIONS = Object.freeze(Object.keys(POSITION_SECTION_DEFINITIONS))

export function positionValueField(section) {
  return POSITION_SECTION_DEFINITIONS[section]?.valueField ?? null
}

/** Category IDs of a position section; empty when the section is not one. */
export function positionCategoryIds(section) {
  return (POSITION_SECTION_DEFINITIONS[section]?.categories ?? []).map(({ id }) => id)
}

/** Canonical document of a category's simple estimate; null when the category is unknown. */
export function buildSimplePositionItem(section, categoryId, { value, ownership }) {
  const definition = POSITION_SECTION_DEFINITIONS[section]
  const category = definition?.getCategory(categoryId)
  if (!category) return null
  return {
    categoryId,
    subcategoryId: category.subcategories.at(-1),
    itemName: category.simpleItemName,
    notes: '',
    [definition.valueField]: value,
    // Liabilities only carry a detail when a model (mortgage) defines them.
    ...(section === 'assets' ? { detail: {} } : {}),
    valueSource: 'manual',
    entryMode: 'simple',
    ownership,
  }
}
