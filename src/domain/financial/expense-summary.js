import { roundMoneyOrZero } from '../../../functions/shared/core/money.js'

/**
 * Monthly Summary selection rules. The persisted `decision` (model | tracked | combined) is the
 * source of an item's effective expense; the UI exposes it as two independent toggles.
 */
export const SUMMARY_SOURCES = Object.freeze({ PLANNED: 'planned', TRACKED: 'tracked' })

/** Which sources a persisted decision includes. */
export function decisionSources(decision) {
  return { planned: decision !== 'tracked', tracked: decision !== 'model' }
}

/** Decision after toggling one source; at least one source always stays selected. */
export function toggleExpenseSource(decision, source) {
  const next = decisionSources(decision)
  next[source] = !next[source]
  if (!next.planned && !next.tracked) return decision
  if (next.planned && next.tracked) return 'combined'
  return next.tracked ? 'tracked' : 'model'
}

/** Decision persisted for an item; items without a saved choice use the planned amount. */
export function savedDecision(item) {
  return item.savedDecision || 'model'
}

/**
 * Local draft after toggling one source of an item. The draft only holds decisions that differ
 * from the persisted ones, so returning to the saved choice removes the entry.
 */
export function toggleDraftSource(draft, item, source) {
  const decision = toggleExpenseSource(item.decision, source)
  if (decision === item.decision) return draft
  const next = { ...draft }
  if (decision === savedDecision(item)) delete next[item.id]
  else next[item.id] = decision
  return next
}

/** Draft entries that still differ from the persisted state of an item that is still listed. */
export function pruneDraft(draft, items) {
  const byId = new Map(items.map((item) => [item.id, item]))
  return Object.fromEntries(
    Object.entries(draft).filter(([id, decision]) => {
      const item = byId.get(id)
      return item && decision !== savedDecision(item)
    }),
  )
}

/** Drafted items that would apply an explicit zero: `tracked` without any record. */
export function zeroConfirmationItems(draft, items) {
  return items.filter(({ id, entryCount }) => draft[id] === 'tracked' && !entryCount)
}

/** Totals and shared source of a group of items; `decision` is `mixed` when they differ. */
export function summarizeExpenseItems(items) {
  const decisions = new Set(items.map(({ decision }) => decision))
  const tracked = items.filter(({ recorded }) => recorded !== null)
  return {
    planned: roundMoneyOrZero(items.reduce((sum, { estimated }) => sum + (estimated || 0), 0)),
    // Absence of records stays null; a tracked zero is a real number.
    tracked: tracked.length
      ? roundMoneyOrZero(tracked.reduce((sum, { recorded }) => sum + recorded, 0))
      : null,
    decision: decisions.size === 1 ? [...decisions][0] : 'mixed',
  }
}
