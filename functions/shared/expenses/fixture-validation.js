import { normalizeTrackingMonth } from './tracking.js'

/** Validates canonical expense contracts before a demo fixture can be seeded. */
export function validateExpenseFixture(documents = {}) {
  const modelItems = new Set(
    Object.keys(documents).filter((path) => /\/modelExpenses\/[^/]+$/.test(path)),
  )
  for (const [path, value] of Object.entries(documents)) {
    if (/\/modelExpenses\/[^/]+$/.test(path)) {
      if (!['simple', 'detailed'].includes(value.entryMode) || !['known', 'unknown'].includes(value.estimateStatus)) {
        throw new Error(`Non-canonical expense model: ${path}`)
      }
    }
    if (/\/expenseTracking\/[^/]+$/.test(path)) {
      const month = normalizeTrackingMonth(value)
      if (['year', 'month', 'categories', 'total'].some((key) => Object.hasOwn(value, key))) {
        throw new Error(`Derived tracking fields are not supported: ${path}`)
      }
      const workspacePath = path.split('/expenseTracking/')[0]
      for (const itemId of [...month.entries.map((entry) => entry.itemId), ...Object.keys(month.reconciliation)]) {
        if (!modelItems.has(`${workspacePath}/modelExpenses/${itemId}`)) {
          throw new Error(`Orphan expense tracking item ${itemId}: ${path}`)
        }
      }
    }
    if (/\/modelConfig\/expenseTracking$/.test(path) && value.schemaVersion !== 2) {
      throw new Error(`Non-canonical tracking configuration: ${path}`)
    }
    if (/\/financialYears\/[^/]+$/.test(path)) {
      if (value.schemaVersion !== 2) throw new Error(`Non-canonical financial year: ${path}`)
      for (const month of Object.values(value.months || {})) {
        for (const category of Object.values(month.expenses?.categories || {})) {
          for (const subcategory of Object.values(category.subcategories || {})) {
            if (Object.hasOwn(subcategory, 'source')) {
              throw new Error(`Subcategory source is not supported: ${path}`)
            }
          }
        }
      }
    }
  }
}
