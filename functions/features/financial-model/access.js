/** Workspace membership, entitlement and category-enabled checks of the model mutations. */
import { workspaceEntitlementIsPro } from '../../shared/billing/entitlements.js'
import {
  financialItemHasAdvancedDetail,
  financialItemHasControllingModel,
  resolveModelValueSource,
} from '../../shared/billing/model-management.js'

/**
 * Validates workspace access and throws a descriptive error when its contract is not satisfied.
 */
function assertWorkspaceAccess(snapshot, userId) {
  const workspace = snapshot.data()
  if (!snapshot.exists || workspace?.deletionPendingAt || !workspace?.memberIds?.includes(userId)) {
    throw new Error('Workspace membership is required')
  }
  return workspace
}

/** Keeps premium model authorization inside the transaction that applies the mutation. */
function assertAdvancedModelAccess(workspace, { previous = null, item }) {
  if (workspaceEntitlementIsPro(workspace.entitlement)) return
  const hasAdvancedDetail = financialItemHasAdvancedDetail(item)
  if (!previous) {
    if (!hasAdvancedDetail) return
    throw new Error('Your plan does not allow this workspace operation')
  }
  const previousHasAdvancedDetail = financialItemHasAdvancedDetail(previous)
  if (!previousHasAdvancedDetail) {
    if (!hasAdvancedDetail) return
    throw new Error('Your plan does not allow this workspace operation')
  }
  const previousSection = previous?.categoryId === 'mortgage' ? 'liabilities' : 'assets'
  const previousHasModel = financialItemHasControllingModel(previousSection, previous)
  const preservesAdvancedDetail = previous && sameJson(previous.detail, item?.detail)
  const previousSource = resolveModelValueSource({
    hasModel: previousHasModel,
    valueSource: previous?.valueSource,
  })
  const sourceUnchanged = item?.valueSource === previousSource
  let controlledValueUnchanged
  if (previousSection === 'liabilities') {
    controlledValueUnchanged = Number(item?.balance) === Number(previous?.balance)
  } else {
    controlledValueUnchanged = Number(item?.currentValue) === Number(previous?.currentValue)
  }
  const permittedBasicEdit =
    !previousHasModel ||
    (previousSource === 'manual' && item?.valueSource === 'manual') ||
    (sourceUnchanged && controlledValueUnchanged)
  if (preservesAdvancedDetail && permittedBasicEdit) return
  throw new Error('Your plan does not allow this workspace operation')
}

function assertAdvancedModelDeletionAccess(workspace, items) {
  if (workspaceEntitlementIsPro(workspace.entitlement)) return
  if (items.some(financialItemHasAdvancedDetail)) {
    throw new Error('Your plan does not allow deleting preserved Pro model data')
  }
}

function sameJson(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

/**
 * Validates category enabled and throws a descriptive error when its contract is not satisfied.
 */
function assertCategoryEnabled(config, categoryId, section) {
  if (!config.categories?.[categoryId]?.enabled) {
    throw new Error(`${capitalize(section.slice(0, -1))} category is not enabled`)
  }
}

/**
 * Returns text with its first character capitalized for human-readable validation messages.
 */
function capitalize(value) {
  return `${value[0]?.toUpperCase() || ''}${value.slice(1)}`
}

export { assertAdvancedModelAccess, assertAdvancedModelDeletionAccess, assertCategoryEnabled, assertWorkspaceAccess, capitalize }
