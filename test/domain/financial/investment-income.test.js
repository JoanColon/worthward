import { describe, expect, it } from 'vitest'
import { splitIncomeByKnownGross } from '../../../src/domain/financial/investment-income.js'

const income = (annualAmount, portfolioAssetId, subcategoryId = 'dividends') => ({
  annualAmount,
  portfolioAssetId,
  subcategoryId,
})
const synced = (id, summary) => ({ id, detail: { portfolio: { summary } } })

describe('investment income with and without a known gross', () => {
  const portfolios = [
    synced('b1', { totalDividendsReceived: 10_000, annualDividendIncome: 8_000 }),
    synced('b2', { totalDividendsReceived: 5_000, annualDividendIncome: 3_500 }),
  ]

  it('weights the tax of the synced portfolios by their gross dividends', () => {
    const items = [income(8_000, 'b1'), income(3_500, 'b2')]
    const { taxPercent, netOnlyAnnual } = splitIncomeByKnownGross(items, portfolios)
    expect(taxPercent).toBeCloseTo((20 * 10_000 + 30 * 5_000) / 15_000, 10)
    expect(netOnlyAnnual).toBe(0)
  })

  it('reads the rate for the share of a member', () => {
    expect(splitIncomeByKnownGross([income(4_000, 'b1')], portfolios).taxPercent).toBeCloseTo(20)
  })

  it('keeps apart what no portfolio grosses up: manual dividends, coupons and interest', () => {
    const items = [income(8_000, 'b1'), income(600, 'manual'), income(100, 'b1', 'interest')]
    const { taxPercent, netOnlyAnnual } = splitIncomeByKnownGross(items, portfolios)
    expect(taxPercent).toBeCloseTo(20, 10)
    expect(netOnlyAnnual).toBe(700)
  })

  it('falls back to the average tax of the portfolio and ignores inconsistent figures', () => {
    const rate = (summary) =>
      splitIncomeByKnownGross([income(100, 'b1')], [synced('b1', summary)]).taxPercent
    expect(rate({ annualDividendIncome: 8_000, averageTaxPercent: 15 })).toBeCloseTo(15)
    expect(rate({ totalDividendsReceived: 1_000, annualDividendIncome: 2_000 })).toBeNull()
    expect(rate({ totalDividendsReceived: 1_000, annualDividendIncome: 0 })).toBeNull()
    expect(rate({})).toBeNull()
  })
})
