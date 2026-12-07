import { unclassifiedSubcategoryId } from './categories.js'

const LEGACY_FIELDS = ['isRemainingEstimate', 'remainingEstimateLevel']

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
    if (category.filter(({ data }) => data.isUnclassified === true && (data.unclassifiedLevel || 'category') === 'category').length > 1) {
      violations.push(`${categoryId}: more than one category Unclassified`)
    }
  }
  for (const { id, data } of items) {
    const unclassifiedId = unclassifiedSubcategoryId(data.categoryId)
    if (!['simple', 'detailed'].includes(data.entryMode)) violations.push(`${id}: invalid entryMode`)
    if (LEGACY_FIELDS.some((field) => Object.hasOwn(data, field))) violations.push(`${id}: legacy residual fields`)
    if (data.isUnclassified === true) {
      if (data.entryMode !== 'detailed') violations.push(`${id}: Unclassified must be detailed`)
      if (!['category', 'subcategory'].includes(data.unclassifiedLevel)) violations.push(`${id}: Unclassified without level`)
      if (data.unclassifiedLevel === 'category' && data.subcategoryId !== unclassifiedId) violations.push(`${id}: category Unclassified outside ${unclassifiedId}`)
    } else if (data.unclassifiedLevel != null) violations.push(`${id}: unclassifiedLevel without isUnclassified`)
    if (data.subcategoryId === unclassifiedId && data.archived !== true && data.entryMode === 'detailed' && data.isUnclassified !== true) {
      violations.push(`${id}: a known detailed expense cannot live in ${unclassifiedId}`)
    }
  }
  return violations
}
