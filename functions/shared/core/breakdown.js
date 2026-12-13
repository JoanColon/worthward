import { FINANCIAL_LINKS, hasFinancialLinks } from '../financial-links/index.js'
import { CALENDAR_MONTH_IDS } from './calendar-months.js'
import { roundMoneyOrZero } from './money.js'

const sum = (values) => roundMoneyOrZero(values.reduce((total, value) => total + value, 0))

/**
 * Canonical breakdown rule for every financial section. Amounts are vectors with one entry per
 * period: twelve months for flows, one value for a position. For each period the residual is
 * `max(0, original - allocated)`: assigning less keeps the difference, assigning the same leaves
 * none, and assigning more raises the total. Each section adapts its own documents to vectors; the
 * rule itself is never repeated.
 */
export function calculateBreakdownVectors(original, allocatedVectors) {
  const allocated = original.map((_, index) =>
    sum(allocatedVectors.map((vector) => vector[index])),
  )
  const remaining = original.map((amount, index) =>
    roundMoneyOrZero(Math.max(0, amount - allocated[index])),
  )
  const total = original.map((_, index) => roundMoneyOrZero(allocated[index] + remaining[index]))
  const delta = original.map((amount, index) => roundMoneyOrZero(total[index] - amount))
  return {
    allocated,
    remaining,
    total,
    delta,
    annual: {
      original: sum(original),
      allocated: sum(allocated),
      remaining: sum(remaining),
      total: sum(total),
      delta: sum(delta),
    },
  }
}

/** A monthly schedule (`{ january: …, december: … }`) as a twelve-entry vector, and back. */
export const monthlyVector = (schedule) => CALENDAR_MONTH_IDS.map((month) => schedule[month])
export const monthlySchedule = (vector) =>
  Object.fromEntries(CALENDAR_MONTH_IDS.map((month, index) => [month, vector[index]]))

const RESIDUAL_LEVELS = ['category', 'subcategory']
const ENTRY_MODES = ['simple', 'detailed']

/**
 * Entry mode of an item. An absent mode means `detailed`: documents written before the structure
 * was explicit. This is the only place that tolerance lives; it disappears once the position model
 * migration has normalized every document.
 */
export const itemEntryMode = (item) => item?.entryMode ?? 'detailed'

/**
 * The common structural contract of one item, for every section: a valid entry mode and a canonical
 * residual. `requireEntryMode` rejects an absent mode (Expenses always stored it). Returns a
 * violation message, or null when the item is canonical.
 */
export function itemStructureViolation(
  item,
  { requireEntryMode = false, categoryResidualSubcategoryId = null } = {},
) {
  if (requireEntryMode && item.entryMode == null) return 'missing entryMode'
  const entryMode = itemEntryMode(item)
  if (!ENTRY_MODES.includes(entryMode)) return `unsupported entryMode ${JSON.stringify(item.entryMode)}`
  return residualStructureViolation({ ...item, entryMode }, { categoryResidualSubcategoryId })
}

/** The simple estimate that stands for a whole category, or null when it has none. */
export function simpleCategoryItem(items) {
  return items.length === 1 && items[0].entryMode === 'simple' ? items[0] : null
}

/** A residual with nothing left stays stored, ready to be reused, but is not listed. */
export const isEmptyResidual = (item, amount) => item.isUnclassified === true && amount === 0

/**
 * Structural rule of one residual, shared by every section. A residual is a detailed item flagged
 * `isUnclassified` that carries its level: `category` (Unclassified, what remains of the category
 * estimate) or `subcategory` (Remaining estimate, what remains of one item). An ordinary item never
 * carries a level. A section whose category residual lives in a dedicated subcategory (Expenses)
 * passes it as `categoryResidualSubcategoryId`; sections with a flat second level pass none.
 * Returns a violation message, or null when the item is canonical.
 */
export function residualStructureViolation(data, { categoryResidualSubcategoryId = null } = {}) {
  if (data.isUnclassified !== true) {
    return data.unclassifiedLevel != null ? 'unclassifiedLevel without isUnclassified' : null
  }
  if (data.entryMode !== 'detailed') return 'Unclassified must be detailed'
  if (!RESIDUAL_LEVELS.includes(data.unclassifiedLevel)) return 'Unclassified without level'
  if (!categoryResidualSubcategoryId) return null
  if (data.unclassifiedLevel === 'category' && data.subcategoryId !== categoryResidualSubcategoryId) {
    return `category Unclassified outside ${categoryResidualSubcategoryId}`
  }
  if (data.unclassifiedLevel === 'subcategory' && data.subcategoryId === categoryResidualSubcategoryId) {
    return `subcategory Unclassified inside ${categoryResidualSubcategoryId}`
  }
  return null
}

/**
 * Structural rules of the active items of one category: a simple estimate stands for the whole
 * category, so it is the only active item, and a category has at most one Unclassified.
 * Returns the violation messages (empty when canonical).
 */
export function categoryStructureViolations(activeItems) {
  const violations = []
  const simple = activeItems.filter((item) => itemEntryMode(item) === 'simple')
  if (simple.length > 1 || (simple.length && activeItems.length > 1)) {
    violations.push('a simple total must be the only active item')
  }
  const unclassified = activeItems.filter(
    ({ isUnclassified, unclassifiedLevel }) => isUnclassified === true && unclassifiedLevel === 'category',
  )
  if (unclassified.length > 1) violations.push('more than one category Unclassified')
  return violations
}

/**
 * Why an item cannot be broken down into several items, or null when it can. `linked` items hold a
 * relation the user can remove explicitly, whichever document stores it; `specialized` items are
 * defined by their own model. `model` (`{ assets, liabilities, income, expenses }`) lets the check
 * see references stored by other sections; without it only the item's own references count.
 */
export function breakdownBlockReason(item, { section = null, model = {} } = {}) {
  if (hasFinancialLinks(section, item, model) || hasOwnReference(item)) return 'linked'
  const detail = item?.detail
  if (detail && typeof detail === 'object' && Object.values(detail).some((value) => value != null)) {
    return 'specialized'
  }
  return null
}

const hasOwnReference = (item) =>
  Object.values(FINANCIAL_LINKS).some(({ owner }) => Boolean(item?.[owner.field]))

/** Values the user reviewed in one category, without SDK timestamps or audit metadata. */
export function categoryPreviewState(items, config) {
  return {
    categories: config?.categories || {},
    items: items
      .map((item) =>
        Object.fromEntries(
          Object.entries(item).filter(
            ([key]) => !['createdAt', 'createdBy', 'updatedAt', 'updatedBy'].includes(key),
          ),
        ),
      )
      .sort((a, b) => a.id.localeCompare(b.id)),
  }
}

/** Independent of Firestore map key order. */
export function samePreviewState(left, right) {
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    )
  }
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))
}
