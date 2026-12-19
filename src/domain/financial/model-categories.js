/**
 * Category configuration of a financial section. A category only records whether it is enabled:
 * its value and ownership always live in its item documents.
 */
export function buildModelCategories(categoryIds, selectedCategoryIds) {
  const selected = new Set(selectedCategoryIds)
  return Object.fromEntries(
    categoryIds.map((categoryId) => [categoryId, { enabled: selected.has(categoryId) }]),
  )
}

export {
  financialModuleSetupStatus,
  itemsAwaitValues,
  sectionHasInformation,
} from '../../../functions/shared/core/module-status.js'

export function canonicalCategories(categories = {}) {
  return Object.fromEntries(
    Object.entries(categories).map(([categoryId, category]) => [
      categoryId,
      { enabled: category.enabled },
    ]),
  )
}
