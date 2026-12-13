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

/** Distinguishes untouched setup, selected-but-empty modules, populated modules, and explicit none. */
export function financialModuleSetupStatus({
  setupCompleted,
  enabledCategories,
  total,
  hasInformation = false,
}) {
  if (!setupCompleted) return 'not-configured'
  if (!enabledCategories?.length) return 'not-applicable'
  return hasInformation || Number(total) !== 0 ? 'ready' : 'empty'
}

export function canonicalCategories(categories = {}) {
  return Object.fromEntries(
    Object.entries(categories).map(([categoryId, category]) => [
      categoryId,
      { enabled: category.enabled },
    ]),
  )
}
