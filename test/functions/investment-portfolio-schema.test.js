import { describe, expect, it } from 'vitest'
import {
  normalizeDeposits,
  normalizeDividends,
  normalizeHoldings,
  normalizeInvestmentPortfolio,
  normalizeSummary,
  parseCsv,
  parseLocalizedNumber,
} from '../../functions/features/investment-portfolios/schema.js'

describe('Google Sheets investment portfolio schema', () => {
  it('parses CSV quotes, commas, line breaks and empty cells', () => {
    expect(parseCsv('Name,Notes,Value\r\nFund,"A ""quoted""\nvalue",""')).toEqual([
      ['Name', 'Notes', 'Value'],
      ['Fund', 'A "quoted"\nvalue', ''],
    ])
  })

  it('normalizes localized Summary values', () => {
    expect(
      normalizeSummary([
        ['Base currency', 'EUR'],
        ['Portfolio name', '  Long-term  '],
        ['Net contributions', '-1.250,50 €'],
        ['Total Portofolio Value', '27.693,16 €'],
        ['Total dividends received', '800,00 €'],
        ['Average % of taxes', '20%'],
        ['Net dividends received', '682,47 €'],
      ]),
    ).toEqual({
      baseCurrency: 'EUR',
      portfolioName: 'Long-term',
      netContributions: -1250.5,
      totalPortfolioValue: 27693.16,
      totalDividendsReceived: 800,
      averageTaxPercent: 20,
      annualDividendIncome: 682.47,
    })
  })

  it('validates the Summary percentage and keeps the name optional', () => {
    const rows = (tax, name = '') => [
      ['Base currency', 'EUR'],
      ['Portfolio name', name],
      ['Net contributions', '0'],
      ['Total Portfolio Value', '100'],
      ['Total dividends received', '5'],
      ['Average % of taxes', tax],
      ['Net dividends received', '4'],
    ]
    expect(normalizeSummary(rows('0'))).toMatchObject({ averageTaxPercent: 0, portfolioName: null })
    expect(normalizeSummary(rows('100'))).toMatchObject({ averageTaxPercent: 100 })
    expect(() => normalizeSummary(rows('101'))).toThrow('average tax percent')
    expect(() => normalizeSummary(rows('-1'))).toThrow('invalid Summary')
    expect(
      normalizeSummary(rows('150'), { allowPartial: true }).warnings,
    ).toEqual([{ scope: 'summary', field: 'averageTaxPercent', code: 'invalid_value' }])
  })

  it('reads the Summary independently of row order and both value label spellings', () => {
    const rows = [
      ['Net dividends received', '4'],
      ['Average % of taxes', '20%'],
      ['Total Portfolio Value', '100'],
      ['Total dividends received', '5'],
      ['Net contributions', '0'],
      ['Portfolio name', 'Mine'],
      ['Base currency', 'USD'],
    ]
    expect(normalizeSummary(rows)).toEqual({
      baseCurrency: 'USD',
      portfolioName: 'Mine',
      netContributions: 0,
      totalPortfolioValue: 100,
      totalDividendsReceived: 5,
      averageTaxPercent: 20,
      annualDividendIncome: 4,
    })
  })

  it('does not let a blank value override the same label read by another query', () => {
    const summary = normalizeSummary([
      ['Base currency', ''],
      ['Portfolio name', ''],
      ['Net contributions', '10'],
      ['Total Portofolio Value', '100'],
      ['Total dividends received', '5'],
      ['Average % of taxes', '20%'],
      ['Net dividends received', '4'],
      ['Base currency', 'EUR'],
      ['Portfolio name', 'My portfolio'],
    ])
    expect(summary).toMatchObject({ baseCurrency: 'EUR', portfolioName: 'My portfolio' })
  })

  it('treats an unknown Net contributions as null, never as zero', () => {
    const { summary, warnings } = normalizeSummary(
      [
        ['Base currency', 'EUR'],
        ['Net contributions', '#REF!'],
        ['Total Portfolio Value', '100'],
      ],
      { allowPartial: true },
    )
    expect(summary.netContributions).toBeNull()
    expect(warnings).toContainEqual({
      scope: 'summary',
      field: 'netContributions',
      code: 'formula_error',
    })
  })

  it('reads the redesigned Portfolio headers, FIFO cost, fractional shares and GBX', () => {
    const headers = [
      'DividnedData Ticker', 'Name', 'Country', 'Sector', 'Industry', 'Currency', 'Shares',
      'Price (local)', 'Day Change %', 'Avg buy cost / share (local)',
      'Avg FIFO cost / share (local)', 'Return %', 'Dividend (local)', 'Dividend yield (local)',
      'FX to base', 'Market value (base)', 'Portfolio %', 'Annual dividend (base)', 'Income %',
    ]
    const { holdings, warnings } = normalizeHoldings(
      [
        headers,
        [
          'VOD.L', 'Vodafone', 'GB', 'Telecom', 'Telecom Services', 'GBX', '0,1250', '72,5',
          '-0,74%', '80,00', '70,00', '3,57%', '3,0', '4,14%', '0,0117', '1.234,56', '12,5%',
          '51,10', '8,3%',
        ],
      ],
      { collectWarnings: true },
    )
    expect(warnings).toEqual([])
    expect(holdings[0]).toMatchObject({
      ticker: 'VOD.L',
      currency: 'GBX',
      shares: 0.125,
      priceLocal: 72.5,
      avgCostLocal: 70,
      returnPercent: 3.57,
      dayChangePercent: -0.74,
      dividendYieldPercent: 4.14,
      marketValueBase: 1234.56,
      annualDividendBase: 51.1,
    })
  })

  it('parses ambiguous and accounting numbers without altering supported formats', () => {
    expect(parseLocalizedNumber('0,125')).toBe(0.125)
    expect(parseLocalizedNumber('0.125')).toBe(0.125)
    expect(parseLocalizedNumber('-0,125%')).toBe(-0.125)
    expect(parseLocalizedNumber('(12,50)')).toBe(-12.5)
    expect(parseLocalizedNumber('(1.000,00 €)')).toBe(-1000)
    expect(parseLocalizedNumber('1.234')).toBe(1234)
    expect(parseLocalizedNumber('1.234,5')).toBe(1234.5)
    expect(parseLocalizedNumber('1,234.50')).toBe(1234.5)
    expect(parseLocalizedNumber('0,00 €')).toBe(0)
    expect(parseLocalizedNumber('')).toBeNull()
  })

  it('reads Dividends with headers in row 1 and reports source rows from row 2', () => {
    const headers = ['Date', 'Ticker', 'Gross (local)', 'Currency', 'FX to base', 'Gross (base)']
    const { dividends, warnings } = normalizeDividends(
      [
        headers,
        ['19/12/2014', 'ENG.MC', '26,0', 'EUR', '1,00', '26,0'],
        ['31/02/2020', 'ENG.MC', '1', 'EUR', '1', '1'],
        ['', '', '', '', '', ''],
        ['01/01/2021', 'IBE.MC', '1', 'EUR', '1', '#N/A'],
      ],
      { collectWarnings: true },
    )
    expect(dividends).toEqual([
      {
        id: 'dividend-0', date: '2014-12-19', ticker: 'ENG.MC', grossLocal: 26,
        currency: 'EUR', fxToBase: 1, grossBase: 26,
      },
    ])
    expect(warnings).toEqual([
      { scope: 'dividend', row: 3, field: 'date', code: 'invalid_value' },
      { scope: 'dividend', row: 5, field: 'grossBase', code: 'formula_error' },
    ])
    expect(normalizeDividends([headers], { collectWarnings: true })).toEqual({
      dividends: [],
      warnings: [],
    })
  })

  describe('Deposits', () => {
    const headers = ['Date', 'Type', 'Amount \n(base currency)']

    it('normalizes deposits and withdrawals, ignoring blank rows and keeping duplicates', () => {
      const { deposits, warnings } = normalizeDeposits(
        [
          headers,
          ['01/01/2026', 'Deposit', '10.000,00'],
          ['', '', ''],
          ['01/01/2026', ' DEPOSIT ', '10.000,00'],
          ['2026-12-01', 'withdrawal', '-1.000,00 €'],
          ['02/12/2026', 'Withdrawal', '(500,00)'],
        ],
        { collectWarnings: true },
      )
      expect(warnings).toEqual([])
      expect(deposits).toEqual([
        { id: 'deposit-0', date: '2026-01-01', type: 'deposit', amountBase: 10000 },
        { id: 'deposit-2', date: '2026-01-01', type: 'deposit', amountBase: 10000 },
        { id: 'deposit-3', date: '2026-12-01', type: 'withdrawal', amountBase: -1000 },
        { id: 'deposit-4', date: '2026-12-02', type: 'withdrawal', amountBase: -500 },
      ])
    })

    it('warns about invalid rows without correcting signs', () => {
      const { deposits, warnings } = normalizeDeposits(
        [
          headers,
          ['31/02/2026', 'Deposit', '100'],
          ['01/01/2026', 'Transfer', '100'],
          ['01/01/2026', 'Deposit', 'abc'],
          ['01/01/2026', 'Deposit', '-100'],
          ['01/01/2026', 'Withdrawal', '100'],
          ['01/01/2026', 'Deposit', '0'],
          ['01/01/2026', 'Deposit', '#REF!'],
        ],
        { collectWarnings: true },
      )
      expect(deposits).toEqual([])
      expect(warnings).toEqual([
        { scope: 'deposit', row: 2, field: 'date', code: 'invalid_value' },
        { scope: 'deposit', row: 3, field: 'type', code: 'invalid_value' },
        { scope: 'deposit', row: 4, field: 'amountBase', code: 'invalid_value' },
        { scope: 'deposit', row: 5, field: 'amountBase', code: 'inconsistent_sign' },
        { scope: 'deposit', row: 6, field: 'amountBase', code: 'inconsistent_sign' },
        { scope: 'deposit', row: 7, field: 'amountBase', code: 'inconsistent_sign' },
        { scope: 'deposit', row: 8, field: 'amountBase', code: 'formula_error' },
      ])
    })

    it('accepts an empty sheet and rejects a missing column', () => {
      expect(normalizeDeposits([headers], { collectWarnings: true })).toEqual({
        deposits: [],
        warnings: [],
      })
      expect(normalizeDeposits([], { collectWarnings: true }).deposits).toEqual([])
      expect(() => normalizeDeposits([['Date', 'Type']])).toThrow('Deposits is missing columns')
    })
  })

  it('supports the localized number formats used by the template', () => {
    expect(parseLocalizedNumber('27.693,16 €')).toBe(27693.16)
    expect(parseLocalizedNumber('27,693.16 USD')).toBe(27693.16)
    expect(parseLocalizedNumber('1.000')).toBe(1000)
    expect(parseLocalizedNumber('-0,74%')).toBe(-0.74)
    expect(parseLocalizedNumber('#DIV/0!')).toBeNull()
    expect(parseLocalizedNumber('#N/A')).toBeNull()
    expect(parseLocalizedNumber('0')).toBe(0)
  })

  it('keeps valid portfolio data when optional dividend formulas fail', () => {
    const result = normalizeInvestmentPortfolio(
      [
        portfolioHeaders(),
        [
          'IBE.MC',
          'ES',
          'Utilities',
          'Diversified Utilities',
          'EUR',
          '1000',
          '21,9',
          '#N/A',
          '#DIV/0!',
          '21900',
          '100',
          '#REF!',
          '#ERROR!',
        ],
      ],
      [
        ['Base currency', 'EUR'],
        ['Portfolio name', 'Main'],
        ['Net contributions', '20.000'],
        ['Total Portofolio Value', '21.900'],
        ['Total dividends received', '#N/A'],
        ['Average % of taxes', '19%'],
        ['Net dividends received', '#DIV/0!'],
      ],
    )

    expect(result.summary).toEqual({
      baseCurrency: 'EUR',
      portfolioName: 'Main',
      netContributions: 20000,
      totalPortfolioValue: 21900,
      totalDividendsReceived: null,
      averageTaxPercent: 19,
      annualDividendIncome: null,
    })
    expect(result.holdings[0]).toMatchObject({
      ticker: 'IBE.MC',
      priceLocal: 21.9,
      marketValueBase: 21900,
      dayChangePercent: null,
      dividendYieldPercent: null,
      annualDividendBase: null,
    })
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: 'summary', field: 'annualDividendIncome' }),
        expect.objectContaining({ scope: 'holding', field: 'dividendYieldPercent' }),
      ]),
    )
  })

  it('maps Portfolio columns into typed canonical holdings', () => {
    const holdings = normalizeHoldings([
      portfolioHeaders(),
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
        '550',
        '82,89%',
      ],
    ])
    expect(holdings).toEqual([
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
    ])
  })

  it('reads the optional average cost and return columns by header', () => {
    const [holding] = normalizeHoldings([
      [
        'Ticker',
        'Country',
        'Currency',
        'Shares',
        'Avg FIFO cost / share (local)',
        'Price Local',
        'Day Change %',
        'Return %',
        'Dividend Yield Local',
        'Market Value Base',
        'Portfolio %',
        'Annual Dividend Base',
        'Income %',
      ],
      ['IBE.MC', 'ES', 'EUR', '10', '18,5', '21,9', '0,74%', '18,38%', '2,5%', '219', '1%', '5', '1%'],
    ])
    expect(holding).toMatchObject({ avgCostLocal: 18.5, priceLocal: 21.9, returnPercent: 18.38 })
  })

  it('normalizes dividend rows whose headers start on row 3', () => {
    expect(
      normalizeDividends([
        ['Date', 'Ticker', 'Gross (local)', 'Currency', 'FX to base', 'Gross (base)'],
        ['19/12/2014', 'ENG.MC', '26,0', 'EUR', '1,00', '26,0'],
        ['9/01/2015', 'PM', '30,0', 'USD', '0,90', '27,0'],
      ]),
    ).toEqual([
      {
        id: 'dividend-0',
        date: '2014-12-19',
        ticker: 'ENG.MC',
        grossLocal: 26,
        currency: 'EUR',
        fxToBase: 1,
        grossBase: 26,
      },
      {
        id: 'dividend-1',
        date: '2015-01-09',
        ticker: 'PM',
        grossLocal: 30,
        currency: 'USD',
        fxToBase: 0.9,
        grossBase: 27,
      },
    ])
  })

  it('keeps older portfolio templates compatible when classifications are absent', () => {
    const holdings = normalizeHoldings([
      [
        'Ticker',
        'Country',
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
      ['ETF', 'IE', 'EUR', '1', '10', '0', '0', '10', '100', '0', '0'],
    ])

    expect(holdings[0]).toMatchObject({ sector: '', industry: '' })
  })

  it('rejects incomplete templates instead of using fallback indexes', () => {
    expect(() => normalizeHoldings([['Ticker', 'Country'], ['IBE.MC', 'ES']])).toThrow(
      'Portfolio is missing columns',
    )
    expect(() => normalizeSummary([['Base currency', 'EUR']])).toThrow('invalid Summary')
  })
})

function portfolioHeaders() {
  return [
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
  ]
}
