import { describe, expect, it, vi } from 'vitest'
import { madridToday } from '../../functions/features/financial-years/service.js'
import { financialYearMonthValue } from '../../functions/shared/positions/annual-projection.js'
import {
  PORTFOLIO_CACHE_TTL_MS,
  canonicalGoogleSheetsUrl,
  syncInvestmentPortfolio,
  syncWorkspaceInvestmentPortfolios,
  updateInvestmentPortfolio,
} from '../../functions/features/investment-portfolios/service.js'

describe('investment portfolio synchronization', () => {
  it('accepts canonical Google Sheets URLs and rejects other sources', () => {
    expect(
      canonicalGoogleSheetsUrl(
        ' https://docs.google.com/spreadsheets/d/sheet_123/edit?usp=sharing#gid=42 ',
      ),
    ).toBe('https://docs.google.com/spreadsheets/d/sheet_123/edit?usp=sharing')
    expect(() => canonicalGoogleSheetsUrl('https://example.com/spreadsheets/d/sheet/edit')).toThrow(
      'A valid Google Sheets URL is required',
    )
  })

  it('validates and synchronizes a Sheet before connecting it', async () => {
    const { firestore, writes } = createFirestore({ currentValue: 100 })
    const fetchSpreadsheet = sheetFetch({
      portfolioValue: '27.693,16',
      grossDividends: '800',
      netDividends: '682,47',
    })

    const result = await updateInvestmentPortfolio(
      firestore,
      {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        assetId: 'investment-a',
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet_123/edit',
      },
      fetchSpreadsheet,
      () => 1_000,
    )

    expect(result).toMatchObject({
      currentValue: 27693.16,
      summary: {
        baseCurrency: 'EUR',
        totalPortfolioValue: 27693.16,
        totalDividendsReceived: 800,
        annualDividendIncome: 682.47,
      },
      holdings: [expect.objectContaining({ ticker: 'IBE.MC', marketValueBase: 21900 })],
      dividends: [expect.objectContaining({ ticker: 'ENG.MC', grossBase: 26 })],
      cacheStatus: 'refreshed',
      financialSections: ['assets'],
    })
    expect(result.portfolio.cache).toMatchObject({
      lastCheckedAt: 1_000,
      refreshAfter: 1_000 + PORTFOLIO_CACHE_TTL_MS,
    })
    expect(writes).toContainEqual(
      expect.objectContaining({
        path: 'workspaces/workspace-a/modelAssets/investment-a',
        data: expect.objectContaining({
          currentValue: 27693.16,
          'detail.portfolio': expect.objectContaining({
            schemaVersion: 5,
            spreadsheetId: 'sheet_123',
          }),
        }),
      }),
    )
    expect(openMonthWrite(writes)).toBeDefined()
    expect(monthValue(writes, 'assets')).toBe(27693.16)
  })

  it.each([
    ['the value changed', 1000],
    ['only the observation day changed', 27693.16],
  ])('records the valuation that was just imported when %s', async (_label, currentValue) => {
    const now = Date.now()
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue,
    })

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a' },
      sheetFetch({ portfolioValue: '27.693,16' }),
      () => now,
    )

    expect(result.financialSections).toContain('assets')
    const month = openMonthWrite(writes).data.months[madridToday().slice(5, 7)]
    const recorded = month.assets.categories.investment.subcategories.stocks.items['investment-a']
    expect(recorded).toMatchObject({
      total: 27693.16,
      valuation: { source: 'google_sheets', observedAt: now, status: 'current' },
    })
  })

  it('does not replace an existing connection when the new Sheet is invalid', async () => {
    const existing = canonicalPortfolio({ refreshAfter: 0 })
    const { firestore, writes } = createFirestore({ portfolio: existing, currentValue: 1000 })

    await expect(
      updateInvestmentPortfolio(
        firestore,
        {
          workspaceId: 'workspace-a',
          userId: 'member-a',
          assetId: 'investment-a',
          spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/broken/edit',
        },
        async () => ({ ok: false, status: 403 }),
      ),
    ).rejects.toThrow('Portfolio tab returned HTTP 403')
    expect(writes).toHaveLength(1)
    expect(writes[0].data).not.toHaveProperty('currentValue')
    expect(writes[0].data).not.toHaveProperty('detail.portfolio')
    expect(writes[0].data['detail.portfolio.sync']).toMatchObject({
      lastErrorMessage: 'The Portfolio tab returned HTTP 403',
    })
  })

  it('returns a fresh cache without reading Google or writing Firestore', async () => {
    const portfolio = canonicalPortfolio({ refreshAfter: 20_000 })
    const { firestore, writes } = createFirestore({ portfolio, currentValue: 1000 })
    const fetchSpreadsheet = vi.fn()

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a' },
      fetchSpreadsheet,
      () => 10_000,
    )

    expect(result).toMatchObject({ cacheStatus: 'fresh', holdings: portfolio.cache.holdings })
    expect(fetchSpreadsheet).not.toHaveBeenCalled()
    expect(writes.some(({ path }) => path.includes('/financialYears/'))).toBe(false)
    expect(writes).toEqual([])
  })

  it('refreshes stale metadata but skips financial writes and rebuilds when values match', async () => {
    const portfolio = canonicalPortfolio({ refreshAfter: 5_000 })
    const { firestore, writes } = createFirestore({ portfolio, currentValue: 1000 })

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a' },
      sheetFetch(),
      () => 10_000,
    )

    expect(result).toMatchObject({ contentChanged: false, financialSections: [] })
    expect(writes).toHaveLength(1)
    expect(writes[0].data).not.toHaveProperty('currentValue')
    expect(writes.some(({ path }) => path.includes('/financialYears/'))).toBe(false)
  })

  it('updates only Income and rebuilds its section when net dividends change', async () => {
    const portfolio = canonicalPortfolio({ refreshAfter: 0 })
    const { firestore, writes } = createFirestore({
      portfolio,
      currentValue: 1000,
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 90, frequency: 'yearly' },
        },
      ],
    })

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ netDividends: '120' }),
      () => 10_000,
    )

    expect(result.financialSections).toEqual(['income'])
    expect(writes).toContainEqual(
      expect.objectContaining({
        path: 'workspaces/workspace-a/modelIncome/dividends-a',
        data: expect.objectContaining({
          calculation: { mode: 'recurring', amount: 120, frequency: 'yearly' },
        }),
      }),
    )
    expect(openMonthWrite(writes)).toBeDefined()
    expect(monthValue(writes, 'income')).toBe(10)
  })

  it('imports a valid valuation while preserving dividend data after a formula error', async () => {
    const portfolio = canonicalPortfolio({ refreshAfter: 0 })
    const { firestore, writes } = createFirestore({
      portfolio,
      currentValue: 1000,
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 100, frequency: 'yearly' },
        },
      ],
    })

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ portfolioValue: '2.000', netDividends: '#DIV/0!' }),
      () => 10_000,
    )

    expect(result).toMatchObject({
      status: 'partial',
      currentValue: 2000,
      summary: { annualDividendIncome: 100 },
    })
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ scope: 'summary', field: 'annualDividendIncome' }),
    )
    expect(writes.find((write) => write.path.endsWith('dividends-a'))).toBeUndefined()
    expect(openMonthWrite(writes)).toBeDefined()
    expect(monthValue(writes, 'assets')).toBe(2000)
  })

  it('preserves the previous valuation when the Summary portfolio value is invalid', async () => {
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1200,
    })

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ portfolioValue: '#REF!' }),
      () => 10_000,
    )

    expect(result).toMatchObject({ status: 'partial', currentValue: 1200 })
    const portfolioWrite = writes.find((write) => write.data?.['detail.portfolio'])
    expect(portfolioWrite.data).not.toHaveProperty('currentValue')
    expect(portfolioWrite.data['detail.portfolio'].cache.valuationObservedAt).toBe(1_000)
  })

  it('refreshes holdings from Portfolio when the Summary tab is temporarily unavailable', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
    })
    const fetchSpreadsheet = vi.fn(async (url) =>
      url.searchParams.get('sheet') === 'Summary'
        ? { ok: false, status: 503, text: async () => '' }
        : {
            ok: true,
            text: async () =>
              url.searchParams.get('sheet') === 'Dividends' ?
                dividendsCsv() :
                url.searchParams.get('sheet') === 'Deposits' ?
                  depositsCsv() :
                  portfolioCsv(),
          },
    )

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      fetchSpreadsheet,
      () => 10_000,
    )

    expect(result).toMatchObject({
      status: 'partial',
      currentValue: 1000,
      summary: { totalPortfolioValue: 1000, annualDividendIncome: 100 },
    })
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ scope: 'summary', code: 'source_unavailable' }),
    )
  })

  it('keeps the last valid Deposits when reading them fails but replaces them with an empty sheet', async () => {
    const run = async (depositsResponse, portfolio = canonicalPortfolio({ refreshAfter: 0 })) => {
      const { firestore } = createFirestore({ portfolio, currentValue: 1000 })
      const fetchSpreadsheet = vi.fn(async (url) =>
        url.searchParams.get('sheet') === 'Deposits' ?
          depositsResponse :
          { ok: true, text: async () => sheetResponse(url) },
      )
      return syncInvestmentPortfolio(
        firestore,
        { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
        fetchSpreadsheet,
        () => 10_000,
      )
    }
    const headerOnly = 'Date,Type,"Amount \n(base currency)"'

    const failed = await run({ ok: false, status: 503, text: async () => '' })
    expect(failed.deposits).toEqual(normalizedDeposits())
    expect(failed.warnings).toContainEqual(
      expect.objectContaining({ scope: 'deposits', code: 'source_unavailable' }),
    )

    const empty = await run({ ok: true, text: async () => headerOnly })
    expect(empty.deposits).toEqual([])
    expect(empty.status).toBe('success')

    const otherDocument = await run(
      { ok: false, status: 503, text: async () => '' },
      { ...canonicalPortfolio({ refreshAfter: 0 }), spreadsheetId: 'another_sheet' },
    )
    expect(otherDocument.deposits).toEqual([])
    expect(otherDocument.dividends).toEqual(normalizedDividends())
  })

  it('queries the four template sheets with their header row and ranges', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
    })
    const fetchSpreadsheet = sheetFetch()
    await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      fetchSpreadsheet,
      () => 10_000,
    )
    const queries = fetchSpreadsheet.mock.calls.map(([url]) => [
      url.searchParams.get('sheet'),
      url.searchParams.get('range'),
      url.searchParams.get('headers'),
    ])
    expect(queries).toEqual(
      expect.arrayContaining([
        ['Portfolio', null, '1'],
        ['Summary', null, '0'],
        ['Summary', 'A1:B5', '0'],
        ['Dividends', 'A1:F', '1'],
        ['Deposits', 'A1:C', '1'],
      ]),
    )
    expect(queries).toHaveLength(5)
  })

  it('keeps portfolio data available when the Dividends tab is missing or malformed', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
    })
    const fetchSpreadsheet = vi.fn(async (url) => ({
      ok: true,
      text: async () =>
        url.searchParams.get('sheet') === 'Summary'
          ? summaryCsv('EUR', '1.000', '125', '100')
          : portfolioCsv(),
    }))

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      fetchSpreadsheet,
      () => 10_000,
    )

    // A failed history read keeps the last valid history of the same document.
    expect(result).toMatchObject({
      status: 'partial',
      dividends: normalizedDividends(),
      deposits: normalizedDeposits(),
    })
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ scope: 'dividends', code: 'source_unavailable' }),
    )
  })

  it('treats a valid zero dividend as data and updates linked Income', async () => {
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 100, frequency: 'yearly' },
        },
      ],
    })

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ netDividends: '0' }),
      () => 10_000,
    )

    expect(result.status).toBe('success')
    expect(writes.find((write) => write.path.endsWith('dividends-a')).data.calculation.amount).toBe(0)
  })

  it('keeps the monthly distribution of a linked dividend across amount changes, even through zero', async () => {
    const weights = Object.fromEntries(
      [
        'january', 'february', 'march', 'april', 'may', 'june',
        'july', 'august', 'september', 'october', 'november', 'december',
      ].map((month) => [month, month === 'march' ? 100 : month === 'june' ? 300 : 0]),
    )
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: {
            mode: 'recurring',
            amount: 400,
            frequency: 'yearly',
            distribution: 'irregular',
            monthlyWeights: weights,
          },
        },
      ],
    })

    await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ netDividends: '0' }),
      () => 10_000,
    )

    expect(writes.find((write) => write.path.endsWith('dividends-a')).data.calculation).toEqual({
      mode: 'recurring',
      amount: 0,
      frequency: 'yearly',
      distribution: 'irregular',
      monthlyWeights: weights,
    })
  })

  it('preserves the last valid holding field when one formula fails', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
    })
    const portfolioBody = portfolioCsv().replace('"21,9"', '"#DIV/0!"')

    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ portfolioBody }),
      () => 10_000,
    )

    expect(result.status).toBe('partial')
    expect(result.holdings[0].priceLocal).toBe(21.9)
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ ticker: 'IBE.MC', field: 'priceLocal', code: 'formula_error' }),
    )
  })

  it('does not rebuild Income when dividends change without a linked Income', async () => {
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
    })
    const result = await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ netDividends: '120' }),
      () => 10_000,
    )
    expect(result.financialSections).toEqual([])
    expect(writes.some(({ path }) => path.includes('/financialYears/'))).toBe(false)
  })

  it('no longer interprets legacy projection flags and drops them on a real sync', async () => {
    const portfolio = canonicalPortfolio({
      refreshAfter: 20_000,
      sync: { financialProjectionDirty: true, pendingSections: ['assets'] },
    })
    const { firestore, writes, records } = createFirestore({ portfolio, currentValue: 1000 })
    const input = { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a' }

    // A fresh cache is served as such: the flag no longer forces a financial re-projection.
    const cached = await syncInvestmentPortfolio(firestore, input, sheetFetch(), () => 10_000)
    expect(cached.cacheStatus).toBe('fresh')
    expect(writes.some(({ path }) => path.includes('/financialYears/'))).toBe(false)

    const forced = await syncInvestmentPortfolio(
      firestore,
      { ...input, force: true },
      sheetFetch(),
      () => 10_000,
    )
    expect(forced.financialSections).not.toContain('income')
    const sync = records['workspaces/workspace-a/modelAssets/investment-a'].detail.portfolio.sync
    expect(sync).not.toHaveProperty('financialProjectionDirty')
    expect(sync).not.toHaveProperty('pendingSections')
  })

  it('updates the source documents and the open month together, never other months', async () => {
    const future = { months: { '12': { assets: { categories: {} } } } }
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
      financialYear: { year: 2026, schemaVersion: 2, months: future.months },
    })

    await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ portfolioValue: '2.000,00' }),
      () => 10_000,
    )

    const year = openMonthWrite(writes).data
    expect(monthValue(writes, 'assets')).toBe(2000)
    if (madridToday().slice(5, 7) !== '12') expect(year.months['12']).toBe(future.months['12'])
    expect(writes.findIndex(({ path }) => path.endsWith('/modelAssets/investment-a'))).toBeLessThan(
      writes.findIndex(({ path }) => path.includes('/financialYears/')),
    )
  })

  it('stores neither the source nor the month when the open month cannot be computed', async () => {
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
      failingReads: ['/modelConfig/assets'],
    })

    await expect(
      syncInvestmentPortfolio(
        firestore,
        { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
        sheetFetch({ portfolioValue: '2.000,00' }),
        () => 10_000,
      ),
    ).rejects.toThrow('open month unavailable')

    expect(writes.some(({ data }) => data?.currentValue === 2000)).toBe(false)
    expect(writes.some(({ data }) => data?.['detail.portfolio'])).toBe(false)
    expect(writes.some(({ path }) => path.includes('/financialYears/'))).toBe(false)
  })

  it('discards a response when linked dividend Income changes during the external fetch', async () => {
    const { firestore, records, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 90, frequency: 'yearly' },
        },
      ],
    })
    const fetchSheet = sheetFetch({ portfolioValue: '2.000,00', netDividends: '120' })
    let incomeChanged = false
    const fetchWhileIncomeChanges = vi.fn(async (...arguments_) => {
      if (!incomeChanged) {
        incomeChanged = true
        records['workspaces/workspace-a/modelIncome/dividends-a'] = {
          ...records['workspaces/workspace-a/modelIncome/dividends-a'],
          calculation: { mode: 'recurring', amount: 95, frequency: 'yearly' },
        }
      }
      return fetchSheet(...arguments_)
    })

    await expect(
      syncInvestmentPortfolio(
        firestore,
        { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
        fetchWhileIncomeChanges,
        () => 10_000,
      ),
    ).rejects.toThrow('Linked dividend income changed')

    expect(records['workspaces/workspace-a/modelIncome/dividends-a'].calculation.amount).toBe(95)
    expect(writes.some(({ data }) => data?.currentValue === 2000)).toBe(false)
  })


  it('never syncs a dividend income whose link asked for a manual amount', async () => {
    const { firestore, writes, records } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: false,
          calculation: { mode: 'recurring', amount: 90, frequency: 'yearly' },
        },
      ],
    })

    await syncInvestmentPortfolio(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
      sheetFetch({ netDividends: '120' }),
      () => 10_000,
    )

    expect(writes.some(({ path }) => path.includes('/modelIncome/'))).toBe(false)
    expect(records['workspaces/workspace-a/modelIncome/dividends-a'].calculation.amount).toBe(90)
  })

  it('keeps relationship, amount, distribution and reinvestment when the Sheet is disconnected and reconnected', async () => {
    const calculation = {
      mode: 'recurring',
      amount: 240,
      frequency: 'yearly',
      distribution: 'irregular',
      monthlyWeights: { march: 100, september: 140 },
    }
    const { firestore, records } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          disposablePercentage: 60,
          calculation,
        },
      ],
    })
    const incomePath = 'workspaces/workspace-a/modelIncome/dividends-a'

    await updateInvestmentPortfolio(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      assetId: 'investment-a',
      spreadsheetUrl: null,
    })
    expect(records[incomePath]).toMatchObject({
      portfolioAssetId: 'investment-a',
      portfolioIncomeSync: false,
      disposablePercentage: 60,
      calculation,
    })

    // Connecting a Sheet again never switches the sync back on by itself.
    await updateInvestmentPortfolio(
      firestore,
      {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        assetId: 'investment-a',
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet_123/edit',
      },
      sheetFetch({ netDividends: '500' }),
      () => 10_000,
    )
    expect(records[incomePath]).toMatchObject({ portfolioIncomeSync: false, calculation })
  })

  it('refuses to disconnect a Sheet when the workspace starts deleting during the transaction', async () => {
    const { firestore, records, writes } = createFirestore({
      portfolio: canonicalPortfolio(),
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 100, frequency: 'yearly' },
        },
      ],
    })
    firestore.beforeNextTransaction(() => {
      records['workspaces/workspace-a'].deletionPendingAt = '2026-12-12T00:00:00.000Z'
    })

    await expect(
      updateInvestmentPortfolio(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        assetId: 'investment-a',
        spreadsheetUrl: null,
      }),
    ).rejects.toThrow('Workspace membership is required')
    expect(writes).toEqual([])
  })

  it('disconnects the Sheet and preserves linked Income as a manual value', async () => {
    const { firestore, writes } = createFirestore({
      portfolio: canonicalPortfolio(),
      linkedIncome: [
        {
          id: 'dividends-a',
          categoryId: 'investments',
          subcategoryId: 'dividends',
          portfolioAssetId: 'investment-a',
          portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 100, frequency: 'yearly' },
        },
      ],
    })

    await expect(
      updateInvestmentPortfolio(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        assetId: 'investment-a',
        spreadsheetUrl: null,
      }),
    ).resolves.toEqual({ portfolio: null })

    expect(writes).toContainEqual(
      expect.objectContaining({
        path: 'workspaces/workspace-a/modelIncome/dividends-a',
        data: expect.objectContaining({ portfolioIncomeSync: false }),
      }),
    )
    const incomeWrite = writes.find((write) => write.path.endsWith('dividends-a')).data
    expect(incomeWrite).not.toHaveProperty('portfolioAssetId')
    expect(incomeWrite).not.toHaveProperty('calculation')
  })

  it('rejects non-members and non-investment assets', async () => {
    const nonMember = createFirestore({ memberIds: ['other'] })
    await expect(
      updateInvestmentPortfolio(nonMember.firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        assetId: 'investment-a',
        spreadsheetUrl: null,
      }),
    ).rejects.toThrow('Workspace membership is required')

    const cashAsset = createFirestore({ categoryId: 'cash' })
    await expect(
      updateInvestmentPortfolio(cashAsset.firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        assetId: 'investment-a',
        spreadsheetUrl: null,
      }),
    ).rejects.toThrow('Investment not found')
  })

  it('synchronizes connected portfolios when a workspace is opened', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 999_999 }),
      currentValue: 1000,
    })
    const fetchSpreadsheet = sheetFetch({ portfolioValue: '1.250,00' })

    const result = await syncWorkspaceInvestmentPortfolios(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', force: true },
      fetchSpreadsheet,
      () => 10_000,
    )

    expect(result.failures).toEqual([])
    expect(result.results).toEqual([
      expect.objectContaining({ assetId: 'investment-a', currentValue: 1250 }),
    ])
    expect(fetchSpreadsheet).toHaveBeenCalled()
  })

  it('reuses fresh connected portfolio caches during automatic workspace synchronization', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 999_999 }),
      currentValue: 1000,
    })
    const fetchSpreadsheet = sheetFetch({ portfolioValue: '1.250,00' })

    const result = await syncWorkspaceInvestmentPortfolios(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a' },
      fetchSpreadsheet,
      () => 10_000,
    )

    expect(result.failures).toEqual([])
    expect(result.results).toEqual([
      expect.objectContaining({
        assetId: 'investment-a',
        cacheStatus: 'fresh',
        currentValue: 1000,
      }),
    ])
    expect(fetchSpreadsheet).not.toHaveBeenCalled()
  })

  it('skips every automatic portfolio sync while the workspace is Free', async () => {
    const { firestore } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      entitlement: {
        tier: 'free',
        expiresAt: null,
        lastProEndedAt: '2026-11-20T00:00:00.000Z',
      },
    })
    const fetchSpreadsheet = sheetFetch()

    const result = await syncWorkspaceInvestmentPortfolios(
      firestore,
      { workspaceId: 'workspace-a', userId: 'member-a', force: true },
      fetchSpreadsheet,
    )

    expect(result).toEqual({ results: [], failures: [], status: 'paused' })
    expect(fetchSpreadsheet).not.toHaveBeenCalled()
  })

  it('discards a response when Pro expires while Google Sheets is being read', async () => {
    const { firestore, records, writes } = createFirestore({
      portfolio: canonicalPortfolio({ refreshAfter: 0 }),
      currentValue: 1000,
    })
    const regularFetch = sheetFetch({ portfolioValue: '2.000,00' })
    const expiringFetch = async (url, options) => {
      records['workspaces/workspace-a'].entitlement = {
        tier: 'free',
        expiresAt: null,
        lastProEndedAt: '2026-11-28T12:00:00.000Z',
      }
      return regularFetch(url, options)
    }

    await expect(
      syncInvestmentPortfolio(
        firestore,
        { workspaceId: 'workspace-a', userId: 'member-a', assetId: 'investment-a', force: true },
        expiringFetch,
        undefined,
        () => Date.parse('2026-11-28T12:01:00.000Z'),
      ),
    ).rejects.toThrow('Worthward Pro is required')
    expect(writes.some(({ data }) => data?.currentValue === 2000)).toBe(false)
  })

  it('fails a required workspace synchronization when Google cannot be read', async () => {
    const { firestore } = createFirestore({ portfolio: canonicalPortfolio() })

    await expect(
      syncWorkspaceInvestmentPortfolios(
        firestore,
        { workspaceId: 'workspace-a', throwOnError: true },
        async () => ({ ok: false, status: 503 }),
      ),
    ).rejects.toThrow('Portfolio tab returned HTTP 503')
  })
})

