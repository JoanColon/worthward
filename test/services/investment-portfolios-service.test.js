import { beforeEach, describe, expect, it, vi } from 'vitest'

const { callables, httpsCallable } = vi.hoisted(() => {
  const callables = {}
  return {
    callables,
    httpsCallable: vi.fn((_functions, name) => {
      callables[name] = vi.fn()
      return callables[name]
    }),
  }
})

vi.mock('firebase/functions', () => ({ httpsCallable }))
vi.mock('@/firebase/firebase', () => ({ functions: {} }))

import {
  investmentPortfolioCache,
  investmentPortfolioCacheIsFresh,
  isGoogleSheetsUrl,
  syncWorkspaceInvestmentPortfolios,
} from '../../src/services/firebase/investment-portfolios.service.js'

describe('investment portfolio client validation', () => {
  beforeEach(() => {
    callables.syncWorkspaceInvestmentPortfolios.mockReset().mockResolvedValue({ data: {} })
  })

  it('recognizes supported Google Sheets links', () => {
    expect(
      isGoogleSheetsUrl('https://docs.google.com/spreadsheets/d/sheet_123/edit?usp=sharing'),
    ).toBe(true)
    expect(isGoogleSheetsUrl('https://docs.google.com/spreadsheets/u/0/d/sheet_123/edit')).toBe(
      true,
    )
  })

  it('rejects other URLs', () => {
    expect(isGoogleSheetsUrl('https://example.com/spreadsheets/d/sheet/edit')).toBe(false)
    expect(isGoogleSheetsUrl('javascript:alert(1)')).toBe(false)
  })

  it('reads a normalized portfolio cache and evaluates its TTL', () => {
    const portfolio = {
      schemaVersion: 5,
      summary: { baseCurrency: 'EUR' },
      cache: {
        schemaVersion: 5,
        holdings: [{ ticker: 'VWCE' }],
        dividends: [{ date: '2025-01-01', grossBase: 10 }],
        deposits: [{ date: '2025-01-01', type: 'deposit', amountBase: 10 }],
        lastCheckedAt: 100,
        refreshAfter: 200,
      },
    }
    expect(investmentPortfolioCache(portfolio)).toMatchObject({
      holdings: [{ ticker: 'VWCE' }],
      summary: { baseCurrency: 'EUR' },
    })
    expect(investmentPortfolioCacheIsFresh(portfolio, 199)).toBe(true)
    expect(investmentPortfolioCacheIsFresh(portfolio, 200)).toBe(false)
  })

  it('ignores invalid caches and legacy projection flags', () => {
    expect(investmentPortfolioCache({ schemaVersion: 5, cache: { schemaVersion: 5 } })).toBeNull()
    const legacy = {
      schemaVersion: 5,
      summary: {},
      cache: { schemaVersion: 5, holdings: [], dividends: [], deposits: [], refreshAfter: 200 },
      sync: { financialProjectionDirty: true },
    }
    expect(investmentPortfolioCacheIsFresh(legacy, 100)).toBe(true)
  })

  it('uses cached workspace portfolios automatically and forces only explicit refreshes', async () => {
    await syncWorkspaceInvestmentPortfolios('workspace-a')
    await syncWorkspaceInvestmentPortfolios('workspace-a', true)

    expect(callables.syncWorkspaceInvestmentPortfolios).toHaveBeenNthCalledWith(1, {
      workspaceId: 'workspace-a',
      force: false,
    })
    expect(callables.syncWorkspaceInvestmentPortfolios).toHaveBeenNthCalledWith(2, {
      workspaceId: 'workspace-a',
      force: true,
    })
  })
})
