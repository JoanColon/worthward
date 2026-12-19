/**
 * Availability of one financial module: untouched setup, explicit none, selected-but-empty, or
 * holding information. Read by the Dashboard for the current model and recorded per month in
 * `financialYears` as `moduleStatus`.
 */
export const MODULE_STATUSES = Object.freeze(['not-configured', 'not-applicable', 'empty', 'ready'])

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

/**
 * Whether a section holds only template placeholders (`valuePending`): zeros nobody has provided.
 * Saving an item removes its flag, so this needs no separate onboarding state.
 */
export function itemsAwaitValues(items) {
  return items.length > 0 && items.every((item) => item.valuePending === true)
}

/**
 * Whether a month section holds at least one item the user provided. `modelItems` are the source
 * documents; a non-zero amount is covered by `total` in `financialModuleSetupStatus`.
 */
export function sectionHasInformation(section, modelItems = []) {
  const pending = new Set(
    modelItems.filter((item) => item.valuePending === true).map(({ id }) => id),
  )
  return Object.values(section?.categories || {}).some((category) =>
    Object.values(category?.subcategories || {}).some((subcategory) =>
      Object.keys(subcategory?.items || {}).some((id) => !pending.has(id)),
    ),
  )
}