function openMonthWrite(writes) {
  return writes.find(({ path }) => path.includes('/financialYears/'))
}

function monthValue(writes, section) {
  const year = openMonthWrite(writes).data
  const month = madridToday().slice(5, 7)
  return financialYearMonthValue(year, month, section)
}

function canonicalPortfolio({
  refreshAfter = 20_000,
  sync = {},
} = {}) {
  return {
    schemaVersion: 5,
    source: 'google_sheets',
    spreadsheetId: 'sheet_123',
    spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet_123/edit',
    summary: {
      baseCurrency: 'EUR',
      portfolioName: 'Main portfolio',
      netContributions: 900,
      totalPortfolioValue: 1000,
      totalDividendsReceived: 125,
      averageTaxPercent: 20,
      annualDividendIncome: 100,
    },
    cache: {
      schemaVersion: 5,
      holdings: normalizedHoldings(),
      dividends: normalizedDividends(),
      deposits: normalizedDeposits(),
      lastCheckedAt: 1_000,
      dataUpdatedAt: 1_000,
      refreshAfter,
    },
    sync,
  }
}

function normalizedHoldings() {
  return [
    {
      id: 'portfolio-0',
      ticker: 'IBE.MC',
      country: 'ES',
      sector: 'Utilities',
      industry: 'Diversified Utilities',
      currency: 'EUR',
      shares: 1000,
      avgCostLocal: null,
      priceLocal: 21.9,
      dayChangePercent: 0.74,
      returnPercent: null,
      dividendYieldPercent: 2.51,
      marketValueBase: 21900,
      portfolioWeightPercent: 81.52,
      annualDividendBase: 550,
      incomeWeightPercent: 82.89,
    },
  ]
}

