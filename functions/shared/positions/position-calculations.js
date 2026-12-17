/**
 * Pure asset and liability position calculations. They translate model documents into effective values at a date by delegating financial formulas to the shared engine.
 */
import {
  calculateMortgageBalanceFromAnchor,
  isMortgagePaymentDueInCalendarMonth,
} from '../liabilities/mortgage.js'
import { supportsLoanModel } from '../liabilities/categories.js'
import { calculateAnniversaryRealEstateValuation } from '../assets/real-estate.js'
import {
  MODEL_MANAGEMENT_STATES,
  effectiveModelDate,
  modelAutomationCutoffMillis,
  resolveModelManagement,
} from '../billing/model-management.js'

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
  if (!supportsLoanModel(liability?.categoryId) || !mortgage) {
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
  if (!supportsLoanModel(liability?.categoryId) || !mortgage) return null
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

/**
 * Values, at `asOfDate`, of the items whose deterministic L2 value an active model controls
 * (versioned real estate and mortgages). Manual, paused and every other item are absent: their
 * recorded value is the only truth. Returns `{ assets: { [id]: value }, liabilities: { [id]: value } }`.
 */
function calculateManagedValuesAt({ assets = [], liabilities = [], asOfDate, workspaceEntitlement }) {
  const active = (item, hasModel) => {
    if (!hasModel) return false
    try {
      return (
        resolveModelManagement({
          hasModel,
          valueSource: item.valueSource,
          workspaceEntitlement,
        }) === MODEL_MANAGEMENT_STATES.ACTIVE
      )
    } catch {
      return false
    }
  }
  const values = { assets: {}, liabilities: {} }
  for (const asset of assets) {
    if (!active(asset, asset?.detail?.realEstate?.schemaVersion === 2)) continue
    values.assets[asset.id] = effectiveRealEstateValue(asset, asOfDate, workspaceEntitlement)
  }
  for (const liability of liabilities) {
    const hasModel =
      supportsLoanModel(liability?.categoryId) && liability?.detail?.mortgage?.schemaVersion === 2
    if (!active(liability, hasModel)) continue
    values.liabilities[liability.id] = effectiveLiabilityBalance(
      liability,
      asOfDate,
      workspaceEntitlement,
    )
  }
  return values
}

export { calculateManagedValuesAt, calculatePositionsAt, isLiabilityPaymentDueInMonth }
