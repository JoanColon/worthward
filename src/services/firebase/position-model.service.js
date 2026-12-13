import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import {
  cloneOwnershipAllocation,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { canonicalCategories } from '@/domain/financial/model-categories'
import {
  saveFinancialModelCategories,
  setFinancialModelSimpleOwnership,
  setFinancialModelSimpleValue,
} from '@/services/firebase/financial-model-mutations.service'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

const definitions = {
  assets: { collection: 'modelAssets', singular: 'asset' },
  liabilities: { collection: 'modelLiabilities', singular: 'liability' },
}

export async function savePositionSetup(workspaceId, section, categories) {
  assertMutableWorkspaceId(workspaceId)
  await saveFinancialModelCategories(workspaceId, section, canonicalCategories(categories))
}

export async function updatePositionCategories(workspaceId, section, categories) {
  assertMutableWorkspaceId(workspaceId)
  await saveFinancialModelCategories(workspaceId, section, canonicalCategories(categories))
}

export async function updateSimplePositionValue(workspaceId, section, categoryId, value) {
  assertMutableWorkspaceId(workspaceId)
  definitionFor(section)
  const manualValue = normalizeNonNegativeMoneyOrNull(value)
  if (manualValue === null) throw new Error('A non-negative numeric value is required')
  const result = await setFinancialModelSimpleValue(workspaceId, section, categoryId, manualValue)
  return result.categories[categoryId]
}

export async function updateSimplePositionOwnership(
  workspaceId,
  section,
  categoryId,
  ownership,
  memberIds,
) {
  assertMutableWorkspaceId(workspaceId)
  definitionFor(section)
  assertPositionOwnership(ownership, memberIds)
  const result = await setFinancialModelSimpleOwnership(
    workspaceId,
    section,
    categoryId,
    cloneOwnershipAllocation(ownership),
  )
  return result.categories[categoryId]
}

export function assertPositionOwnership(ownership, memberIds) {
  if (!isValidOwnershipAllocation(ownership, memberIds)) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}

function definitionFor(section) {
  const definition = definitions[section]
  if (!definition) throw new Error('A valid position section is required')
  return definition
}
