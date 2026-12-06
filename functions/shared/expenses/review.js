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

/**
 * Transport-safe, deterministic optimistic precondition; nothing here is persisted.
 * It holds the persisted month and only the derived set of items that take part in the summary, so
 * client and backend agree even when they load the model or tracking preferences differently
 * (unknown or duplicated enabled subcategories, items outside the month snapshot).
 */
export function expenseReviewState({ financialMonth, trackingMonth, modelItems = [], config, enabledSubcategories = [] }) {
  const date = (value) => value?.toDate ? value.toDate().toISOString() : value instanceof Date ? value.toISOString() : value ?? null
  const items = expenseReviewItems(financialMonth).map(({ id, categoryId, subcategoryId, itemName, estimated, estimatedMemberValues, necessity }) => ({ id, categoryId, subcategoryId, itemName, estimated, estimatedMemberValues, necessity: necessity ?? null })).sort((a, b) => a.id.localeCompare(b.id))
  const snapshotIds = new Set(items.map(({ id }) => id))
  const enabled = new Set(enabledSubcategories)
  const entries = (trackingMonth?.entries || []).map((entry) => ({ ...entry, date: date(entry.date) })).sort((a, b) => a.id.localeCompare(b.id))
  const reconciliation = Object.fromEntries(Object.entries(trackingMonth?.reconciliation || {}).map(([id, state]) => [id, { decision: state.decision }]))
  const relevant = new Set([
    ...modelItems.filter((item) => snapshotIds.has(item.id) && enabled.has(item.subcategoryId) && isExpenseTrackingEligible(item, config)).map(({ id }) => id),
    ...entries.map(({ itemId }) => itemId),
    ...Object.keys(reconciliation),
  ])
  return { items, entries, reconciliation, relevantIds: [...relevant].filter((id) => snapshotIds.has(id)).sort() }
}

/** Select individual relevant items, not every item in a subcategory with a single observation. */
export function expenseReviewRelevantItems(state) {
  const relevant = new Set(state.relevantIds)
  return state.items.filter(({ id }) => relevant.has(id))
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
      drafted: Object.hasOwn(decisions, model.id),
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
  }
}
