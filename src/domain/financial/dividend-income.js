import { financialYearIncomeModelItemValue } from '../../../functions/shared/positions/annual-projection.js'

/**
 * Items of the Income categories `categoryId` (and `subcategoryId` when given) of a financial year:
 * the identity and links an item records in its months, and its annual amount for the member scope
 * (ownership percentages already applied by `memberValues`). One entry per item, whatever the number
 * of months it appears in; items without an amount are left out.
 */
export function listIncomeItems(financialYear, memberId, { categoryId, subcategoryId = null }) {
  const found = new Map()
  for (const month of Object.values(financialYear?.months || {})) {
    const category = month?.income?.categories?.[categoryId]
    for (const [subId, subcategory] of Object.entries(category?.subcategories || {})) {
      if (subcategoryId && subId !== subcategoryId) continue
      for (const [id, item] of Object.entries(subcategory?.items || {})) {
        if (!found.has(id)) found.set(id, { id, categoryId, subcategoryId: subId, item })
      }
    }
  }
  return [...found.values()]
    .map(({ id, categoryId: category, subcategoryId: subcategory, item }) => ({
      id,
      subcategoryId: subcategory,
      name: item.itemName || '',
      annualAmount: financialYearIncomeModelItemValue(
        financialYear,
        category,
        subcategory,
        id,
        memberId,
      ),
      disposablePercent: Number.isFinite(Number(item.disposablePercentage))
        ? Number(item.disposablePercentage)
        : 100,
      portfolioAssetId: item.portfolioAssetId ?? null,
      propertyAssetId: item.propertyAssetId ?? null,
      // Only a dividend whose amount the linked portfolio supplies is known to be net.
      netGuaranteed: Boolean(item.portfolioAssetId && item.portfolioIncomeSync),
    }))
    .filter(({ annualAmount }) => annualAmount > 0)
}

/** Dividend income items of the financial year, annual and for the member scope. */
export function listDividendIncome(financialYear, memberId = 'all') {
  return listIncomeItems(financialYear, memberId, {
    categoryId: 'investments',
    subcategoryId: 'dividends',
  })
}

/** Rental income items of the financial year, annual and for the member scope. */
export function listRentalIncome(financialYear, memberId = 'all') {
  return listIncomeItems(financialYear, memberId, { categoryId: 'rental' })
}
