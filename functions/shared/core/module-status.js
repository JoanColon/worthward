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
