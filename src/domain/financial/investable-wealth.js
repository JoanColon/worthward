import {
  financialYearMonthCategoryValue,
  financialYearMonthItemValue,
  financialYearMonthSubcategoryValue,
  financialYearMonthValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { roundMoneyOrZero } from '../../../functions/shared/core/money.js'

const INVESTABLE_ASSET_CATEGORY_IDS = Object.freeze(['cash', 'investment'])
const INVESTABLE_REAL_ESTATE_SUBCATEGORY_IDS = Object.freeze([
  'rental_property',
  'land',
  'real_estate_other',
])

/** Mortgages linked to a primary home in one month, as that month records them. */
export function primaryHomeMortgageLiabilityIds(monthSnapshot) {
  const homes = monthSnapshot?.assets?.categories?.real_estate?.subcategories?.primary_home?.items
  return new Set(
    Object.values(homes || {})
      .map(({ mortgageLiabilityId }) => mortgageLiabilityId)
      .filter(Boolean),
  )
}

/**
 * Net investable wealth of one month. Classification, mortgage link and balances all come from that
 * month, so a recorded month never depends on the current Financial Model and the model plan is
 * valued with its own links.
 */
export function investableWealthAt(financialYear, month, { memberId = 'all' } = {}) {
  const excludedLiabilityIds = primaryHomeMortgageLiabilityIds(financialYear?.months?.[month])
  const investableAssets =
    INVESTABLE_ASSET_CATEGORY_IDS.reduce(
      (total, categoryId) =>
        total +
        financialYearMonthCategoryValue(financialYear, month, 'assets', categoryId, memberId),
      0,
    ) +
    INVESTABLE_REAL_ESTATE_SUBCATEGORY_IDS.reduce(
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
  const excludedLiabilities = [...excludedLiabilityIds].reduce(
    (total, liabilityId) =>
      total +
      financialYearMonthItemValue(financialYear, month, 'liabilities', liabilityId, memberId),
    0,
  )
  const includedLiabilities =
    financialYearMonthValue(financialYear, month, 'liabilities', memberId) - excludedLiabilities

  return roundMoneyOrZero(investableAssets - includedLiabilities)
}
