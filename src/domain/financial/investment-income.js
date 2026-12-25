/**
 * The income each investment type pays according to the Financial Model, read without changing it:
 * the dividends of its portfolios and the rent of its properties. Your Strategy needs it to keep that
 * income from being counted twice (once as available income, once inside the return of the type) and
 * Retirement Sustainability to start its dividend hypotheses (see `investment-returns.js`).
 *
 * Only income that is linked can be tied to a type: a dividend to its portfolio, a rent to its
 * property. Income that is not linked (interest, bond income, distributions, an unlinked dividend or
 * rent) cannot be assigned, so it is reported apart and never adjusts a return. The rent of a
 * property that follows its own valuation model is not adjusted either: that model has no income.
 */
import { listIncomeItems } from './dividend-income.js'
import { financialYearMonthItemValue } from '../../../functions/shared/positions/annual-projection.js'
import { strategyInvestmentTypeForAsset } from '../../../functions/shared/plan/strategy-simulation.js'
import { investmentTypeDefinitions } from '../../../functions/shared/plan/what-if.js'

const ASSET_CATEGORIES = ['investment', 'real_estate', 'business']

/** Assets of the month that Your Strategy projects, with their type and the member scope value. */
function projectedAssets(financialYear, month, memberId) {
  const categories = financialYear?.months?.[month]?.assets?.categories || {}
  return new Map(
    ASSET_CATEGORIES.flatMap((categoryId) =>
      Object.entries(categories[categoryId]?.subcategories || {}).flatMap(
        ([subcategoryId, subcategory]) =>
          Object.keys(subcategory?.items || {}).map((id) => [
            id,
            {
              id,
              assetClass: strategyInvestmentTypeForAsset(categoryId, subcategoryId),
              value: financialYearMonthItemValue(financialYear, month, 'assets', id, memberId),
            },
          ]),
      ),
    ),
  )
}

const available = ({ annualAmount, disposablePercent }) => (annualAmount * disposablePercent) / 100

/**
 * @param startingBalances balances by type of the accumulation starting position: the denominator of
 *   every yield.
 * @param modeledProperties investment properties that follow their own valuation model (`{ id,
 *   currentValue }`): their value is not part of the real estate the scenario return grows.
 * @returns
 *   - `classes[type]`: `{ incomeAnnual, availableAnnual, yieldPercent, availableShare }`, the last two
 *     `null` without linked income (the yield is every linked amount over the whole type, never an
 *     average of yields; the share weights each item by its amount);
 *   - `dividendSources`: the dividends with the type of their portfolio (`assetClass`, `null` when
 *     it cannot be assigned);
 *   - `unattributedAvailable`: annual available income that may overlap a return but cannot be
 *     assigned to a type.
 */
export function buildInvestmentIncomeReference({
  financialYear,
  month,
  memberId = 'all',
  startingBalances = {},
  modeledProperties = [],
}) {
  const assets = projectedAssets(financialYear, month, memberId)
  const modeledIds = new Set(modeledProperties.map(({ id }) => id))
  const modeledValue = modeledProperties.reduce((sum, { currentValue }) => sum + currentValue, 0)
  const base = (type) =>
    Math.max(0, (startingBalances[type] || 0) - (type === 'realEstate' ? modeledValue : 0))
  const totals = Object.fromEntries(
    investmentTypeDefinitions.map(({ id }) => [id, { incomeAnnual: 0, availableAnnual: 0 }]),
  )
  let unattributedAvailable = 0
  let modeledIncome = 0
  const attribute = (assetClass, item) => {
    totals[assetClass].incomeAnnual += item.annualAmount
    totals[assetClass].availableAnnual += available(item)
  }

  const dividendSources = listIncomeItems(financialYear, memberId, {
    categoryId: 'investments',
    subcategoryId: 'dividends',
  }).map((dividend) => {
    const assetClass = assets.get(dividend.portfolioAssetId)?.assetClass ?? null
    // A dividend of a portfolio that holds nothing in the scope cannot be tied to capital.
    const assigned = assetClass && base(assetClass) > 0 ? assetClass : null
    if (assigned) attribute(assigned, dividend)
    else unattributedAvailable += available(dividend)
    return { ...dividend, assetClass: assigned }
  })
  // Interest, bond income, distributions and the like have no link to a portfolio.
  for (const item of listIncomeItems(financialYear, memberId, { categoryId: 'investments' })) {
    if (item.subcategoryId !== 'dividends') unattributedAvailable += available(item)
  }
  for (const rent of listIncomeItems(financialYear, memberId, { categoryId: 'rental' })) {
    const property = assets.get(rent.propertyAssetId)
    if (!rent.propertyAssetId) unattributedAvailable += available(rent)
    else if (property?.assetClass === 'realEstate' && modeledIds.has(property.id)) {
      modeledIncome += rent.annualAmount
    } else if (property?.assetClass === 'realEstate') {
      if (base('realEstate') > 0) attribute('realEstate', rent)
      else unattributedAvailable += available(rent)
    }
  }

  const classes = Object.fromEntries(
    investmentTypeDefinitions.map(({ id }) => {
      const { incomeAnnual, availableAnnual } = totals[id]
      const linked = incomeAnnual > 0 && base(id) > 0
      return [
        id,
        {
          incomeAnnual,
          availableAnnual,
          yieldPercent: linked ? (incomeAnnual / base(id)) * 100 : null,
          availableShare: linked ? availableAnnual / incomeAnnual : null,
        },
      ]
    }),
  )
  return {
    classes,
    dividendSources,
    unattributedAvailable,
    // Rent of the properties that follow their own model, over their value: shown, never applied.
    modeledRealEstateYieldPercent: modeledValue > 0 ? (modeledIncome / modeledValue) * 100 : null,
  }
}
