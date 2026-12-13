import { ref } from 'vue'
import { useQuasar } from 'quasar'
import { simpleCategoryItem } from '../../functions/shared/core/breakdown.js'
import { positionValueField } from '../../functions/shared/positions/simple-estimate.js'

/**
 * Simple estimate of an Assets or Liabilities category, shared by both overview pages. Enabling a
 * category creates its `simple` item (exactly like Expenses), so saving a value is
 * always an update of that document. The section supplies how to read and write its items.
 */
export function usePositionEstimate({
  section,
  itemsForCategory,
  editItem,
  memberIds,
  selectedMemberId,
  readOnly,
  errorMessage,
}) {
  const $q = useQuasar()
  const valueField = positionValueField(section)
  const savingIds = ref(new Set())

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
    return !readOnly.value && allMembers && Boolean(simpleItem(categoryId))
  }
  function isSaving(categoryId) {
    return savingIds.value.has(categoryId)
  }

  async function write(categoryId, changes) {
    if (isSaving(categoryId)) return false
    savingIds.value = new Set(savingIds.value).add(categoryId)
    try {
      const existing = simpleItem(categoryId)
      await editItem(existing.id, { ...existing, ...changes })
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

  return {
    simpleItem,
    isItemized,
    estimateValue,
    canEdit,
    isSaving,
    saveValue,
  }
}
