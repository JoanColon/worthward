import { calculatePositionsAt } from '../../../functions/shared/positions/position-calculations.js'
import { financialAsOfDate } from './as-of-date.js'

/**
 * Read-time effective value of model-driven positions. The persisted document keeps the last
 * manual/frozen value; real-estate valuation and mortgage balance are derived on the reference
 * date by the shared engine, honouring the workspace entitlement (paused models clamp to the
 * Pro cutoff, manual values stay as recorded). Nothing here is written back.
 */
export function effectivePositionContext({ workspace, workspaceId, now = Date.now() } = {}) {
  const id = workspaceId || workspace?.id
  return {
    asOfDate: financialAsOfDate(id, now),
    workspaceEntitlement: workspace?.entitlement,
  }
}

export function withEffectiveAsset(asset, context) {
  if (!asset?.detail?.realEstate) return asset
  const [effective] = calculatePositionsAt({ assets: [asset], ...context }).assets
  return effective
}

export function withEffectiveLiability(liability, context) {
  if (!liability?.detail?.mortgage) return liability
  const [effective] = calculatePositionsAt({ liabilities: [liability], ...context }).liabilities
  return effective
}
