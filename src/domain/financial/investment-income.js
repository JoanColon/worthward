/**
 * What Your Strategy reads of the assets that pay investment income, without changing them: the class of
 * each projected asset and the tax of the dividends that a synced portfolio pays.
 */
import { financialYearMonthItemValue } from '../../../functions/shared/positions/annual-projection.js'
import { strategyInvestmentTypeForAsset } from '../../../functions/shared/plan/strategy-simulation.js'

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
 * The tax rate (percent) of a synced portfolio, from its gross and net dividends or, when one is
 * missing, from its average tax. `null` when the portfolio does not say.
 */
function portfolioTaxPercent(asset) {
  const summary = asset?.detail?.portfolio?.summary
  const gross = finiteNumber(summary?.totalDividendsReceived)
  const net = finiteNumber(summary?.annualDividendIncome)
  if (gross > 0 && net > 0 && net <= gross) return (1 - net / gross) * 100
  const average = finiteNumber(summary?.averageTaxPercent)
  return average != null && average >= 0 && average < 100 && net > 0 ? average : null
}

/**
 * Splits the net investment income of a class by what is known of its gross. Only the dividends of a
 * synced portfolio have one: `taxPercent` is the tax of all of them together (`null` without any) and
 * `netOnlyAnnual` the rest of the income, which is never grossed up.
 */
export function splitIncomeByKnownGross(items, investmentAssets) {
  const assets = new Map(investmentAssets.map((asset) => [asset.id, asset]))
  let net = 0
  let gross = 0
  let netOnlyAnnual = 0
  for (const { subcategoryId, portfolioAssetId, annualAmount } of items) {
    const rate =
      subcategoryId === 'dividends' ? portfolioTaxPercent(assets.get(portfolioAssetId)) : null
    if (rate == null) netOnlyAnnual += annualAmount
    else {
      net += annualAmount
      gross += annualAmount / (1 - rate / 100)
    }
  }
  return { taxPercent: gross > 0 ? (1 - net / gross) * 100 : null, netOnlyAnnual }
}
