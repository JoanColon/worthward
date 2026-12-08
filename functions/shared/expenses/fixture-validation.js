import { EXPENSE_ENTRY_MODES } from './calculations.js'
import { expenseCategoryIds } from './categories.js'
import { contractViolations } from './contract.js'
import { reconcileExpenseItems } from './reconciliation.js'
import { normalizeTrackingMonth } from './tracking.js'

// Pre-Unclassified identifiers are rejected, never translated: fixtures are regenerated.
const isLegacyUnclassifiedSubcategoryId = (id) =>
  expenseCategoryIds.some((categoryId) => categoryId !== 'other' && id === `${categoryId}_other`)

/** Validates canonical expense contracts before a demo fixture can be seeded. */
export function validateExpenseFixture(documents = {}) {
  const items = []
  for (const [path, value] of Object.entries(documents)) {
    if (/\/modelExpenses\/[^/]+$/.test(path)) {
      items.push({ id: path.split('/').pop(), data: value })
      if (!EXPENSE_ENTRY_MODES.includes(value.entryMode)) {
        throw new Error(`Non-canonical expense model: ${path}`)
      }
      if (['isRemainingEstimate', 'remainingEstimateLevel'].some((key) => Object.hasOwn(value, key)) ||
        isLegacyUnclassifiedSubcategoryId(value.subcategoryId)) {
        throw new Error(`Legacy remaining estimate in expense model: ${path}`)
      }
    }
    if (/\/expenseTracking\/[^/]+$/.test(path)) {
      const month = normalizeTrackingMonth(value)
      if (['year', 'month', 'categories', 'total'].some((key) => Object.hasOwn(value, key))) {
        throw new Error(`Derived tracking fields are not supported: ${path}`)
      }
      // A reconciliation stores only the selected source; review states are not part of v2.
      if (Object.values(value.reconciliation).some((state) => Object.keys(state).join() !== 'decision')) {
        throw new Error(`Non-canonical tracking reconciliation: ${path}`)
      }
      validateTrackingProjection(documents, path, month)
    }
    if (/\/modelConfig\/expenseTracking$/.test(path) && value.schemaVersion !== 2) {
      throw new Error(`Non-canonical tracking configuration: ${path}`)
    }
    if (/\/modelConfig\/expenseTracking$/.test(path) &&
      (value.enabledSubcategories || []).some(isLegacyUnclassifiedSubcategoryId)) {
      throw new Error(`Legacy tracking preference: ${path}`)
    }
    if (/\/financialYears\/[^/]+$/.test(path)) {
      if (value.schemaVersion !== 2) throw new Error(`Non-canonical financial year: ${path}`)
      for (const month of Object.values(value.months || {})) {
        for (const category of Object.values(month.expenses?.categories || {})) {
          for (const [subcategoryId, subcategory] of Object.entries(category.subcategories || {})) {
            if (isLegacyUnclassifiedSubcategoryId(subcategoryId)) {
              throw new Error(`Legacy remaining estimate in financial year: ${path}`)
            }
            if (Object.hasOwn(subcategory, 'source')) {
              throw new Error(`Subcategory source is not supported: ${path}`)
            }
          }
        }
      }
    }
  }
  const violations = contractViolations(items)
  if (violations.length) throw new Error(`Non-canonical expense contract: ${violations.join('; ')}`)
}

function validateTrackingProjection(documents, path, trackingMonth) {
  const [workspacePath, period] = path.split('/expenseTracking/')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    throw new Error(`Invalid expense tracking period: ${path}`)
  }
  const [year, monthKey] = period.split('-')
  const financialYearPath = `${workspacePath}/financialYears/${year}`
  const financialMonth = documents[financialYearPath]?.months?.[monthKey]
  if (!financialMonth?.expenses) {
    throw new Error(`Missing expense projection for tracking period ${period}: ${path}`)
  }
  const projectedItems = expenseProjectionItems(financialMonth.expenses)
  const trackedIds = new Set([
    ...trackingMonth.entries.map(({ itemId }) => itemId),
    ...Object.keys(trackingMonth.reconciliation),
  ])
  for (const itemId of trackedIds) {
    // References resolve against the month's snapshot, which may outlive the editable model item.
    const projected = projectedItems[itemId]
    if (!projected) throw new Error(`Orphan expense tracking item ${itemId}: ${path}`)
    const expected = reconcileExpenseItems({
      modelItems: [{ id: itemId, estimated: projected.estimated }],
      entries: trackingMonth.entries.filter((entry) => entry.itemId === itemId),
      reconciliation: Object.hasOwn(trackingMonth.reconciliation, itemId) ?
        { [itemId]: trackingMonth.reconciliation[itemId] } :
        {},
    }).items[itemId]
    if (['source', 'actual', 'effective'].some((field) => (projected[field] ?? null) !== expected[field])) {
      throw new Error(`Expense tracking source mismatch for ${itemId}: ${path}`)
    }
  }
}

function expenseProjectionItems(expenses) {
  const items = {}
  for (const category of Object.values(expenses.categories || {})) {
    for (const subcategory of Object.values(category.subcategories || {})) {
      Object.assign(items, subcategory.items || {})
    }
  }
  return items
}

/**
 * Validates that demo financial years follow the current contract: only months the backend would
 * have recorded (`closed` or the open `current`) and no legacy projection metadata.
 */
export function validateFinancialYearFixture(documents = {}) {
  for (const [path, value] of Object.entries(documents)) {
    if (!/\/financialYears\/[^/]+$/.test(path)) continue
    if (Object.hasOwn(value, 'projectionState')) {
      throw new Error(`Legacy projection state in financial year: ${path}`)
    }
    for (const [month, data] of Object.entries(value.months || {})) {
      if (!['closed', 'current'].includes(data?.positionStatus)) {
        throw new Error(`Financial year month ${month} must be closed or current: ${path}`)
      }
    }
  }
}
