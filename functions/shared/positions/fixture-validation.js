import {
  breakdownBlockReason,
  categoryStructureViolations,
  itemStructureViolation,
} from '../core/breakdown.js'

const SECTIONS = { modelAssets: 'assets', modelLiabilities: 'liabilities', modelIncome: 'income' }

/**
 * Validates that the Assets, Liabilities and Income documents of a demo fixture follow the current
 * contract: category configuration holds only `enabled`, every item states its entry mode with a
 * canonical residual, and a category respects the common structural rules. The Expenses contract is
 * validated next to it by `validateExpenseFixture`.
 */
export function validateModelFixture(documents = {}) {
  const items = {}
  for (const [path, value] of Object.entries(documents)) {
    const config = path.match(/\/modelConfig\/(assets|liabilities|income)$/)
    if (config) {
      for (const [categoryId, category] of Object.entries(value.categories || {})) {
        const keys = Object.keys(category || {})
        if (keys.length !== 1 || keys[0] !== 'enabled' || typeof category.enabled !== 'boolean') {
          throw new Error(`Non-canonical category configuration: ${path} (${categoryId})`)
        }
      }
    }
    const collection = path.match(/\/(modelAssets|modelLiabilities|modelIncome)\/[^/]+$/)
    if (!collection) continue
    const section = SECTIONS[collection[1]]
    const violation = itemStructureViolation(value, { requireEntryMode: true })
    if (violation) throw new Error(`Non-canonical ${section} item: ${path} (${violation})`)
    if (value.entryMode === 'simple' && breakdownBlockReason(value)) {
      throw new Error(`A simple estimate cannot be linked or modeled: ${path}`)
    }
    const key = `${section}/${value.categoryId}`
    items[key] = [...(items[key] || []), value]
  }
  for (const [key, category] of Object.entries(items)) {
    const violations = categoryStructureViolations(category)
    if (violations.length) throw new Error(`Non-canonical ${key}: ${violations.join('; ')}`)
  }
}
