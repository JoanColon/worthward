import { moneyForOwnershipScope } from '../../../functions/shared/core/ownership.js'
import {
  expenseTrackerSummary,
  isExpenseTrackingEligible,
} from '../../../functions/shared/expenses/tracker-ux.js'
import { expenseReviewItems } from '../../../functions/shared/expenses/review.js'
import { unclassifiedSubcategoryId } from '../../../functions/shared/expenses/categories.js'

/**
 * Presentation view of the Tracker's Record tab. Amounts come from the canonical
 * `expenseTrackerSummary` (monthly FinancialYears snapshot for planned, tracking entries for
 * recorded); this module only groups them per subcategory and derives progress.
 */

/** Entries with the amount that belongs to the member scope; entries without a share are dropped. */
export function scopeTrackingEntries(entries, memberId = 'all') {
  return (entries || [])
    .map((entry) => ({
      ...entry,
      scopedAmount: moneyForOwnershipScope(entry.amount, entry.ownership, memberId),
    }))
    .filter(({ scopedAmount }) => scopedAmount > 0)
}

/**
 * Progress of recorded against planned. Without a positive plan there is no percentage;
 * the bar fill is limited to 100% while `percent` keeps the real value.
 */
export function trackingProgress({ recorded = 0, planned = 0 } = {}) {
  if (!(planned > 0)) return { hasBudget: false, percent: null, fill: 0, over: false }
  const ratio = (recorded / planned) * 100
  return {
    hasBudget: true,
    percent: Math.round(ratio),
    fill: Math.min(100, Math.max(0, ratio)),
    over: recorded > planned,
  }
}

/**
 * One summary per subcategory with the same universe rules as the month totals. `entries` need a
 * `subcategoryId`; `enabledSubcategories` marks which subcategories still accept new records.
 */
export function trackingCardSummaries({
  subcategoryIds,
  enabledSubcategories,
  financialMonth,
  modelItems,
  config,
  entries,
  memberId = 'all',
}) {
  const enabled = new Set(enabledSubcategories)
  return Object.fromEntries(
    subcategoryIds.map((id) => {
      const own = entries.filter(({ subcategoryId }) => subcategoryId === id)
      const summary = expenseTrackerSummary({
        financialMonth,
        modelItems,
        config,
        enabledSubcategories: enabled.has(id) ? [id] : [],
        entries: own,
        memberId,
      })
      return [
        id,
        {
          ...summary,
          planned: summary.estimated,
          count: scopeTrackingEntries(own, memberId).length,
          progress: trackingProgress({ recorded: summary.recorded, planned: summary.estimated }),
        },
      ]
    }),
  )
}

/**
 * Presentation name of a tracked subcategory. A simple total is Unclassified internally but shows
 * its category name; every other subcategory, Unclassified included, keeps its own name.
 */
export function trackingSubcategoryLabel(subcategory, items = []) {
  const simple = items.some(
    (item) =>
      item.subcategoryId === subcategory.id &&
      item.entryMode === 'simple' &&
      item.archived !== true,
  )
  return simple
    ? { nameKey: subcategory.categoryNameKey, captionKey: null }
    : { nameKey: subcategory.nameKey, captionKey: subcategory.categoryNameKey }
}

/**
 * Record cards grouped by category for presentation. Categories keep the order in which they first
 * appear; inside a broken-out category Unclassified goes last. A simple total has no children: its
 * single card is the whole group.
 */
export function groupTrackingCards(cards = []) {
  const groups = new Map()
  for (const card of cards) {
    const { categoryId, categoryNameKey } = card.subcategory
    if (!groups.has(categoryId)) groups.set(categoryId, { categoryId, categoryNameKey, cards: [] })
    groups.get(categoryId).cards.push(card)
  }
  return [...groups.values()].map((group) => ({
    ...group,
    simple: group.cards.length === 1 && group.cards[0].subcategory.simpleTotal === true,
    cards: [...group.cards].sort(
      (a, b) =>
        Number(a.subcategory.id === unclassifiedSubcategoryId(group.categoryId)) -
        Number(b.subcategory.id === unclassifiedSubcategoryId(group.categoryId)),
    ),
  }))
}

/**
 * Subcategories that accept records in a month: activated by the user, backed by an eligible model
 * item and present in that month's FinancialYears snapshot. Single definition shared by the Tracker
 * page and Home.
 */
export function enabledTrackingSubcategoryIds({
  enabledSubcategories = [],
  modelItems = [],
  config,
  financialMonth,
}) {
  const snapshotIds = new Set(expenseReviewItems(financialMonth).map(({ id }) => id))
  const available = new Set(
    modelItems
      .filter((item) => isExpenseTrackingEligible(item, config) && snapshotIds.has(item.id))
      .map(({ subcategoryId }) => subcategoryId),
  )
  return enabledSubcategories.filter((id) => available.has(id))
}

/**
 * Compact Home view of the Tracker month: recorded versus planned for the subcategories with active
 * tracking only. `state` separates "nothing configured" and "nothing recorded yet" from a real zero:
 * without records the recorded amount is unknown to the user, not a confirmed zero.
 */
export function trackerMonthOverview({
  enabledSubcategories,
  financialMonth,
  modelItems,
  config,
  entries = [],
  memberId = 'all',
}) {
  const enabledIds = enabledTrackingSubcategoryIds({
    enabledSubcategories,
    modelItems,
    config,
    financialMonth,
  })
  if (!enabledIds.length) {
    return {
      state: 'unconfigured',
      enabledIds,
      recorded: 0,
      planned: 0,
      count: 0,
      progress: trackingProgress(),
    }
  }
  const enabled = new Set(enabledIds)
  const snapshotItems = expenseReviewItems(financialMonth)
  const subcategoryOf = (itemId) =>
    (snapshotItems.find(({ id }) => id === itemId) || modelItems.find(({ id }) => id === itemId))
      ?.subcategoryId
  const scoped = scopeTrackingEntries(entries, memberId).filter(({ itemId }) =>
    enabled.has(subcategoryOf(itemId)),
  )
  const summary = expenseTrackerSummary({
    financialMonth,
    modelItems,
    config,
    enabledSubcategories: enabledIds,
    entries: scoped,
    memberId,
  })
  return {
    state: scoped.length ? 'active' : 'empty',
    enabledIds,
    recorded: summary.recorded,
    planned: summary.estimated,
    count: scoped.length,
    progress: trackingProgress({ recorded: summary.recorded, planned: summary.estimated }),
  }
}