function normalizedDividends() {
  return [
    {
      id: 'dividend-0',
      date: '2014-12-19',
      ticker: 'ENG.MC',
      grossLocal: 26,
      currency: 'EUR',
      fxToBase: 1,
      grossBase: 26,
    },
  ]
}

function sheetFetch({
  portfolioValue = '1.000,00',
  grossDividends = '125,00',
  netDividends = '100,00',
  portfolioBody = null,
} = {}) {
  return vi.fn(async (url) => ({
    ok: true,
    text: async () =>
      url.searchParams.get('sheet') === 'Summary'
        ? summaryCsv('EUR', portfolioValue, grossDividends, netDividends)
        : url.searchParams.get('sheet') === 'Dividends'
          ? dividendsCsv()
          : url.searchParams.get('sheet') === 'Deposits'
            ? depositsCsv()
            : portfolioBody || portfolioCsv(),
  }))
}

function sheetResponse(url) {
  const sheet = url.searchParams.get('sheet')
  return sheet === 'Summary' ?
    summaryCsv('EUR', '1.000', '125', '100') :
    sheet === 'Dividends' ?
      dividendsCsv() :
      sheet === 'Deposits' ?
        depositsCsv() :
        portfolioCsv()
}

function depositsCsv() {
  return [
    ['Date', 'Type', 'Amount \n(base currency)'],
    ['01/01/2026', 'Deposit', '1.000,00'],
  ]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')
}

