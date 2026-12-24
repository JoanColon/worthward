/**
 * Whether an expense can be broken down given the open month's Tracker document. A breakdown moves
 * the original ID to a residual of 0, so `tracked` and `combined` would keep counting the recorded
 * amount on top of the new planned items. Records under `model` do not count, but stay on the
 * residual, so the user is warned. The absence of a decision is `model`.
 */
export const BREAKDOWN_GATE = Object.freeze({ allow: 'allow', warn: 'warn', block: 'block' })

export function expenseBreakdownGate(itemId, trackingMonth) {
  const decision = trackingMonth?.reconciliation?.[itemId]?.decision
  if (decision === 'tracked' || decision === 'combined') return BREAKDOWN_GATE.block
  if ((trackingMonth?.entries || []).some((entry) => entry.itemId === itemId)) return BREAKDOWN_GATE.warn
  return BREAKDOWN_GATE.allow
}

/** Strictest outcome among several breakdown sources. */
export function expenseBreakdownGateForSources(itemIds, trackingMonth) {
  const gates = itemIds.map((itemId) => expenseBreakdownGate(itemId, trackingMonth))
  return gates.includes(BREAKDOWN_GATE.block) ? BREAKDOWN_GATE.block :
    gates.includes(BREAKDOWN_GATE.warn) ? BREAKDOWN_GATE.warn : BREAKDOWN_GATE.allow
}
