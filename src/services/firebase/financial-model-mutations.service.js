import { ref } from 'vue'
import { httpsCallable } from 'firebase/functions'
import { functions } from '@/firebase/firebase'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

const mutateFinancialModel = httpsCallable(functions, 'mutateFinancialModel')

export async function createFinancialModelItem(workspaceId, section, item, relations) {
  const payload = { workspaceId, section, operation: 'create', item }
  if (relations !== undefined) payload.relations = relations
  return call(payload)
}

export async function updateFinancialModelItem(workspaceId, section, itemId, item, relations) {
  const payload = { workspaceId, section, operation: 'update', itemId, item }
  if (relations !== undefined) payload.relations = relations
  return call(payload)
}

export async function breakdownFinancialModelItem(workspaceId, section, itemId, breakdown) {
  return call({ workspaceId, section, operation: 'breakdownItem', itemId, breakdown })
}

export async function deleteFinancialModelItem(workspaceId, section, itemId) {
  return call({ workspaceId, section, operation: 'delete', itemId })
}

export async function deleteFinancialModelCategory(workspaceId, section, categoryId) {
  return call({ workspaceId, section, operation: 'deleteCategory', categoryId })
}

export async function deleteFinancialModelSubcategory(
  workspaceId,
  section,
  categoryId,
  subcategoryId,
) {
  return call({ workspaceId, section, operation: 'deleteSubcategory', categoryId, subcategoryId })
}

export async function setFinancialModelValueSource(
  workspaceId,
  section,
  itemId,
  valueSource,
  resumeMode,
) {
  const payload = { workspaceId, section, operation: 'setValueSource', itemId, valueSource }
  if (resumeMode !== undefined) payload.resumeMode = resumeMode
  return call(payload)
}

export async function saveFinancialModelCategories(workspaceId, section, categories) {
  return call({ workspaceId, section, operation: 'setPositionCategories', categories })
}

/** Set when the backend rejects an addition because the Free plan is full; the layout shows it. */
export const modelItemLimitReached = ref(false)

async function call(payload) {
  assertMutableWorkspaceId(payload.workspaceId)
  try {
    const result = await mutateFinancialModel(payload)
    return result.data
  } catch (error) {
    if (error?.details?.reason === 'model-item-limit') modelItemLimitReached.value = true
    throw error
  }
}

export function mutateExpensePlanning(workspaceId, operation, planning, itemId) {
  return call({
    workspaceId,
    section: 'expenses',
    operation,
    ...(planning ? { planning } : {}),
    ...(itemId ? { itemId } : {}),
  })
}
