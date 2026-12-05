// Presentation helpers for flow screens (Income and Expenses). They only scale
// amounts that the financial engine already produced; they never persist them.

export const FLOW_PERIODS = Object.freeze(['annual', 'monthly'])

export function normalizeFlowPeriod(period) {
  return period === 'monthly' ? 'monthly' : 'annual'
}

// Monthly is the annual amount of the selected model/year divided by 12: an
// average, not Tracker actuals and not a change of entry frequency.
export function flowPeriodAmount(annualValue, period) {
  const value = Number(annualValue)
  if (!Number.isFinite(value)) return 0
  return normalizeFlowPeriod(period) === 'monthly' ? value / 12 : value
}

// Shares of a total for distribution charts. The denominator is the caller's
// valid total, never the largest entry, so one entry can reach 100%. Without a
// positive finite total there is no valid distribution and the caller shows its
// empty state. Values outside the total are clamped for presentation only.
export function distributionShares(entries, total) {
  const denominator = Number(total)
  if (!Array.isArray(entries) || !Number.isFinite(denominator) || denominator <= 0) return []
  return entries.map((entry) => {
    const value = Number(entry?.value)
    const share = Number.isFinite(value) ? (value / denominator) * 100 : 0
    return { ...entry, percentage: Math.min(100, Math.max(0, share)) }
  })
}

// Positive entries with shares of their own sum, as used by composition donuts.
export function positiveCompositionShares(entries) {
  const positive = (entries || []).filter((entry) => Number(entry?.value) > 0)
  return distributionShares(
    positive,
    positive.reduce((sum, entry) => sum + Number(entry.value), 0),
  )
}
