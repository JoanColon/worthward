import { collection, getDocs, query, where } from 'firebase/firestore'
import { db } from '@/firebase/firebase'
import { getExpenseCategory, getExpenseSubcategory } from '@/config/expense-categories'
import {
  buildMonthlyExpenseSchedule,
  normalizeExpenseClassification,
  normalizeExpenseEstimateModel,
  normalizeMonthlyExpenseSchedule,
} from '../../../functions/shared/expenses/calculations.js'
import {
  cloneOwnershipAllocation,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import {
  createFinancialModelItem,
  deleteFinancialModelCategory,
  deleteFinancialModelItem,
  updateFinancialModelItem,
} from '@/services/firebase/financial-model-mutations.service'
import { getModelConfig } from '@/services/firebase/model-config.service'

function modelExpensesRef(workspaceId) {
  return collection(db, 'workspaces', workspaceId, 'modelExpenses')
}

export async function getExpensesConfig(workspaceId) {
  return getModelConfig(workspaceId, 'expenses')
}

export async function getCategoryExpenses(workspaceId, categoryId) {
  const snapshot = await getDocs(
    query(modelExpensesRef(workspaceId), where('categoryId', '==', categoryId)),
  )
  return snapshot.docs.map((expenseDocument) => ({
    id: expenseDocument.id,
    ...expenseDocument.data(),
  }))
}

export async function createExpense(workspaceId, expense, memberIds) {
  assertValidOwnership(expense.ownership, memberIds)
  return createFinancialModelItem(workspaceId, 'expenses', normalizeExpenseItem(expense))
}

export async function updateExpense(workspaceId, expenseId, changes, memberIds) {
  assertValidOwnership(changes.ownership, memberIds)
  return updateFinancialModelItem(workspaceId, 'expenses', expenseId, normalizeExpenseItem(changes))
}

export async function deleteExpense(workspaceId, expenseId) {
  return deleteFinancialModelItem(workspaceId, 'expenses', expenseId)
}

export async function deleteExpenseCategory(workspaceId, categoryId) {
  await deleteFinancialModelCategory(workspaceId, 'expenses', categoryId)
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
    liabilityId:
      subcategoryId === 'mortgage_rent' ? normalizeOptionalId(expense.liabilityId) : null,
  }

  if (!['simple', 'detailed'].includes(expense.entryMode)) {
    throw new Error('A valid expense entry mode is required')
  }
  if (!['known', 'unknown'].includes(expense.estimateStatus)) {
    throw new Error('A valid expense estimate status is required')
  }
  normalized.entryMode = expense.entryMode
  normalized.estimateStatus = expense.estimateStatus
  if (expense.archived === true) normalized.archived = true
  if (expense.isRemainingEstimate === true) normalized.isRemainingEstimate = true

  return normalized
}

function normalizeOptionalId(value) {
  const id = String(value || '').trim()
  return id || null
}

function assertValidOwnership(ownership, memberIds) {
  if (!isValidOwnershipAllocation(ownership, memberIds)) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}
