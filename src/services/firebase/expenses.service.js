import { isLoanPaymentExpense } from '../../../functions/shared/liabilities/categories.js'
import { getExpenseCategory, getExpenseSubcategory } from '@/config/expense-categories'
import {
  EXPENSE_ENTRY_MODES,
  buildMonthlyExpenseSchedule,
  normalizeExpenseClassification,
  normalizeExpenseEstimateModel,
  normalizeMonthlyExpenseSchedule,
} from '../../../functions/shared/expenses/calculations.js'
import { cloneOwnershipAllocation } from '../../../functions/shared/core/ownership.js'
import { assertPositionOwnership } from '@/services/firebase/position-model.service'
import {
  createFinancialModelItem,
  deleteFinancialModelCategory,
  deleteFinancialModelItem,
  deleteFinancialModelSubcategory,
  updateFinancialModelItem,
} from '@/services/firebase/financial-model-mutations.service'
import { normalizeOptionalId } from '@/utils/normalize'

export async function createExpense(workspaceId, expense, memberIds) {
  assertPositionOwnership(expense.ownership, memberIds)
  return createFinancialModelItem(workspaceId, 'expenses', normalizeExpenseItem(expense))
}

export async function updateExpense(workspaceId, expenseId, changes, memberIds) {
  assertPositionOwnership(changes.ownership, memberIds)
  return updateFinancialModelItem(workspaceId, 'expenses', expenseId, normalizeExpenseItem(changes))
}

export async function deleteExpense(workspaceId, expenseId) {
  return deleteFinancialModelItem(workspaceId, 'expenses', expenseId)
}

export async function deleteExpenseCategory(workspaceId, categoryId) {
  await deleteFinancialModelCategory(workspaceId, 'expenses', categoryId)
}

export async function deleteExpenseSubcategory(workspaceId, categoryId, subcategoryId) {
  await deleteFinancialModelSubcategory(workspaceId, 'expenses', categoryId, subcategoryId)
}

function normalizeExpenseItem(expense) {
  const category = getExpenseCategory(expense.categoryId)
  if (!category) throw new Error('A valid expense category is required')
  const subcategoryId = String(expense.subcategoryId || '').trim()
  const subcategory = getExpenseSubcategory(subcategoryId)
  if (!subcategory || subcategory.categoryId !== category.id) {
    throw new Error('A valid expense subcategory is required')
  }
  const itemName = String(expense.itemName || '').trim()
  if (!itemName) throw new Error('An item name is required')

  const estimate = normalizeExpenseEstimateModel(expense.estimate)
  if (!estimate) throw new Error('A valid expense estimate is required')
  const monthlyAmounts =
    normalizeMonthlyExpenseSchedule(expense.monthlyAmounts) || buildMonthlyExpenseSchedule(estimate)
  const attributes = normalizeExpenseClassification(expense)
  if (!attributes) throw new Error('Valid expense behavior is required')

  const normalized = {
    categoryId: category.id,
    subcategoryId,
    itemName,
    notes: String(expense.notes || '').trim(),
    estimate,
    monthlyAmounts,
    ...attributes,
    ownership: cloneOwnershipAllocation(expense.ownership),
    liabilityId: isLoanPaymentExpense({ categoryId: category.id, subcategoryId })
      ? normalizeOptionalId(expense.liabilityId)
      : null,
  }

  // The flag travels with a link, or as an explicit `false` that switches a former link off.
  if (
    typeof expense.mortgagePaymentSync === 'boolean' &&
    (normalized.liabilityId || expense.mortgagePaymentSync === false)
  ) {
    normalized.mortgagePaymentSync = expense.mortgagePaymentSync
  }

  if (!EXPENSE_ENTRY_MODES.includes(expense.entryMode)) {
    throw new Error('A valid expense entry mode is required')
  }
  normalized.entryMode = expense.entryMode
  if (expense.archived === true) normalized.archived = true
  if (expense.isUnclassified === true) {
    normalized.isUnclassified = true
    normalized.unclassifiedLevel = expense.unclassifiedLevel
  }

  return normalized
}