function normalizedDeposits() {
  return [{ id: 'deposit-0', date: '2026-01-01', type: 'deposit', amountBase: 1000 }]
}

function dividendsCsv() {
  return [
    ['Date', 'Ticker', 'Gross (local)', 'Currency', 'FX to base', 'Gross (base)'],
    ['19/12/2014', 'ENG.MC', '26,0', 'EUR', '1,00', '26,0'],
  ]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')
}

function portfolioCsv() {
  return [
    [
      'Ticker',
      'Country',
      'Sector',
      'Industry',
      'Currency',
      'Shares',
      'Price (local)',
      'Day Change %',
      'Dividend yield (local)',
      'Market value (base)',
      'Portfolio %',
      'Annual dividend (base)',
      'Income %',
    ],
    [
      'IBE.MC',
      'ES',
      'Utilities',
      'Diversified Utilities',
      'EUR',
      '1000',
      '21,9',
      '0,74%',
      '2,51%',
      '21900',
      '81,52%',
      '550,00',
      '82,89%',
    ],
  ]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')
}

function summaryCsv(currency, portfolioValue, grossDividends, netDividends) {
  return [
    ['Base currency', currency],
    ['Portfolio name', 'Main portfolio'],
    ['Net contributions', '900'],
    ['Total Portofolio Value', portfolioValue],
    ['Total dividends received', grossDividends],
    ['Average % of taxes', '20%'],
    ['Net dividends received', netDividends],
  ]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`
}

function createFirestore({
  portfolio,
  currentValue = 0,
  memberIds = ['member-a'],
  categoryId = 'investment',
  linkedIncome = [],
  entitlement = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' },
  financialYear = null,
  configs = {
    assets: { categories: { investment: { enabled: true } } },
    income: { categories: { investments: { enabled: true } } },
  },
  failingReads = [],
} = {}) {
  const writes = []
  let transactionHook = null
  const records = {
    'workspaces/workspace-a': { memberIds, entitlement },
    'workspaces/workspace-a/modelAssets/investment-a': {
      categoryId,
      subcategoryId: 'stocks',
      itemName: 'Portfolio',
      notes: '',
      ownership: { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] },
      valueSource: 'model',
      currentValue,
      detail: { notes: 'preserved', ...(portfolio ? { portfolio } : {}) },
    },
  }
  linkedIncome.forEach((income) => {
    records[`workspaces/workspace-a/modelIncome/${income.id}`] = {
      itemName: 'Dividends',
      notes: '',
      ownership: { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] },
      ...income,
    }
  })
  for (const [section, config] of Object.entries(configs)) {
    records[`workspaces/workspace-a/modelConfig/${section}`] = config
  }
  if (financialYear) records['workspaces/workspace-a/financialYears/2026'] = financialYear

  function reference(path) {
    return {
      path,
      async get() {
        if (failingReads.some((fragment) => path.includes(fragment))) {
          throw new Error('open month unavailable')
        }
        if (path.split('/').length % 2 === 1) {
          const prefix = `${path}/`
          return {
            docs: Object.entries(records)
              .filter(
                ([recordPath]) =>
                  recordPath.startsWith(prefix) && !recordPath.slice(prefix.length).includes('/'),
              )
              .map(([recordPath, data]) => ({
                id: recordPath.slice(prefix.length),
                data: () => data,
                ref: reference(recordPath),
              })),
          }
        }
        const data = records[path]
        return { exists: Boolean(data), data: () => data }
      },
      async set(data) {
        writes.push({ path, data })
        records[path] = data
      },
      async update(data) {
        writes.push({ path, data })
        records[path] = applyUpdate(records[path] || {}, data)
      },
      where(field, operator, value) {
        return {
          path: `${path}?${field}${operator}${value}`,
          async get() {
            const prefix = `${path}/`
            return {
              docs: Object.entries(records)
                .filter(
                  ([recordPath, data]) =>
                    recordPath.startsWith(prefix) &&
                    !recordPath.slice(prefix.length).includes('/') &&
                    data?.[field] === value,
                )
                .map(([recordPath, data]) => ({
                  id: recordPath.slice(prefix.length),
                  data: () => data,
                  ref: reference(recordPath),
                })),
            }
          },
        }
      },
      doc(id) {
        return reference(`${path}/${id}`)
      },
      collection(name) {
        return reference(`${path}/${name}`)
      },
    }
  }

  const firestore = {
    collection(name) {
      return reference(name)
    },
    batch() {
      const operations = []
      return {
        update(target, data) {
          operations.push({ target, data })
        },
        async commit() {
          for (const { target, data } of operations) await target.update(data)
        },
      }
    },
    async runTransaction(callback) {
      const hook = transactionHook
      transactionHook = null
      await hook?.()
      return callback({
        get: (target) => target.get(),
        update: (target, data) => target.update(data),
        set: (target, data) => target.set(data),
      })
    },
    beforeNextTransaction(callback) {
      transactionHook = callback
    },
  }
  return { firestore, records, writes }
}

function applyUpdate(record, changes) {
  const next = { ...record }
  for (const [field, value] of Object.entries(changes)) {
    const path = field.split('.')
    let target = next
    while (path.length > 1) {
      const segment = path.shift()
      target[segment] = { ...(target[segment] || {}) }
      target = target[segment]
    }
    target[path[0]] = value
  }
  return next
}
