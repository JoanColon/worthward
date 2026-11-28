/**
 * Application adapter for dated asset and liability positions. It translates persisted model documents into effective values by delegating financial formulas to the shared engine.
 */
import {
  calculateMortgageBalanceFromAnchor,
  isMortgagePaymentDueInCalendarMonth,
} from '../../shared/liabilities/mortgage.js'
import { calculateAnniversaryRealEstateValuation } from '../../shared/assets/real-estate.js'
import {
  MODEL_MANAGEMENT_STATES,
  effectiveModelDate,
  modelAutomationCutoffMillis,
  resolveModelManagement,
} from '../../shared/billing/model-management.js'

// Converts the persisted asset document into its effective value on the requested date.
// Assets without a versioned real-estate model retain their manually recorded value.
function effectiveRealEstateValue(asset, asOfDate, workspaceEntitlement) {
  const hasModel = asset?.detail?.realEstate?.schemaVersion === 2
  if (!hasModel) return Number(asset?.currentValue || 0)
  const management = resolveModelManagement({
    hasModel,
    valueSource: asset.valueSource,
    workspaceEntitlement,
  })
  if (management === MODEL_MANAGEMENT_STATES.MANUAL) return Number(asset?.currentValue || 0)
  if (
    workspaceEntitlement != null &&
    management === MODEL_MANAGEMENT_STATES.PAUSED &&
    !modelAutomationCutoffMillis(workspaceEntitlement)
  ) {
    return Number(asset?.currentValue || 0)
  }
  const effectiveDate = effectiveModelDate({
    requestedDate: asOfDate,
    hasModel,
    valueSource: asset.valueSource,
    workspaceEntitlement,
  })
  return calculateAnniversaryRealEstateValuation(asset.detail.realEstate, effectiveDate)
}

/**
 * Returns asset and liability documents with values recalculated for a specific observation date.
 */
function calculatePositionsAt({
  assets = [],
  liabilities = [],
  asOfDate,
  workspaceEntitlement,
}) {
  return {
    assets: assets.map((asset) => ({
      ...asset,
      currentValue: effectiveRealEstateValue(asset, asOfDate, workspaceEntitlement),
    })),
    liabilities: liabilities.map((liability) => ({
      ...liability,
      balance: effectiveLiabilityBalance(liability, asOfDate, workspaceEntitlement),
    })),
  }
}

/**
 * Returns a modeled mortgage balance, or its recorded balance when no supported model exists.
 */
function effectiveLiabilityBalance(liability, asOfDate, workspaceEntitlement) {
  const mortgage = liability?.detail?.mortgage
  if (liability?.categoryId !== 'mortgage' || !mortgage) {
    return Number(liability?.balance || 0)
  }
  if (mortgage.schemaVersion !== 2) throw new Error('Unsupported mortgage model version')
  const management = resolveModelManagement({
    hasModel: true,
    valueSource: liability.valueSource,
    workspaceEntitlement,
  })
  if (management === MODEL_MANAGEMENT_STATES.MANUAL) return Number(liability?.balance || 0)
  if (
    workspaceEntitlement != null &&
    management === MODEL_MANAGEMENT_STATES.PAUSED &&
    !modelAutomationCutoffMillis(workspaceEntitlement)
  ) {
    return Number(liability?.balance || 0)
  }
  const effectiveDate = effectiveModelDate({
    requestedDate: asOfDate,
    hasModel: true,
    valueSource: liability.valueSource,
    workspaceEntitlement,
  })
  return calculateMortgageBalanceFromAnchor(mortgage, effectiveDate)
}

/**
 * Reports whether a modeled liability has a contractual payment in the requested calendar month.
 */
function isLiabilityPaymentDueInMonth(
  liability,
  year,
  monthIndex,
  workspaceEntitlement,
) {
  const mortgage = liability?.detail?.mortgage
  if (liability?.categoryId !== 'mortgage' || !mortgage) return null
  if (mortgage.schemaVersion !== 2) throw new Error('Unsupported mortgage model version')
  if (
    workspaceEntitlement != null &&
    resolveModelManagement({
      hasModel: true,
      valueSource: liability.valueSource,
      workspaceEntitlement,
    }) !== MODEL_MANAGEMENT_STATES.ACTIVE
  ) {
    return null
  }
  return isMortgagePaymentDueInCalendarMonth(mortgage, year, monthIndex)
}

export { calculatePositionsAt, effectiveLiabilityBalance, isLiabilityPaymentDueInMonth }
