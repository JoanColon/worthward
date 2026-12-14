import { categoryStructureViolations, itemStructureViolation } from '../core/breakdown.js'
import { unclassifiedSubcategoryId } from './categories.js'
import { isEmptyUnclassified } from './planning.js'

const LEGACY_FIELDS = ['isRemainingEstimate', 'remainingEstimateLevel']
/**
 * Expenses apply the common structural contract with two additions: the entry mode is always
 * stored, and the category residual lives in its own subcategory.
 */
export const expenseStructureViolation = (data) =>
  itemStructureViolation(data, {
    categoryResidualSubcategoryId: unclassifiedSubcategoryId(data.categoryId),
  })

/** Common category rules plus one Unclassified per subcategory. */
export function expenseCategoryViolations(activeItems) {
  const violations = categoryStructureViolations(activeItems)
  const subcategories = activeItems
    .filter((item) => item.unclassifiedLevel === 'subcategory' && !isEmptyUnclassified(item))
    .map(({ subcategoryId }) => subcategoryId)
  if (new Set(subcategories).size < subcategories.length) {
    violations.push('more than one subcategory Unclassified in a subcategory')
  }
  return violations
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
    for (const violation of expenseCategoryViolations(category.map(({ data }) => data))) {
      violations.push(`${categoryId}: ${violation}`)
    }
  }
  for (const { id, data } of items) {
    const unclassifiedId = unclassifiedSubcategoryId(data.categoryId)
    if (LEGACY_FIELDS.some((field) => Object.hasOwn(data, field))) violations.push(`${id}: legacy residual fields`)
    const structure = expenseStructureViolation(data)
    if (structure) violations.push(`${id}: ${structure}`)
    if (data.subcategoryId === unclassifiedId && data.archived !== true && data.entryMode === 'detailed' && data.isUnclassified !== true) {
      violations.push(`${id}: a known detailed expense cannot live in ${unclassifiedId}`)
    }
  }
  return violations
}
