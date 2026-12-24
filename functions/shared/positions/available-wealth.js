/**
 * Available Wealth: the numerator of Financial Freedom. It is the gross monetizable wealth of a
 * recorded month: Cash + Investments + Rental property + Land + Other investment real estate. No
 * liability is subtracted (the installments of debts are already part of Cost of Life), the primary
 * home and Business equity are left out, and it is neither net worth nor immediate liquidity.
 *
 * This is the only classifier of those assets: the recorded months, the history, the milestones and
 * the Your Strategy starting position all read it, so they cannot count different assets.
 */
import { roundMoneyOrZero } from '../core/money.js'
import {
  financialYearMonthCategoryValue,
  financialYearMonthSubcategoryValue,
} from './annual-projection.js'

/** Asset categories counted whole (every subcategory, Simple estimates included). */
export const AVAILABLE_WEALTH_CATEGORY_IDS = Object.freeze(['cash', 'investment'])

/** Real estate subcategories that are investments; the primary home is not one of them. */
export const INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS = Object.freeze([
  'rental_property',
  'land',
  'real_estate_other',
])

/** Available Wealth of one recorded month, optionally for the share of one member. */
export function availableWealthAt(financialYear, month, { memberId = 'all' } = {}) {
  const categories = AVAILABLE_WEALTH_CATEGORY_IDS.reduce(
    (total, categoryId) =>
      total + financialYearMonthCategoryValue(financialYear, month, 'assets', categoryId, memberId),
    0,
  )
  const realEstate = INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS.reduce(
    (total, subcategoryId) =>
      total +
      financialYearMonthSubcategoryValue(
        financialYear,
        month,
        'assets',
        'real_estate',
        subcategoryId,
        memberId,
      ),
    0,
  )
  return roundMoneyOrZero(categories + realEstate)
}
