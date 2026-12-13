/**
 * LEGACY, only for installed Android builds that still call `setSimplePositionValue` and
 * `setSimplePositionOwnership` or send `manualValue`/`ownership` in a category. The callable
 * translates both operations into the item operations of the current model. Remove it once no
 * `legacy-position-operation` log appears and those builds are retired.
 */
import { createEqualMemberOwnership } from '../../shared/core/ownership.js'
import { roundMoneyOrZero } from '../../shared/core/money.js'
import {
  buildSimplePositionItem,
  positionCategoryIds,
  positionValueField,
} from '../../shared/positions/simple-estimate.js'

const LEGACY_POSITION_OPERATIONS = Object.freeze([
  'setSimplePositionValue',
  'setSimplePositionOwnership',
])
export const LEGACY_CATEGORY_KEYS = Object.freeze(['manualValue', 'ownership'])

const COLLECTIONS = { assets: 'modelAssets', liabilities: 'modelLiabilities' }

/**
 * Translates a legacy position operation into a `create` or `update` of the category's simple item.
 * Returns `null` for any other operation. `legacy` carries what the old client expects back.
 */
export async function translateLegacyPositionInput(firestore, input) {
  if (!LEGACY_POSITION_OPERATIONS.includes(input.operation)) return null
  const { workspaceId, section, categoryId } = input
  if (!COLLECTIONS[section]) throw new Error('A valid financial section is required')
  if (!positionCategoryIds(section).includes(categoryId)) {
    throw new Error('Only simple categories that are enabled can be edited directly')
  }
  const valueField = positionValueField(section)
  const workspace = firestore.collection('workspaces').doc(workspaceId)
  const [workspaceSnapshot, configSnapshot, itemsSnapshot] = await Promise.all([
    workspace.get(),
    workspace.collection('modelConfig').doc(section).get(),
    workspace.collection(COLLECTIONS[section]).where('categoryId', '==', categoryId).get(),
  ])
  const category = configSnapshot.data()?.categories?.[categoryId]
  if (!category?.enabled) {
    throw new Error('Only simple categories that are enabled can be edited directly')
  }
  const items = itemsSnapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
  const simple = items.length === 1 && items[0].entryMode === 'simple' ? items[0] : null
  if (items.length && !simple) throw new Error('Edit the items of this category directly')

  const requestedValue = input.operation === 'setSimplePositionValue' ? input.value : undefined
  if (
    requestedValue !== undefined &&
    (typeof requestedValue !== 'number' ||
      !Number.isFinite(requestedValue) ||
      requestedValue < 0 ||
      roundMoneyOrZero(requestedValue) !== requestedValue)
  ) {
    throw new Error('A non-negative amount with at most two decimals is required')
  }
  const requestedOwnership =
    input.operation === 'setSimplePositionOwnership' ? input.ownership : undefined

  const changes = {}
  if (requestedValue !== undefined) changes[valueField] = requestedValue
  if (requestedOwnership !== undefined) changes.ownership = requestedOwnership
  const result = simple ?
    { operation: 'update', itemId: simple.id, item: changes } :
    {
      operation: 'create',
      item: buildSimplePositionItem(section, categoryId, {
        value: requestedValue ?? 0,
        ownership:
          requestedOwnership ??
          createEqualMemberOwnership(workspaceSnapshot.data()?.memberIds || []),
      }),
    }
  return { ...input, ...result, categoryId: null, value: undefined, ownership: undefined }
}

/** The response an old client reads after a legacy operation: the category as it used to be. */
export function legacyPositionResponse(input, result) {
  const section = input.section
  const item = result[section === 'assets' ? 'asset' : 'liability']
  return {
    ...result,
    categories: {
      [input.categoryId]: {
        enabled: true,
        manualValue: item?.[positionValueField(section)] ?? 0,
        ownership: item?.ownership,
      },
    },
  }
}
