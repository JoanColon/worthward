import { getIncomeCategory, getIncomeSubcategory } from '@/config/income-categories'
import {
  normalizeDisposableIncomePercent,
  normalizeIncomeCalculationModel,
  summarizeIncomeAllocation,
} from '../../../functions/shared/income/calculations.js'
import { cloneOwnershipAllocation } from '../../../functions/shared/core/ownership.js'
import {
  isDividendIncome,
  isInvestmentIncome,
} from '../../../functions/shared/financial-links/index.js'
import {
  assertPositionOwnership,
  savePositionCategories,
} from '@/services/firebase/position-model.service'
import {
  breakdownFinancialModelItem,
  createFinancialModelItem,
  deleteFinancialModelCategory,
  deleteFinancialModelItem,
  updateFinancialModelItem,
} from '@/services/firebase/financial-model-mutations.service'
import { normalizeOptionalId } from '@/utils/normalize'

export async function saveIncomeCategories(workspaceId, categories) {
  return savePositionCategories(workspaceId, 'income', categories)
}

export async function createIncome(workspaceId, income, memberIds) {
  assertPositionOwnership(income.ownership, memberIds)
  const normalized = normalizeIncomeItem(income)
  return createFinancialModelItem(workspaceId, 'income', {
    ...normalized,
    ownership: cloneOwnershipAllocation(income.ownership),
  })
}

export async function updateIncome(workspaceId, incomeId, changes, memberIds) {
  assertPositionOwnership(changes.ownership, memberIds)
  return updateFinancialModelItem(workspaceId, 'income', incomeId, {
    ...normalizeIncomeItem(changes),
    ownership: cloneOwnershipAllocation(changes.ownership),
  })
}

/**
 * Breaks a source down into known items. `expected` is the category state the user reviewed; the
 * server rejects the request when it changed. New items take the source ownership server-side.
 */
export async function breakdownIncome(workspaceId, sourceId, items, expected) {
  return breakdownFinancialModelItem(workspaceId, 'income', sourceId, {
    expected,
    items: items.map((item) => ({ ...normalizeIncomeItem(item), entryMode: 'detailed' })),
  })
}

export async function deleteIncome(workspaceId, incomeId) {
  return deleteFinancialModelItem(workspaceId, 'income', incomeId)
}

export async function deleteIncomeCategory(workspaceId, categoryId) {
  await deleteFinancialModelCategory(workspaceId, 'income', categoryId)
}

function normalizeIncomeItem(income) {
  const category = getIncomeCategory(income.categoryId)
  if (!category) throw new Error('A valid income category is required')
  const subcategory = getIncomeSubcategory(income.subcategoryId)
  if (!subcategory || subcategory.categoryId !== category.id) {
    throw new Error('A valid income subcategory is required')
  }
  const itemName = String(income.itemName || '').trim()
  if (!itemName) throw new Error('An income item name is required')
  const calculation = normalizeIncomeCalculationModel(income.calculation)
  if (!calculation || !category.calculationModes.includes(calculation.mode)) {
    throw new Error('A valid income calculation is required')
  }
  const isDividend = isDividendIncome({ categoryId: category.id, subcategoryId: subcategory.id })
  // A manual irregular income must allocate its whole annual amount; a linked dividend keeps its
  // monthly pattern across portfolio updates, so it is rescaled instead of validated here.
  const allocation = summarizeIncomeAllocation(calculation)
  if (
    allocation &&
    allocation.status !== 'complete' &&
    !(normalizeOptionalId(income.portfolioAssetId) && income.portfolioIncomeSync === true)
  ) {
    throw new Error('The monthly allocation must add up to the annual income')
  }
  const isInvestment = isInvestmentIncome({ categoryId: category.id })
  const disposablePercentage = isInvestment
    ? normalizeDisposableIncomePercent(income.disposablePercentage, 100)
    : 100
  if (disposablePercentage === null) {
    throw new Error('A valid available-income percentage is required')
  }
  const normalized = {
    categoryId: category.id,
    subcategoryId: subcategory.id,
    itemName,
    notes: String(income.notes || '').trim(),
    calculation,
    disposablePercentage,
    portfolioAssetId: isInvestment ? normalizeOptionalId(income.portfolioAssetId) : null,
    propertyAssetId: category.id === 'rental' ? normalizeOptionalId(income.propertyAssetId) : null,
  }
  // Omitted keeps the persisted choice; the server stores `false` for every new link.
  if (isDividend && typeof income.portfolioIncomeSync === 'boolean') {
    normalized.portfolioIncomeSync = income.portfolioIncomeSync
  }
  if (income.entryMode === 'simple' || income.entryMode === 'detailed') {
    normalized.entryMode = income.entryMode
  }
  return normalized
}
