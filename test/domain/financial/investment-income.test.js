import { describe, expect, it } from 'vitest'
import { taxByClass } from '../../../src/domain/financial/investment-income.js'

// Two brokers and a bond portfolio.
const dividends = [
  { assetClass: 'stockMarket', portfolioAssetId: 'b1' },
  { assetClass: 'stockMarket', portfolioAssetId: 'b2' },
  { assetClass: 'fixedIncome', portfolioAssetId: 'f1' },
]
const synced = (id, summary) => ({ id, detail: { portfolio: { summary } } })

describe('tax on the dividends of each class', () => {
  it('weights the synced portfolios by their gross dividends', () => {
    const taxes = taxByClass(dividends, [
      // 20 % on 10 000 gross and 30 % on 5 000 gross.
      synced('b1', { totalDividendsReceived: 10_000, annualDividendIncome: 8_000 }),
      synced('b2', { totalDividendsReceived: 5_000, annualDividendIncome: 3_500 }),
    ])
    expect(taxes.stockMarket).toBeCloseTo((20 * 10_000 + 30 * 5_000) / 15_000)
    // Bonds have no synced portfolio: the rate stays to be estimated.
    expect(taxes.fixedIncome).toBeNull()
  })

  it('applies the rate of one synced portfolio to the whole class', () => {
    const taxes = taxByClass(dividends, [
      synced('b1', { totalDividendsReceived: 12_288, annualDividendIncome: 9_831 }),
    ])
    expect(taxes.stockMarket).toBeCloseTo(20, 0)
  })

  it('falls back to the average tax of the portfolio and ignores inconsistent figures', () => {
    const rate = (summary) => taxByClass(dividends, [synced('b1', summary)]).stockMarket
    expect(rate({ annualDividendIncome: 8_000, averageTaxPercent: 15 })).toBeCloseTo(15)
    expect(rate({ totalDividendsReceived: 1_000, annualDividendIncome: 2_000 })).toBeNull()
    expect(rate({})).toBeNull()
  })
})
