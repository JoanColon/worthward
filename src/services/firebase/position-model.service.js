import { isValidOwnershipAllocation } from '../../../functions/shared/core/ownership.js'
import { canonicalCategories } from '@/domain/financial/model-categories'
import { saveFinancialModelCategories } from '@/services/firebase/financial-model-mutations.service'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

export async function savePositionCategories(workspaceId, section, categories) {
  assertMutableWorkspaceId(workspaceId)
  await saveFinancialModelCategories(workspaceId, section, canonicalCategories(categories))
}

export function assertPositionOwnership(ownership, memberIds) {
  if (!isValidOwnershipAllocation(ownership, memberIds)) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}
