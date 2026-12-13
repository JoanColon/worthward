import { ref } from 'vue'
import { useQuasar } from 'quasar'
import { simpleCategoryItem } from '../../functions/shared/core/breakdown.js'
import {
  cloneOwnershipAllocation,
  createEqualMemberOwnership,
  createSingleMemberOwnership,
} from '../../functions/shared/core/ownership.js'
import {
  buildSimplePositionItem,
  positionValueField,
} from '../../functions/shared/positions/simple-estimate.js'

/**
 * Simple estimate of an Assets or Liabilities category, shared by both overview pages. The
 * estimate is one `simple` item document, exactly like Income and Expenses: saving a value creates
 * or updates that document and the ownership edit is an update of the same document. The section
 * supplies how to read and write its items.
 */
export function usePositionEstimate({
  section,
  itemsForCategory,
  addItem,
  editItem,
  memberIds,
  selectedMemberId,
  readOnly,
  errorMessage,
}) {
  const $q = useQuasar()
  const valueField = positionValueField(section)
  const savingIds = ref(new Set())
  const ownershipCategoryId = ref(null)

  function simpleItem(categoryId) {
    return simpleCategoryItem(itemsForCategory(categoryId))
  }
  function isItemized(categoryId) {
    return itemsForCategory(categoryId).length > 0 && !simpleItem(categoryId)
  }
  function estimateValue(categoryId) {
    return Number(simpleItem(categoryId)?.[valueField] || 0)
  }
  // Only with every member in scope: a member view is a share of the estimate, not the estimate.
  function canEdit(categoryId) {
    const allMembers = selectedMemberId.value === 'all' || memberIds.value.length === 1
    return !readOnly.value && allMembers && !isItemized(categoryId)
  }
  function isSaving(categoryId) {
    return savingIds.value.has(categoryId)
  }

  async function write(categoryId, changes) {
    if (isSaving(categoryId)) return false
    savingIds.value = new Set(savingIds.value).add(categoryId)
    try {
      const existing = simpleItem(categoryId)
      if (existing) await editItem(existing.id, { ...existing, ...changes })
      else {
        const ownership =
          memberIds.value.length === 1
            ? createSingleMemberOwnership(memberIds.value[0])
            : createEqualMemberOwnership(memberIds.value)
        await addItem(
          buildSimplePositionItem(section, categoryId, {
            value: 0,
            ownership,
            ...changes,
          }),
        )
      }
      return true
    } catch {
      $q.notify({ type: 'negative', message: errorMessage(), position: 'top' })
      return false
    } finally {
      const next = new Set(savingIds.value)
      next.delete(categoryId)
      savingIds.value = next
    }
  }

  const saveValue = (categoryId, value) =>
    canEdit(categoryId) ? write(categoryId, { [valueField]: value }) : false

  /** Ownership of a category that has no estimate yet starts from the equal split. */
  function ownershipOf(categoryId) {
    const existing = simpleItem(categoryId)
    if (existing) return cloneOwnershipAllocation(existing.ownership)
    return createEqualMemberOwnership(memberIds.value)
  }
  function openOwnership(categoryId) {
    if (canEdit(categoryId)) ownershipCategoryId.value = categoryId
  }
  async function saveOwnership(ownership) {
    const categoryId = ownershipCategoryId.value
    if (!categoryId) return
    if (await write(categoryId, { ownership: cloneOwnershipAllocation(ownership) })) {
      ownershipCategoryId.value = null
    }
  }

  return {
    ownershipCategoryId,
    simpleItem,
    isItemized,
    estimateValue,
    canEdit,
    isSaving,
    saveValue,
    ownershipOf,
    openOwnership,
    saveOwnership,
  }
}
