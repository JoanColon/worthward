import { supportsLoanModel } from '../../../functions/shared/liabilities/categories.js'
import { getLiabilityCategory } from '@/config/liability-categories'
import {
  breakdownFinancialModelItem,
  createFinancialModelItem,
  deleteFinancialModelCategory,
  deleteFinancialModelItem,
  updateFinancialModelItem,
} from '@/services/firebase/financial-model-mutations.service'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import { isCanonicalDate } from '../../../functions/shared/core/dates.js'
import { cloneOwnershipAllocation } from '../../../functions/shared/core/ownership.js'
import {
  financialItemHasControllingModel,
  canonicalModelValueSource,
} from '../../../functions/shared/billing/model-management.js'
import {
  assertPositionOwnership,
  savePositionCategories,
} from '@/services/firebase/position-model.service'
import { normalizeOptionalId } from '@/utils/normalize'

export async function saveLiabilitiesCategories(workspaceId, categories) {
  return savePositionCategories(workspaceId, 'liabilities', categories)
}

export async function createLiability(workspaceId, liability, memberIds) {
  assertPositionOwnership(liability.ownership, memberIds)
  return createFinancialModelItem(
    workspaceId,
    'liabilities',
    canonicalLiability(liability),
    liabilityRelations(liability.relations),
  )
}

export async function updateLiability(workspaceId, liabilityId, changes, memberIds, options = {}) {
  assertPositionOwnership(changes.ownership, memberIds)
  const relations = liabilityRelations({ ...changes.relations, ...options })
  const canonical = canonicalLiability(changes)
  return relations
    ? updateFinancialModelItem(workspaceId, 'liabilities', liabilityId, canonical, relations)
    : updateFinancialModelItem(workspaceId, 'liabilities', liabilityId, canonical)
}

/** Changes to the links stored on other documents; absent when the draft did not change them. */
function liabilityRelations(source) {
  if (!source) return undefined
  const relations = {}
  if (Object.hasOwn(source, 'mortgageAssetId')) {
    relations.mortgageAssetId = normalizeOptionalId(source.mortgageAssetId)
  }
  if (Object.hasOwn(source, 'mortgageExpenseId')) {
    relations.mortgageExpenseId = normalizeOptionalId(source.mortgageExpenseId)
  }
  return Object.keys(relations).length ? relations : undefined
}

/**
 * Explicit breakdown of one liability. `expected` is the category state the user reviewed: the
 * server rejects the request when it changed. New items take the source ownership server-side.
 */
export async function breakdownLiability(workspaceId, sourceId, items, expected) {
  return breakdownFinancialModelItem(workspaceId, 'liabilities', sourceId, {
    expected,
    items: items.map((item) => canonicalLiability({ ...item, entryMode: 'detailed' })),
  })
}

export async function deleteLiability(workspaceId, liabilityId) {
  return deleteFinancialModelItem(workspaceId, 'liabilities', liabilityId)
}

export async function deleteLiabilityCategory(workspaceId, categoryId) {
  await deleteFinancialModelCategory(workspaceId, 'liabilities', categoryId)
}

function canonicalLiability(liability) {
  const category = getLiabilityCategory(liability.categoryId)
  if (!category) throw new Error('A valid liability category is required')
  if (!category.subcategories.includes(liability.subcategoryId)) {
    throw new Error('A valid liability subcategory is required')
  }
  const balance = normalizeNonNegativeMoneyOrNull(liability.balance)
  if (balance === null) throw new Error('A non-negative balance is required')
  const itemName = String(liability.itemName || '').trim()
  if (!itemName) throw new Error('A liability name is required')
  const canonical = {
    categoryId: category.id,
    subcategoryId: liability.subcategoryId,
    itemName,
    notes: String(liability.notes || '').trim(),
    balance,
    ownership: cloneOwnershipAllocation(liability.ownership),
    ...(liability.entryMode ? { entryMode: liability.entryMode } : {}),
  }
  if (supportsLoanModel(category.id) && liability.detail?.mortgage) {
    canonical.detail = { mortgage: canonicalMortgageDetail(liability.detail.mortgage) }
  }
  canonical.valueSource = canonicalModelValueSource({
    hasModel: financialItemHasControllingModel('liabilities', canonical),
    valueSource: liability.valueSource,
  })
  return canonical
}

function canonicalMortgageDetail(mortgage) {
  if (mortgage.schemaVersion !== 2) {
    throw new Error('Only mortgage model version 2 is supported')
  }
  const originalPrincipal = normalizeNonNegativeMoneyOrNull(mortgage.originalPrincipal)
  const monthlyPayment = normalizeNonNegativeMoneyOrNull(mortgage.monthlyPayment)
  const annualInterestRate = Number(mortgage.annualInterestRate)
  const termMonths = Number(mortgage.termMonths)
  const startDate = String(mortgage.startDate || '').trim()
  if (originalPrincipal === null) throw new Error('A valid original principal is required')
  if (monthlyPayment === null || monthlyPayment <= 0) {
    throw new Error('A valid monthly payment is required')
  }
  if (!Number.isFinite(annualInterestRate) || annualInterestRate < 0 || annualInterestRate > 100) {
    throw new Error('A valid annual interest rate is required')
  }
  if (!Number.isInteger(termMonths) || termMonths <= 0 || termMonths > 1_200) {
    throw new Error('A valid mortgage term is required')
  }
  if (!isCanonicalDate(startDate)) throw new Error('A valid mortgage start date is required')

  const amount = normalizeNonNegativeMoneyOrNull(mortgage.balanceAnchor?.amount)
  const date = String(mortgage.balanceAnchor?.date || '').trim()
  if (amount === null || !isCanonicalDate(date)) {
    throw new Error('A valid mortgage balance anchor is required')
  }

  return {
    schemaVersion: 2,
    originalPrincipal,
    annualInterestRate,
    monthlyPayment,
    startDate,
    termMonths,
    amortizationType: 'french',
    fixedRate: true,
    balanceAnchor: { amount, date },
  }
}
