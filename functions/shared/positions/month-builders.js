/**
 * Pure month builders shared by every consumer of the financial engine. They turn model documents into one month of positions or flows by category, subcategory, item, and ownership; they know nothing about persistence, closed months, or document merging.
 */
import { allocateMoneyByOwnership } from '../core/ownership.js'
import { roundMoneyOrZero as moneyOrZero } from '../core/money.js'
import { calculateExpenseAmountForMonth } from '../expenses/calculations.js'
import { reconcileExpenseItems } from '../expenses/reconciliation.js'
import { calculateIncomeAmountForMonth } from '../income/calculations.js'
import { mortgageControlsExpense, snapshotLinkFields } from '../financial-links/index.js'
import { supportsLoanModel } from '../liabilities/categories.js'
import { cloneOwnershipAllocation } from '../core/ownership.js'
import { isLiabilityPaymentDueInMonth } from './position-calculations.js'

/**
 * Builds one position month grouped by category, subcategory, item, and ownership.
 */
function buildPositionMonth(categoryConfig, items, valueField, { asOfDate = null } = {}) {
  const section = valueField === 'balance' ? 'liabilities' : 'assets'
  const grouped = groupBy(items, 'categoryId')
  const categories = {}
  for (const [categoryId, category] of Object.entries(categoryConfig)) {
    if (!category?.enabled) continue
    const categoryItems = grouped[categoryId] || []
    const subcategories = {}
    if (categoryItems.length) {
      const subcategoryIds = [...new Set(categoryItems.map((item) => item.subcategoryId))]
      for (const subcategoryId of subcategoryIds) {
        const subcategoryItems = categoryItems.filter(
          (item) => item.subcategoryId === subcategoryId,
        )
        const projectedItems = Object.fromEntries(
          subcategoryItems.map((item) => {
            const total = moneyOrZero(item[valueField])
            const valuation = portfolioValuationMetadata(item, asOfDate)
            return [
              item.id,
              {
                itemName: item.itemName,
                notes: item.notes || '',
                total,
                memberValues: allocate(total, item.ownership),
                ownership: snapshotOwnership(item.ownership),
                ...snapshotLinkFields(section, item),
                // A mortgage always records its principal; other loans, once they have a model.
                ...(categoryId === 'mortgage' || item.detail?.mortgage ?
                  { originalPrincipal: item.detail?.mortgage?.originalPrincipal ?? null } :
                  {}),
                ...(valuation ? { valuation } : {}),
              },
            ]
          }),
        )
        subcategories[subcategoryId] = {
          items: projectedItems,
          total: moneyOrZero(
            Object.values(projectedItems).reduce((sum, item) => sum + item.total, 0),
          ),
          memberValues: Object.values(projectedItems).reduce(
            (sum, item) => addMaps(sum, item.memberValues),
            {},
          ),
        }
      }
    }
    categories[categoryId] = { subcategories }
  }
  return { categories }
}

function portfolioValuationMetadata(item, asOfDate) {
  const portfolio = item?.detail?.portfolio
  if (!portfolio?.spreadsheetId) return null
  const observedAt = Number(
    portfolio.cache?.valuationObservedAt ?? portfolio.cache?.lastCheckedAt,
  )
  const observedDate = Number.isFinite(observedAt) ? madridDate(observedAt) : null
  return {
    source: portfolio.source || 'google_sheets',
    observedAt: Number.isFinite(observedAt) ? observedAt : null,
    status: !observedDate || !asOfDate ? 'unknown' : observedDate >= asOfDate ? 'current' : 'stale',
  }
}

