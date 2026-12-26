/**
 * What a Your Strategy projection reads of the observed positions: the class each asset belongs to, the
 * starting balances and the value of the properties that follow their own model. The projection itself is
 * in `strategy-engine.js`.
 */
import {
  currentFinancialMonth,
  financialYearMonthCategoryValue,
} from '../positions/annual-projection.js'
import { calculateRealEstateValuation } from '../assets/real-estate.js'
import { addCalendarMonthsClamped, dateInFinancialTimeZone } from '../core/dates.js'
import { roundMoneyOrZero as money } from '../core/money.js'
import { INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS } from '../positions/available-wealth.js'

const INVESTMENT_ASSET_TYPES = Object.freeze({
  brokerage: 'stockMarket',
  pension: 'stockMarket',
  bonds: 'fixedIncome',
  crypto: 'crypto',
  precious_metals: 'other',
  investment_other: 'other',
})

// The investment real estate of Available Wealth, from its single classifier.
const REAL_ESTATE_ASSET_TYPES = Object.freeze(
  Object.fromEntries(INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS.map((id) => [id, 'realEstate'])),
)

/**
 * Investment type an asset subcategory belongs to in the projections (`null` for what Your Strategy
 * does not project, such as the primary home). Retirement Sustainability and the income that each
 * type pays read it to assign portfolios and properties to their class.
 */
export function strategyInvestmentTypeForAsset(categoryId, subcategoryId) {
  const types = {
    investment: INVESTMENT_ASSET_TYPES,
    real_estate: REAL_ESTATE_ASSET_TYPES,
    business: BUSINESS_ASSET_TYPES,
  }[categoryId]
  return types?.[subcategoryId] || null
}

/** Whether a Real estate subcategory is an investment property, which Your Strategy projects. */
export function isStrategyRealEstateSubcategory(subcategoryId) {
  return Object.hasOwn(REAL_ESTATE_ASSET_TYPES, subcategoryId)
}

const BUSINESS_ASSET_TYPES = Object.freeze({
  private_business: 'businessEquity',
  business_other: 'businessEquity',
})

/** Finds the latest month containing observed asset or liability positions. */
export function findLatestObservedPositionMonth(
  financialYear,
  preferredMonth = currentFinancialMonth(),
) {
  const months = financialYear?.months || {}
  if (months[preferredMonth]) return preferredMonth
  const available = Object.keys(months)
    .filter((month) => /^\d{2}$/.test(month) && Number(month) <= Number(preferredMonth))
    .sort()
  return available.at(-1) || Object.keys(months).sort().at(-1) || preferredMonth
}

/** Builds the cash and investment starting balances for a strategy simulation. */
export function buildStrategyStartingPosition(
  financialYear,
  month = findLatestObservedPositionMonth(financialYear),
  memberId = 'all',
) {
  const investmentBalances = {
    stockMarket: 0,
    realEstate: 0,
    fixedIncome: 0,
    crypto: 0,
    businessEquity: 0,
    other: 0,
  }
  addMappedCategory(
    financialYear,
    month,
    'investment',
    INVESTMENT_ASSET_TYPES,
    investmentBalances,
    memberId,
  )
  addMappedCategory(
    financialYear,
    month,
    'real_estate',
    REAL_ESTATE_ASSET_TYPES,
    investmentBalances,
    memberId,
  )
  addMappedCategory(
    financialYear,
    month,
    'business',
    BUSINESS_ASSET_TYPES,
    investmentBalances,
    memberId,
  )
  return {
    month,
    cash: financialYearMonthCategoryValue(financialYear, month, 'assets', 'cash', memberId),
    investmentBalances,
    investmentTotal: money(
      Object.values(investmentBalances).reduce((sum, value) => sum + value, 0),
    ),
  }
}

/**
 * Calculates modeled property-value change at a projection month.
 */
function projectedRealEstateChange(asset, month, asOfDate) {
  const model = asset?.model || {}
  if (!month) return { value: 0, warning: null }
  try {
    if (model.schemaVersion !== 2) throw new RangeError('Unsupported real estate model version')
    const projectedValue = calculateRealEstateValuation(
      model,
      addCalendarMonthsClamped(dateString(asOfDate), month),
    )
    const modeledCurrentValue = calculateRealEstateValuation(model, dateString(asOfDate))
    return { value: projectedValue - modeledCurrentValue, warning: null }
  } catch (error) {
    return {
      value: 0,
      warning: projectionWarning(
        `real-estate:${asset?.id || asset?.itemName || 'unknown'}`,
        'real_estate',
        asset?.id || null,
        error,
      ),
    }
  }
}

/**
 * Month-by-month value of the investment properties that follow their own valuation model: the
 * observed value today plus the change the model projects. `null` when there are none. Month `m` is
 * `asOfDate` plus `m` calendar months, the same date every other projection uses. A model that cannot
 * be calculated keeps its value and is reported once through `onWarning`.
 */
export function modeledRealEstateSeries({
  assets = [],
  asOfDate = null,
  months = 0,
  onWarning = null,
} = {}) {
  if (!assets?.length) return null
  const series = Array.from({ length: months + 1 }, () => 0)
  for (const asset of assets) {
    let warned = false
    for (let month = 0; month <= months; month += 1) {
      const change = projectedRealEstateChange(asset, month, asOfDate)
      series[month] += (Number(asset.currentValue) || 0) + change.value
      if (change.warning && !warned) {
        warned = true
        onWarning?.(change.warning)
      }
    }
  }
  return series
}

/**
 * Returns the YYYY-MM-DD portion of a date value.
 */
function dateString(value) {
  return value instanceof Date ?
    dateInFinancialTimeZone(value) :
    String(value || '').slice(0, 10)
}

/**
 * Builds a stable warning for an incomplete projected model.
 */
function projectionWarning(key, type, id, error) {
  return {
    key,
    type,
    id,
    message: error?.message || 'The projection could not be calculated',
  }
}

/**
 * Adds mapped category to the target aggregate.
 */
function addMappedCategory(financialYear, month, categoryId, mapping, target, memberId) {
  const subcategories =
    financialYear?.months?.[month]?.assets?.categories?.[categoryId]?.subcategories || {}
  for (const [subcategoryId, subcategory] of Object.entries(subcategories)) {
    const type = mapping[subcategoryId]
    if (type) {
      const value =
        memberId && memberId !== 'all' ? subcategory?.memberValues?.[memberId] : subcategory?.total
      target[type] += Number(value) || 0
    }
  }
}
