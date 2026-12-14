import { getLiabilityCategory } from '../../functions/shared/liabilities/categories.js'

export * from '../../functions/shared/liabilities/categories.js'

export function liabilityCategoryName(categoryId, t) {
  return t(getLiabilityCategory(categoryId)?.nameKey || 'whatIf.debt.title')
}
