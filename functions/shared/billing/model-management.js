/**
 * Portable model-authority rules. Persist only the user's source choice; active and paused are
 * derived from the workspace entitlement at the requested instant.
 */
import { dateInFinancialTimeZone, requireCanonicalDate } from '../core/dates.js'
import { timestampMillis, workspaceEntitlementIsPro } from './entitlements.js'

const MODEL_VALUE_SOURCES = Object.freeze({
  MANUAL: 'manual',
  MODEL: 'model',
})

export const MODEL_MANAGEMENT_STATES = Object.freeze({
  MANUAL: 'manual',
  ACTIVE: 'active',
  PAUSED: 'paused',
})

/** Reports whether an item preserves any non-empty Layer 3 detail. */
export function financialItemHasAdvancedDetail(item) {
  const detail = item?.detail
  return Boolean(
    detail &&
      typeof detail === 'object' &&
      !Array.isArray(detail) &&
      Object.values(detail).some((value) => value != null),
  )
}

/** Reports whether a persisted financial item contains a model that controls its L2 value. */
export function financialItemHasControllingModel(section, item) {
  if (section === 'assets') {
    return Boolean(
      item?.detail?.realEstate?.schemaVersion === 2 ||
        item?.detail?.portfolio?.spreadsheetUrl,
    )
  }
  if (section === 'liabilities') return item?.detail?.mortgage?.schemaVersion === 2
  return false
}

/**
 * Resolves the persisted source choice of one item. A controlling model must carry an explicit,
 * valid `valueSource`; nothing is inferred when reading. Without a model the item is manual.
 */
export function resolveModelValueSource({ hasModel = false, valueSource } = {}) {
  if (valueSource != null && !Object.values(MODEL_VALUE_SOURCES).includes(valueSource)) {
    throw new RangeError('A valid model value source is required')
  }
  if (!hasModel) return MODEL_VALUE_SOURCES.MANUAL
  if (valueSource == null) throw new RangeError('A controlling model requires an explicit value source')
  return valueSource
}

/**
 * Canonicalizes the source choice when an item is written. A model being created without an
 * explicit choice defaults to "model", so every persisted controlling model has an explicit value.
 */
export function canonicalModelValueSource({ hasModel = false, valueSource } = {}) {
  return resolveModelValueSource({
    hasModel,
    valueSource: hasModel && valueSource == null ? MODEL_VALUE_SOURCES.MODEL : valueSource,
  })
}

/** Resolves whether L2 is manual, actively model-controlled, or paused by loss of Pro. */
export function resolveModelManagement({
  hasModel = false,
  valueSource,
  workspaceEntitlement,
  now = Date.now(),
} = {}) {
  const source = resolveModelValueSource({ hasModel, valueSource })
  if (source === MODEL_VALUE_SOURCES.MANUAL) return MODEL_MANAGEMENT_STATES.MANUAL
  if (workspaceEntitlementIsPro(workspaceEntitlement, { now })) {
    return MODEL_MANAGEMENT_STATES.ACTIVE
  }
  return MODEL_MANAGEMENT_STATES.PAUSED
}

/** Returns the last instant at which premium automation was authorized. */
export function modelAutomationCutoffMillis(workspaceEntitlement) {
  const projectedExpiry = timestampMillis(workspaceEntitlement?.expiresAt)
  if (workspaceEntitlement?.tier === 'pro' && projectedExpiry > 0) return projectedExpiry
  return timestampMillis(workspaceEntitlement?.lastProEndedAt)
}

/**
 * Clamps a requested financial date to the entitlement cutoff only while the model is paused.
 */
export function effectiveModelDate({
  requestedDate,
  hasModel = false,
  valueSource,
  workspaceEntitlement,
  now = Date.now(),
  timeZone = 'Europe/Madrid',
} = {}) {
  const canonicalRequestedDate = requireCanonicalDate(requestedDate, 'model date')
  const state = resolveModelManagement({
    hasModel,
    valueSource,
    workspaceEntitlement,
    now,
  })
  if (state !== MODEL_MANAGEMENT_STATES.PAUSED) return canonicalRequestedDate
  const cutoff = modelAutomationCutoffMillis(workspaceEntitlement)
  if (!cutoff) return canonicalRequestedDate
  const cutoffDate = dateInFinancialTimeZone(new Date(cutoff), timeZone)
  return cutoffDate < canonicalRequestedDate ? cutoffDate : canonicalRequestedDate
}
