import { EXPENSE_ENTRY_MODES } from './calculations.js'
import { unclassifiedSubcategoryId } from './categories.js'

const LEGACY_FIELDS = ['isRemainingEstimate', 'remainingEstimateLevel']
const UNCLASSIFIED_LEVELS = ['category', 'subcategory']

/**
 * The single structural rule for Unclassified items, shared by the Functions write path and the
 * fixture/normalization validators. Returns a violation message, or null when the item is canonical:
 * an Unclassified is detailed and always carries its level, a category-level one lives in the
 * category's Unclassified subcategory, a subcategory-level one in an ordinary subcategory, and an
 * ordinary item never carries the level.
 */
export function unclassifiedStructureViolation(data) {
  if (data.isUnclassified !== true) {
    return data.unclassifiedLevel != null ? 'unclassifiedLevel without isUnclassified' : null
  }
  const unclassifiedId = unclassifiedSubcategoryId(data.categoryId)
  if (data.entryMode !== 'detailed') return 'Unclassified must be detailed'
  if (!UNCLASSIFIED_LEVELS.includes(data.unclassifiedLevel)) return 'Unclassified without level'
  if (data.unclassifiedLevel === 'category' && data.subcategoryId !== unclassifiedId) {
    return `category Unclassified outside ${unclassifiedId}`
  }
  if (data.unclassifiedLevel === 'subcategory' && data.subcategoryId === unclassifiedId) {
    return `subcategory Unclassified inside ${unclassifiedId}`
  }
  return null
}

/**
 * Violations of the Expenses Planning contract in a set of items. The same checks gate the
 * dry-run projection and the post-apply verification, so a state that passes behaves like data
 * created by the current application.
 */
export function contractViolations(items) {
  const violations = []
  for (const categoryId of new Set(items.map(({ data }) => data.categoryId))) {
    const category = items.filter(({ data }) => data.categoryId === categoryId && data.archived !== true)
    const simple = category.filter(({ data }) => data.entryMode === 'simple')
    if (simple.length > 1 || (simple.length && category.length > 1)) violations.push(`${categoryId}: a simple total must be the only active item`)
    if (category.filter(({ data }) => data.isUnclassified === true && data.unclassifiedLevel === 'category').length > 1) {
      violations.push(`${categoryId}: more than one category Unclassified`)
    }
  }
  for (const { id, data } of items) {
    const unclassifiedId = unclassifiedSubcategoryId(data.categoryId)
    if (!EXPENSE_ENTRY_MODES.includes(data.entryMode)) violations.push(`${id}: invalid entryMode`)
    if (LEGACY_FIELDS.some((field) => Object.hasOwn(data, field))) violations.push(`${id}: legacy residual fields`)
    const unclassified = unclassifiedStructureViolation(data)
    if (unclassified) violations.push(`${id}: ${unclassified}`)
    if (data.subcategoryId === unclassifiedId && data.archived !== true && data.entryMode === 'detailed' && data.isUnclassified !== true) {
      violations.push(`${id}: a known detailed expense cannot live in ${unclassifiedId}`)
    }
  }
  return violations
}
