import {
  expenseCategories,
  getExpenseSubcategory,
  unclassifiedSubcategoryId,
} from '../../../functions/shared/expenses/categories.js'
import { simpleCategoryItem } from '../../../functions/shared/core/breakdown.js'
import { expensePlanningAnnualAmount } from '../../../functions/shared/expenses/planning.js'
import { isExpenseTrackingEligible } from '../../../functions/shared/expenses/tracker-ux.js'

/**
 * Manager options come only from Planning: every eligible item of every enabled category is
 * offered, whatever its amount, necessity, frequency, ownership or payments in a month. The
 * taxonomy only identifies a subcategory; an id it does not define (pre-Unclassified data) is
 * never translated and therefore is not listed.
 */
export function expenseTrackingOptions(config, itemsForCategory) {
  return expenseCategories
    .filter((category) => config?.categories?.[category.id]?.enabled)
    .map((category) => {
      const items = itemsForCategory(category.id).filter((item) =>
        isExpenseTrackingEligible(item, config),
      )
      const rows = [...new Set(items.map(({ subcategoryId }) => subcategoryId))]
        .filter((id) => getExpenseSubcategory(id))
        .map((id) => ({
          id,
          unclassified: id === unclassifiedSubcategoryId(category.id),
          annual: expensePlanningAnnualAmount(
            items.filter(({ subcategoryId }) => subcategoryId === id),
          ),
        }))
        .sort((a, b) => Number(a.unclassified) - Number(b.unclassified) || b.annual - a.annual)
      if (!rows.length) return null
      const simple = simpleCategoryItem(items)
      return {
        id: category.id,
        simpleId: simple?.subcategoryId || '',
        rows,
        annual: expensePlanningAnnualAmount(items),
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.annual - a.annual)
}
