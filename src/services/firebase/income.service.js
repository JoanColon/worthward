import { serverTimestamp, writeBatch } from 'firebase/firestore'
import { db } from '@/firebase/firebase'
import { getIncomeCategory, getIncomeSubcategory } from '@/config/income-categories'
import {
  normalizeDisposableIncomePercent,
  normalizeIncomeCalculationModel,
  summarizeIncomeAllocation,
} from '../../../functions/shared/income/calculations.js'
import {
  cloneOwnershipAllocation,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { canonicalCategories } from '@/domain/financial/model-categories'
import { currentUserId } from '@/services/firebase/current-user'
import {
  createFinancialModelItem,
  deleteFinancialModelCategory,
  deleteFinancialModelItem,
  updateFinancialModelItem,
} from '@/services/firebase/financial-model-mutations.service'
import { modelConfigRef } from '@/services/firebase/model-config.service'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

function configRef(workspaceId) {
  return modelConfigRef(workspaceId, 'income')
}

export async function saveIncomeSetup(workspaceId, categories) {
  assertMutableWorkspaceId(workspaceId)
  const userId = currentUserId()
  const batch = writeBatch(db)
  batch.set(
    configRef(workspaceId),
    {
      schemaVersion: 1,
      setupCompleted: true,
      categories: canonicalCategories(categories),
      createdAt: serverTimestamp(),
      createdBy: userId,
      updatedAt: serverTimestamp(),
      updatedBy: userId,
    },
    { merge: true },
  )
  await batch.commit()
}

export async function updateIncomeCategories(workspaceId, categories) {
  assertMutableWorkspaceId(workspaceId)
  const userId = currentUserId()
  const batch = writeBatch(db)
  batch.set(
    configRef(workspaceId),
    {
      schemaVersion: 1,
      setupCompleted: true,
      categories: canonicalCategories(categories),
      updatedAt: serverTimestamp(),
      updatedBy: userId,
    },
    { merge: true },
  )
  await batch.commit()
}

export async function createIncome(workspaceId, income, memberIds) {
  assertValidOwnership(income.ownership, memberIds)
  const normalized = normalizeIncomeItem(income)
  return createFinancialModelItem(workspaceId, 'income', {
    ...normalized,
    ownership: cloneOwnershipAllocation(income.ownership),
  })
}

export async function updateIncome(workspaceId, incomeId, changes, memberIds) {
  assertValidOwnership(changes.ownership, memberIds)
  return updateFinancialModelItem(workspaceId, 'income', incomeId, {
    ...normalizeIncomeItem(changes),
    ownership: cloneOwnershipAllocation(changes.ownership),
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
  const isDividendIncome = category.id === 'investments' && subcategory.id === 'dividends'
  // A manual irregular income must allocate its whole annual amount; a linked dividend keeps its
  // monthly pattern across portfolio updates, so it is rescaled instead of validated here.
  const allocation = summarizeIncomeAllocation(calculation)
  if (
    allocation &&
    allocation.status !== 'complete' &&
    !(normalizeOptionalId(income.portfolioAssetId) && income.portfolioIncomeSync !== false)
  ) {
    throw new Error('The monthly allocation must add up to the annual income')
  }
  const disposablePercentage = isDividendIncome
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
    portfolioAssetId: isDividendIncome ? normalizeOptionalId(income.portfolioAssetId) : null,
    propertyAssetId: category.id === 'rental' ? normalizeOptionalId(income.propertyAssetId) : null,
  }
  // Absent keeps the persisted choice; the server stores `false` for every new link.
  if (isDividendIncome && typeof income.portfolioIncomeSync === 'boolean') {
    normalized.portfolioIncomeSync = income.portfolioIncomeSync
  }
  if (income.entryMode === 'simple' || income.entryMode === 'detailed') {
    normalized.entryMode = income.entryMode
  }
  return normalized
}

function normalizeOptionalId(value) {
  const normalized = String(value || '').trim()
  return normalized || null
}

function assertValidOwnership(ownership, memberIds) {
  if (!isValidOwnershipAllocation(ownership, memberIds)) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}