function madridDate(milliseconds) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Europe/Madrid',
    })
      .formatToParts(new Date(milliseconds))
      .map(({ type, value }) => [type, value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/**
 * Builds one expense month and reconciles modeled values with tracked values.
 */
function buildExpenseMonth(
  categoryConfig,
  expenses,
  trackingMonth,
  monthName,
  liabilities = [],
  year = null,
  monthIndex = 0,
  workspaceEntitlement,
) {
  const trackingEntries = Array.isArray(trackingMonth?.entries) ? trackingMonth.entries : []
  const reconciliation = trackingMonth?.reconciliation || {}
  const expenseIds = new Set(expenses.map(({ id }) => id))
  assertTrackingReferences(trackingEntries, reconciliation, expenseIds)
  const grouped = groupBy(expenses, 'categoryId')
  const categories = {}
  for (const [categoryId, category] of Object.entries(categoryConfig)) {
    if (!category?.enabled) continue
    const categoryItems = grouped[categoryId] || []
    const subcategories = {}
    const subcategoryIds = [...new Set(categoryItems.map((item) => item.subcategoryId))]
    for (const subcategoryId of subcategoryIds) {
      const sourceItems = categoryItems.filter((item) => item.subcategoryId === subcategoryId)
      const itemIds = new Set(sourceItems.map(({ id }) => id))
      const result = reconcileExpenseItems({
        modelItems: sourceItems.map((expense) => {
          const estimated = effectiveExpenseMonth(
            expense,
            monthName,
            liabilities,
            year,
            monthIndex,
            workspaceEntitlement,
          )
          return {
            id: expense.id,
            itemName: expense.itemName,
            notes: expense.notes || '',
            estimated,
            necessity: expense.necessity ?? null,
            estimatedMemberValues: allocate(estimated, expense.ownership),
            // Ownership of the budgeted item; each Tracker record keeps its own.
            ownership: snapshotOwnership(expense.ownership),
            ...snapshotLinkFields('expenses', expense),
          }
        }),
        entries: trackingEntries.filter(({ itemId }) => itemIds.has(itemId)),
        reconciliation: Object.fromEntries(
          Object.entries(reconciliation).filter(([itemId]) => itemIds.has(itemId)),
        ),
      })
      subcategories[subcategoryId] = {
        estimated: result.estimated,
        actual: result.actual,
        effective: result.effective,
        necessity: null,
        memberValues: result.memberValues,
        estimatedMemberValues: result.estimatedMemberValues,
        actualMemberValues: result.actualMemberValues,
        items: result.items,
      }
    }
    categories[categoryId] = { subcategories }
  }
  return { categories }
}

/**
 * Returns effective expense month after model and fallback rules.
 */
function effectiveExpenseMonth(
  expense,
  monthName,
  liabilities,
  year,
  monthIndex,
  workspaceEntitlement,
) {
  const estimated = expenseMonth(expense, monthName)
  if (!expense.liabilityId || !year) return estimated

  const liability = liabilities.find(({ id }) => id === expense.liabilityId)
  // A link alone changes nothing: only an expense whose sync is configured and whose mortgage
  // model is active follows the mortgage calendar. Entitlement is checked by the due-date rule.
  if (!supportsLoanModel(liability?.categoryId) || !mortgageControlsExpense(expense, liability)) {
    return estimated
  }

  try {
    const paymentDue = isLiabilityPaymentDueInMonth(
      liability,
      year,
      monthIndex,
      workspaceEntitlement,
    )
    return paymentDue == null || paymentDue ? estimated : 0
  } catch {
    return estimated
  }
}

/**
 * Builds one income month with disposable percentages and ownership allocations.
 */
function buildIncomeMonth(categoryConfig, income, monthIndex) {
  const grouped = groupBy(income, 'categoryId')
  const categories = {}
  for (const [categoryId, category] of Object.entries(categoryConfig)) {
    if (!category?.enabled) continue
    const categoryItems = grouped[categoryId] || []
    const subcategories = {}
    const subcategoryIds = [...new Set(categoryItems.map((item) => item.subcategoryId))]
    for (const subcategoryId of subcategoryIds) {
      const items = Object.fromEntries(
        categoryItems
          .filter((item) => item.subcategoryId === subcategoryId)
          .map((item) => {
            const total = incomeMonth(item.calculation, monthIndex)
            return [
              item.id,
              {
                itemName: item.itemName,
                notes: item.notes || '',
                total,
                disposablePercentage: disposablePercentage(item.disposablePercentage),
                memberValues: allocate(total, item.ownership),
                ownership: snapshotOwnership(item.ownership),
                ...snapshotLinkFields('income', item),
              },
            ]
          }),
      )
      subcategories[subcategoryId] = {
        items,
        total: moneyOrZero(Object.values(items).reduce((sum, item) => sum + item.total, 0)),
        memberValues: Object.values(items).reduce(
          (sum, item) => addMaps(sum, item.memberValues),
          {},
        ),
      }
    }
    categories[categoryId] = { subcategories }
  }
  return { categories }
}

/**
 * Returns a valid disposable-income percentage with the projection fallback.
 */
function disposablePercentage(value) {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : 100
}

/**
 * Returns one expense model’s value for a named month.
 */
function expenseMonth(expense, monthName) {
  return calculateExpenseAmountForMonth(expense, monthName)
}

/**
 * Returns one income model’s value for a month index.
 */
function incomeMonth(calculation, monthIndex) {
  return calculateIncomeAmountForMonth(calculation, monthIndex)
}


function assertTrackingReferences(entries, reconciliation, itemIds) {
  if (entries.some((entry) => !itemIds.has(entry.itemId))) {
    throw new Error('Tracked expense references an unknown item')
  }
  if (Object.keys(reconciliation).some((itemId) => !itemIds.has(itemId))) {
    throw new Error('Expense reconciliation references an unknown item')
  }
}

/**
 * Allocates a value with canonical ownership rules, or returns an empty map for invalid ownership.
 */
function allocate(value, ownership) {
  if (!Array.isArray(ownership?.shares)) return {}
  return allocateMoneyByOwnership(value, ownership)
}

/**
 * The ownership a snapshot records next to the member amounts it produced. `null` means unknown.
 */
function snapshotOwnership(ownership) {
  return ownership?.shares?.length ? cloneOwnershipAllocation(ownership) : null
}

/**
 * Groups source items by the requested field.
 */
function groupBy(items, field) {
  return items.reduce((groups, item) => {
    groups[item[field]] = [...(groups[item[field]] || []), item]
    return groups
  }, {})
}

/**
 * Adds two member-value maps key by key at money precision.
 */
function addMaps(first = {}, second = {}) {
  const keys = new Set([...Object.keys(first), ...Object.keys(second)])
  return Object.fromEntries(
    [...keys].map((key) => [
      key,
      moneyOrZero((Number(first[key]) || 0) + (Number(second[key]) || 0)),
    ]),
  )
}

export {
  addMaps,
  allocate,
  assertTrackingReferences,
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
}
