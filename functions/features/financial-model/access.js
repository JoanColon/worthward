/** Workspace membership, entitlement and category-enabled checks of the model mutations. */
import {
  FREE_MODEL_ITEM_LIMIT,
  workspaceEntitlementIsPro,
} from '../../shared/billing/entitlements.js'
import { domainError } from '../callable-errors.js'
import { supportsLoanModel } from '../../shared/liabilities/categories.js'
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
  const previousSection = supportsLoanModel(previous?.categoryId) ? 'liabilities' : 'assets'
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

const MODEL_COLLECTIONS = ['modelAssets', 'modelLiabilities', 'modelIncome', 'modelExpenses']

/**
 * Reads how many model items a Free workspace holds outside `ownCollection`, which the caller
 * already reads whole. Null for Pro, which has no limit. Must run before the transaction writes.
 */
async function countOtherModelItems(transaction, workspaceReference, workspace, ownCollection) {
  if (workspaceEntitlementIsPro(workspace.entitlement)) return null
  const counts = await Promise.all(
    MODEL_COLLECTIONS.filter((name) => name !== ownCollection).map((name) =>
      transaction.get(workspaceReference.collection(name).count()),
    ),
  )
  return counts.reduce((total, snapshot) => total + snapshot.data().count, 0)
}

/** Only adding is limited: a workspace above the limit keeps editing and deleting what it has. */
function assertModelItemLimit(otherItems, before, after) {
  if (otherItems === null || after <= before || otherItems + after <= FREE_MODEL_ITEM_LIMIT) return
  const error = domainError(
    'resource-exhausted',
    `The Free plan allows up to ${FREE_MODEL_ITEM_LIMIT} items in the financial model`,
  )
  error.details = { reason: 'model-item-limit' }
  throw error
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

export {
  assertAdvancedModelAccess,
  assertAdvancedModelDeletionAccess,
  assertCategoryEnabled,
  assertModelItemLimit,
  assertWorkspaceAccess,
  capitalize,
  countOtherModelItems,
}
