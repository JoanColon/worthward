import { calculatePositionsAt } from '../../../functions/shared/positions/position-calculations.js'
import { dateInFinancialTimeZone } from '../../../functions/shared/core/dates.js'
import {
  DEMO_REFERENCE_DATE,
  isDemoWorkspaceId,
} from '../../../functions/shared/workspaces/demo.js'

/**
 * Read-time effective value of model-driven positions. The persisted document keeps the last
 * manual/frozen value; real-estate valuation and mortgage balance are derived on the reference
 * date by the shared engine, honouring the workspace entitlement (paused models clamp to the
 * Pro cutoff, manual values stay as recorded). Nothing here is written back.
 */
export function effectivePositionContext({ workspace, workspaceId, now = Date.now() } = {}) {
  const id = workspaceId || workspace?.id
  return {
    asOfDate: isDemoWorkspaceId(id) ? DEMO_REFERENCE_DATE : dateInFinancialTimeZone(new Date(now)),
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
