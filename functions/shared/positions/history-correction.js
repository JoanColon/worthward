/**
 * Pure explicit correction of one economic value of a closed historical month. It depends only on
 * the month snapshot and the value entered by the user: the split uses the ownership the item
 * recorded, or the proportion of its `memberValues` when that ownership is unknown (`null`), and
 * never the current model. Identity, names, categories and every
 * other item are preserved; only the item and its subcategory aggregates are recalculated.
 */
import { allocateMoneyByOwnership } from '../core/ownership.js'
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from '../core/money.js'
import { addMaps } from './month-builders.js'

const HISTORY_CORRECTION_SECTIONS = ['assets', 'liabilities', 'income', 'expenses']

export class HistoryCorrectionError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** Returns the month with `itemId` of `section` set to `value`. The input is not mutated. */
export function correctHistoricalItem(month, { section, itemId, value }) {
  if (!HISTORY_CORRECTION_SECTIONS.includes(section)) {
    throw new HistoryCorrectionError('invalid-section', 'A valid financial section is required')
  }
  if (typeof value !== 'number') {
    throw new HistoryCorrectionError('invalid-value', 'A valid non-negative amount is required')
  }
  const amount = normalizeNonNegativeMoneyOrNull(value)
  if (amount === null) {
    throw new HistoryCorrectionError('invalid-value', 'A valid non-negative amount is required')
  }
  const location = findItem(month?.[section], itemId)
  const { categoryId, subcategoryId, subcategory, item } = location
  const next = section === 'expenses' ? correctedExpense(item, amount) : correctedValue(item, amount)
  const items = { ...subcategory.items, [itemId]: next }
  const values = Object.values(items)
  const aggregate =
    section === 'expenses' ?
      expenseAggregate(values) :
      {
        total: sum(values, 'total'),
        memberValues: values.reduce((acc, entry) => addMaps(acc, entry.memberValues), {}),
      }
  const category = month[section].categories[categoryId]
  return {
    ...month,
    [section]: {
      ...month[section],
      categories: {
        ...month[section].categories,
        [categoryId]: {
          ...category,
          subcategories: {
            ...category.subcategories,
            [subcategoryId]: { ...subcategory, ...aggregate, items },
          },
        },
      },
    },
  }
}

/** Returns the single snapshot item with this ID in a section, or null when absent or ambiguous. */
export function historicalItemOf(section, itemId) {
  try {
    return findItem(section, itemId).item
  } catch {
    return null
  }
}

/** Reports whether a snapshot expense is reconciled with the Tracker (not editable here). */
export function isReconciledExpense(item) {
  return item?.source !== 'model' || item?.actual != null
}

function findItem(section, itemId) {
  const matches = []
  for (const [categoryId, category] of Object.entries(section?.categories || {})) {
    for (const [subcategoryId, subcategory] of Object.entries(category?.subcategories || {})) {
      const item = subcategory?.items?.[itemId]
      if (item) matches.push({ categoryId, subcategoryId, subcategory, item })
    }
  }
  if (!matches.length) {
    throw new HistoryCorrectionError('item-not-found', 'The item does not exist in this month')
  }
  if (matches.length > 1) {
    throw new HistoryCorrectionError('ambiguous-item', 'The item is not unique in this month')
  }
  return matches[0]
}

function correctedValue(item, amount) {
  // A manual correction is no longer the external observation the valuation describes.
  const rest = { ...item }
  delete rest.valuation
  return { ...rest, total: amount, memberValues: reallocate(amount, item.memberValues, item.ownership) }
}

function correctedExpense(item, amount) {
  if (isReconciledExpense(item)) {
    throw new HistoryCorrectionError(
      'reconciled-expense',
      'Reconciled expenses are corrected through the Tracker',
    )
  }
  const basis = item.estimatedMemberValues || item.memberValues
  const memberValues = reallocate(amount, basis, item.ownership)
  return {
    ...item,
    estimated: amount,
    effective: amount,
    memberValues,
    estimatedMemberValues: memberValues,
  }
}

function expenseAggregate(items) {
  const hasActual = items.some(({ actual }) => actual != null)
  return {
    estimated: sum(items, 'estimated'),
    actual: hasActual ? sum(items, 'actual') : null,
    effective: sum(items, 'effective'),
    memberValues: items.reduce((acc, entry) => addMaps(acc, entry.memberValues), {}),
    estimatedMemberValues: items.reduce((acc, entry) => addMaps(acc, entry.estimatedMemberValues), {}),
    actualMemberValues: hasActual ?
      items.reduce((acc, entry) => addMaps(acc, entry.actualMemberValues), {}) :
      {},
  }
}

function reallocate(amount, memberValues = {}, ownership = null) {
  if (ownership) return allocateMoneyByOwnership(amount, ownership)
  const members = Object.keys(memberValues || {})
  const total = roundMoneyOrZero(members.reduce((acc, id) => acc + (Number(memberValues[id]) || 0), 0))
  let shares
  if (total > 0) {
    shares = members.map((memberId) => ({
      memberId,
      percentage: ((Number(memberValues[memberId]) || 0) / total) * 100,
    }))
  } else if (members.length === 1) {
    shares = [{ memberId: members[0], percentage: 100 }]
  } else {
    throw new HistoryCorrectionError(
      'ownership-unknown',
      'The historical ownership of this item cannot be determined',
    )
  }
  return allocateMoneyByOwnership(amount, { shares }, members)
}

function sum(items, field) {
  return roundMoneyOrZero(items.reduce((acc, entry) => acc + (Number(entry[field]) || 0), 0))
}
