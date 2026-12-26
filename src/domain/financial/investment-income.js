/**
 * What Your Strategy reads of the assets that pay investment income, without changing them: the class of
 * each projected asset and the tax on the dividends of each class, from its synced portfolios.
 */
import { financialYearMonthItemValue } from '../../../functions/shared/positions/annual-projection.js'
import { strategyInvestmentTypeForAsset } from '../../../functions/shared/plan/strategy-simulation.js'
import { investmentTypeDefinitions } from '../../../functions/shared/plan/what-if.js'

const ASSET_CATEGORIES = ['investment', 'real_estate', 'business']

/** Assets of the month that Your Strategy projects, with their type and the member scope value. */
export function projectedAssets(financialYear, month, memberId) {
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

const finiteNumber = (value) =>
  value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value)

/**
 * The tax on the dividends of a synced portfolio, read from its gross and net dividends: `{ rate,
 * gross }` (percent, and the gross that weights it), or `null` when the portfolio does not say. The
 * average tax of the portfolio is the fallback when its gross or net is missing.
 */
function portfolioTax(asset) {
  const summary = asset?.detail?.portfolio?.summary
  const gross = finiteNumber(summary?.totalDividendsReceived)
  const net = finiteNumber(summary?.annualDividendIncome)
  if (gross > 0 && net != null && net >= 0 && net <= gross) {
    return { rate: (1 - net / gross) * 100, gross }
  }
  const average = finiteNumber(summary?.averageTaxPercent)
  if (average != null && average >= 0 && average < 100 && net > 0) {
    return { rate: average, gross: net / (1 - average / 100) }
  }
  return null
}

/**
 * Tax on the income of each type, from the synced portfolios its dividends are linked to: the rate of
 * each one weighted by its gross dividends, `null` when none says. The rate applies to the whole
 * type, also to the linked dividends that have no portfolio model.
 */
export function taxByClass(dividendSources, investmentAssets) {
  const assets = new Map(investmentAssets.map((asset) => [asset.id, asset]))
  const portfolios = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, new Map()]))
  for (const { assetClass, portfolioAssetId } of dividendSources) {
    if (!assetClass || !portfolioAssetId || portfolios[assetClass].has(portfolioAssetId)) continue
    const tax = portfolioTax(assets.get(portfolioAssetId))
    if (tax) portfolios[assetClass].set(portfolioAssetId, tax)
  }
  return Object.fromEntries(
    Object.entries(portfolios).map(([type, byId]) => {
      const taxes = [...byId.values()]
      const gross = taxes.reduce((sum, tax) => sum + tax.gross, 0)
      return [
        type,
        gross > 0 ? taxes.reduce((sum, tax) => sum + tax.rate * tax.gross, 0) / gross : null,
      ]
    }),
  )
}
