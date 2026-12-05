import { reconcileExpenseItems } from './reconciliation.js'
import { isExpenseTrackingEligible } from './tracker-ux.js'
import { roundMoneyOrZero } from '../core/money.js'

/** Review reads the selected month's snapshots, never a later estimate from the editable model. */
export function expenseReviewItems(financialMonth) {
  return Object.entries(financialMonth?.expenses?.categories || {}).flatMap(([categoryId, category]) =>
    Object.entries(category.subcategories || {}).flatMap(([subcategoryId, subcategory]) =>
      Object.entries(subcategory.items || {}).map(([id, snapshot]) => ({ id, categoryId, subcategoryId, ...snapshot })),
    ),
  )
}

/** Transport-safe, deterministic optimistic precondition; nothing here is persisted. */
export function expenseReviewState({ financialMonth, trackingMonth, modelItems = [], config, enabledSubcategories = [] }) {
  const date = (value) => value?.toDate ? value.toDate().toISOString() : value instanceof Date ? value.toISOString() : value ?? null
  return {
    items: expenseReviewItems(financialMonth).map(({ id, categoryId, subcategoryId, itemName, estimated, estimatedMemberValues, necessity }) => ({ id, categoryId, subcategoryId, itemName, estimated, estimatedMemberValues, necessity: necessity ?? null })).sort((a, b) => a.id.localeCompare(b.id)),
    entries: (trackingMonth?.entries || []).map((entry) => ({ ...entry, date: date(entry.date) })).sort((a, b) => a.id.localeCompare(b.id)),
    reconciliation: Object.fromEntries(Object.entries(trackingMonth?.reconciliation || {}).map(([id, state]) => [id, { ...state, reviewedAt: date(state.reviewedAt) }])),
    eligibility: modelItems.map((item) => ({ id: item.id, categoryId: item.categoryId, subcategoryId: item.subcategoryId, eligible: isExpenseTrackingEligible(item, config) })).sort((a, b) => a.id.localeCompare(b.id)),
    enabledSubcategories: [...enabledSubcategories].sort(),
  }
}

/** Select individual relevant items, not every item in a subcategory with a single observation. */
export function expenseReviewRelevantItems(state) {
  const observed = new Set(state.entries.map(({ itemId }) => itemId))
  const eligible = new Set(state.eligibility.filter((item) => item.eligible && state.enabledSubcategories.includes(item.subcategoryId)).map(({ id }) => id))
  return state.items.filter(({ id }) => eligible.has(id) || observed.has(id) || Object.hasOwn(state.reconciliation, id))
}

export function expenseReviewPreview(state, decisions = {}, memberId = 'all') {
  const modelItems = expenseReviewRelevantItems(state)
  const ids = new Set(modelItems.map(({ id }) => id))
  const entries = state.entries.filter(({ itemId }) => ids.has(itemId))
  const previous = Object.fromEntries(Object.entries(state.reconciliation).filter(([id]) => ids.has(id)))
  const reconciliation = { ...previous, ...Object.fromEntries(Object.entries(decisions).map(([id, decision]) => [id, { decision }])) }
  const before = reconcileExpenseItems({ modelItems, entries, reconciliation: previous })
  const after = reconcileExpenseItems({ modelItems, entries, reconciliation })
  const scoped = (result, key, map) => memberId === 'all' ? result[key] : result[map]?.[memberId] || 0
  const items = modelItems.map((model) => {
    const records = entries.filter(({ itemId }) => itemId === model.id)
    const current = before.items[model.id]
    const preview = after.items[model.id]
    const decision = reconciliation[model.id]?.decision || 'model'
    return { ...model, entryCount: records.length, decision, savedDecision: previous[model.id]?.decision || null,
      status: previous[model.id]?.status || 'unreviewed', drafted: Object.hasOwn(decisions, model.id),
      estimated: scoped(current, 'estimated', 'estimatedMemberValues'),
      recorded: records.length || decision === 'tracked' ? scoped(preview, 'actual', 'actualMemberValues') : null,
      applied: scoped(current, 'effective', 'memberValues'), preview: scoped(preview, 'effective', 'memberValues'),
    }
  })
  const estimated = scoped(before, 'estimated', 'estimatedMemberValues')
  const applied = scoped(before, 'effective', 'memberValues')
  const preview = scoped(after, 'effective', 'memberValues')
  const full = reconcileExpenseItems({ modelItems: state.items, entries: state.entries, reconciliation: { ...state.reconciliation, ...Object.fromEntries(Object.entries(decisions).map(([id, decision]) => [id, { decision }])) } })
  return { items, estimated, recorded: before.actual === null ? null : scoped(before, 'actual', 'actualMemberValues'), applied, preview,
    monthlyPreview: scoped(full, 'effective', 'memberValues'),
    deltaApplied: roundMoneyOrZero(preview - applied),
    deltaEstimate: roundMoneyOrZero(preview - estimated),
    pendingCount: items.filter((item) => item.status !== 'reviewed').length,
    reviewedCount: items.filter((item) => item.status === 'reviewed').length,
  }
}

/** Batch tracked applies only to actual observations; absence is never silently confirmed as zero. */
export function expenseReviewBatch(items, decision, drafts = {}) {
  const affected = decision === 'tracked' ? items.filter((item) => item.entryCount > 0) : items
  const decisions = Object.fromEntries(affected.map(({ id }) => [id, decision]))
  return { decisions, skipped: items.length - affected.length,
    replaced: affected.filter((item) => (drafts[item.id] || item.savedDecision) && (drafts[item.id] || item.savedDecision) !== decision).length,
  }
}

export function expenseReviewOption(state, itemId, decision, memberId = 'all') {
  return expenseReviewPreview(state, { [itemId]: decision }, memberId).items.find(({ id }) => id === itemId)?.preview ?? 0
}
