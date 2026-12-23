/**
 * Canonical parser and validator for the supported Google Sheets portfolio schema. It normalizes summary fields, holdings, localized numbers, and import warnings.
 */
import { roundMoneyOrZero } from '../../shared/core/money.js'

// Canonical contract for parsing and validating the linked Google Sheets portfolio.
const PORTFOLIO_SCHEMA = {
  version: 5,
  sheets: {
    portfolio: 'Portfolio',
    summary: 'Summary',
    dividends: 'Dividends',
    deposits: 'Deposits',
  },
  summary: {
    baseCurrency: ['base currency', 'currency'],
    portfolioName: ['portfolio name'],
    netContributions: ['net contributions'],
    totalPortfolioValue: [
      'portfolio value',
      'total portfolio value',
      'total portofolio value',
    ],
    totalDividendsReceived: ['dividends received', 'total dividends received'],
    averageTaxPercent: ['average of taxes', 'average tax', 'average taxes'],
    annualDividendIncome: ['net dividends received'],
  },
  holdings: [
    { name: 'ticker', aliases: ['ticker'], type: 'text' },
    { name: 'country', aliases: ['country'], type: 'text' },
    { name: 'sector', aliases: ['sector'], type: 'text', required: false },
    { name: 'industry', aliases: ['industry'], type: 'text', required: false },
    { name: 'currency', aliases: ['currency'], type: 'text' },
    { name: 'shares', aliases: ['shares'], type: 'number' },
    {
      name: 'avgCostLocal',
      aliases: ['avg fifo cost share local'],
      type: 'number',
      required: false,
    },
    { name: 'priceLocal', aliases: ['price local'], type: 'number' },
    {
      name: 'dayChangePercent',
      aliases: ['day change', 'day change percent'],
      type: 'number',
    },
    { name: 'returnPercent', aliases: ['return'], type: 'number', required: false },
    {
      name: 'dividendYieldPercent',
      aliases: ['dividend yield local', 'dividend yield'],
      type: 'number',
    },
    { name: 'marketValueBase', aliases: ['market value base'], type: 'number' },
    {
      name: 'portfolioWeightPercent',
      aliases: ['portfolio percent', 'portfolio'],
      type: 'number',
    },
    {
      name: 'annualDividendBase',
      aliases: ['annual dividend base', 'annual dividend'],
      type: 'number',
    },
    {
      name: 'incomeWeightPercent',
      aliases: ['income percent', 'income'],
      type: 'number',
    },
  ],
  dividends: [
    { name: 'date', aliases: ['date'], type: 'date' },
    { name: 'ticker', aliases: ['ticker'], type: 'text' },
    { name: 'grossLocal', aliases: ['gross local'], type: 'number' },
    { name: 'currency', aliases: ['currency'], type: 'text' },
    { name: 'fxToBase', aliases: ['fx to base'], type: 'number' },
    { name: 'grossBase', aliases: ['gross base'], type: 'number' },
  ],
  deposits: [
    { name: 'date', aliases: ['date'], type: 'date' },
    { name: 'type', aliases: ['type'], type: 'text' },
    { name: 'amountBase', aliases: ['amount base currency', 'amount base', 'amount'], type: 'number' },
  ],
}

/**
 * Combines portfolio and summary sheets into the canonical imported model.
 */
function normalizeInvestmentPortfolio(
  portfolioRows,
  summaryRows,
  dividendRows = [],
  depositRows = [],
) {
  const normalizedSummary = normalizeSummary(summaryRows, { allowPartial: true })
  const normalizedHoldings = normalizeHoldings(portfolioRows, { collectWarnings: true })
  const normalizedDividends = normalizeDividends(dividendRows, { collectWarnings: true })
  const normalizedDeposits = normalizeDeposits(depositRows, { collectWarnings: true })
  return {
    schemaVersion: PORTFOLIO_SCHEMA.version,
    summary: normalizedSummary.summary,
    holdings: normalizedHoldings.holdings,
    dividends: normalizedDividends.dividends,
    deposits: normalizedDeposits.deposits,
    warnings: [
      ...normalizedSummary.warnings,
      ...normalizedHoldings.warnings,
      ...normalizedDividends.warnings,
      ...normalizedDeposits.warnings,
    ],
  }
}

/**
 * Maps the Dividends table into canonical historical payments. The supplied rows must start at
 * row 1, where the template stores its headers.
 */
function normalizeDividends(rows, { collectWarnings = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) {
    return collectWarnings ? { dividends: [], warnings: [] } : []
  }
  const headers = rows[0].map(normalizeLabel)
  const indexes = {}
  const missingColumns = []
  for (const field of PORTFOLIO_SCHEMA.dividends) {
    const index = headers.findIndex((header) => field.aliases.includes(header))
    if (index < 0) missingColumns.push(field.aliases[0])
    indexes[field.name] = index
  }
  if (missingColumns.length) {
    throw new Error(`The Google Sheet Dividends is missing columns: ${missingColumns.join(', ')}`)
  }

  const warnings = []
  const dividends = rows.slice(1).reduce((result, row, rowIndex) => {
    if (!Array.isArray(row) || row.every((value) => !String(value ?? '').trim())) return result
    const date = parseDividendDate(row[indexes.date])
    const grossBase = parseLocalizedNumber(row[indexes.grossBase])
    if (!date || grossBase === null) {
      const invalidField = !date ? 'date' : 'grossBase'
      const sourceValue = row[indexes[invalidField]]
      warnings.push({
        scope: 'dividend',
        row: rowIndex + 2,
        field: invalidField,
        code: spreadsheetError(sourceValue) ? 'formula_error' : 'invalid_value',
      })
      return result
    }
    result.push({
      id: `dividend-${rowIndex}`,
      date,
      ticker: String(row[indexes.ticker] ?? '').trim(),
      grossLocal: parseLocalizedNumber(row[indexes.grossLocal]),
      currency: String(row[indexes.currency] ?? '').trim().toUpperCase(),
      fxToBase: parseLocalizedNumber(row[indexes.fxToBase]),
      grossBase,
    })
    return result
  }, [])
  return collectWarnings ? { dividends, warnings } : dividends
}

/**
 * Maps the Deposits table into canonical external capital movements. The supplied rows must start
 * at row 1, where the template stores its headers. Signs are validated, never corrected.
 */
function normalizeDeposits(rows, { collectWarnings = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) {
    return collectWarnings ? { deposits: [], warnings: [] } : []
  }
  const headers = rows[0].map(normalizeLabel)
  const indexes = {}
  const missingColumns = []
  for (const field of PORTFOLIO_SCHEMA.deposits) {
    const index = headers.findIndex((header) => field.aliases.includes(header))
    if (index < 0) missingColumns.push(field.aliases[0])
    indexes[field.name] = index
  }
  if (missingColumns.length) {
    throw new Error(`The Google Sheet Deposits is missing columns: ${missingColumns.join(', ')}`)
  }

  const warnings = []
  const deposits = rows.slice(1).reduce((result, row, rowIndex) => {
    if (!Array.isArray(row) || row.every((value) => !String(value ?? '').trim())) return result
    const date = parseDividendDate(row[indexes.date])
    const type = DEPOSIT_TYPES[normalizeLabel(row[indexes.type])] || null
    const amountBase = parseLocalizedNumber(row[indexes.amountBase])
    const invalid = !date ?
      ['date', 'invalid_value'] :
      !type ?
        ['type', 'invalid_value'] :
        amountBase === null ?
          ['amountBase', 'invalid_value'] :
          (type === 'deposit' && amountBase <= 0) || (type === 'withdrawal' && amountBase >= 0) ?
            ['amountBase', 'inconsistent_sign'] :
            null
    if (invalid) {
      const [field, code] = invalid
      warnings.push({
        scope: 'deposit',
        row: rowIndex + 2,
        field,
        code: spreadsheetError(row[indexes[field]]) ? 'formula_error' : code,
      })
      return result
    }
    result.push({ id: `deposit-${rowIndex}`, date, type, amountBase: roundMoneyOrZero(amountBase) })
    return result
  }, [])
  return collectWarnings ? { deposits, warnings } : deposits
}

const DEPOSIT_TYPES = { deposit: 'deposit', withdrawal: 'withdrawal' }

/** Normalizes supported Sheet date values to ISO calendar dates. */
function parseDividendDate(value) {
  const input = String(value ?? '').trim()
  let match = input.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (match) return validIsoDate(Number(match[3]), Number(match[2]), Number(match[1]))
  match = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (match) return validIsoDate(Number(match[1]), Number(match[2]), Number(match[3]))
  return null
}

function validIsoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Reads recognized summary labels and returns validated canonical totals.
 */
function normalizeSummary(rows, { allowPartial = false } = {}) {
  const values = {}
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(row)) continue
    const label = normalizeLabel(row[0])
    for (const [name, aliases] of Object.entries(PORTFOLIO_SCHEMA.summary)) {
      // A blank value (for example a text cell GViz dropped from a numeric column) never
      // overrides the same label read by another query.
      if (aliases.includes(label) && (String(row[1] ?? '').trim() || values[name] === undefined)) {
        values[name] = row[1]
      }
    }
  }

  const summary = {
    baseCurrency: parseBaseCurrency(
      values.baseCurrency,
      values.totalPortfolioValue,
      values.totalDividendsReceived,
    ),
    portfolioName: parsePortfolioName(values.portfolioName),
    netContributions: parseLocalizedNumber(values.netContributions),
    totalPortfolioValue: parseLocalizedNumber(values.totalPortfolioValue),
    totalDividendsReceived: parseLocalizedNumber(values.totalDividendsReceived),
    averageTaxPercent: parseLocalizedNumber(values.averageTaxPercent),
    annualDividendIncome: parseLocalizedNumber(values.annualDividendIncome),
  }
  // The portfolio name is descriptive and optional; every other field must be valid.
  const invalidFields = []
  if (!/^[A-Z]{3}$/.test(summary.baseCurrency)) invalidFields.push('baseCurrency')
  if (!Number.isFinite(summary.netContributions)) invalidFields.push('netContributions')
  if (!isNonNegativeNumber(summary.totalPortfolioValue)) invalidFields.push('totalPortfolioValue')
  if (!isNonNegativeNumber(summary.totalDividendsReceived)) {
    invalidFields.push('totalDividendsReceived')
  }
  if (!isPercentage(summary.averageTaxPercent)) invalidFields.push('averageTaxPercent')
  if (!isNonNegativeNumber(summary.annualDividendIncome)) invalidFields.push('annualDividendIncome')
  if (invalidFields.length && !allowPartial) {
    throw new Error(
      `The Google Sheet returned an invalid Summary: ${invalidFields.map((field) => SUMMARY_FIELD_LABELS[field]).join(', ')}`,
    )
  }

  const normalized = {
    ...summary,
    netContributions: Number.isFinite(summary.netContributions) ?
      roundMoneyOrZero(summary.netContributions) :
      null,
    totalPortfolioValue: nullableMoney(summary.totalPortfolioValue),
    totalDividendsReceived: nullableMoney(summary.totalDividendsReceived),
    averageTaxPercent: isPercentage(summary.averageTaxPercent) ? summary.averageTaxPercent : null,
    annualDividendIncome: nullableMoney(summary.annualDividendIncome),
  }
  if (!allowPartial) return normalized
  return {
    summary: normalized,
    warnings: invalidFields.map((field) => ({
      scope: 'summary',
      field,
      code: spreadsheetError(values[field]) ? 'formula_error' : 'invalid_value',
    })),
  }
}

/**
 * Maps sheet rows into canonical holdings and optionally collects row warnings.
 */
function normalizeHoldings(rows, { collectWarnings = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new Error('The Google Sheet returned an empty Portfolio')
  }
  const headers = rows[0].map(normalizeLabel)
  const indexes = {}
  const missingColumns = []
  for (const field of PORTFOLIO_SCHEMA.holdings) {
    const index = headers.findIndex((header) =>
      field.aliases.some((alias) => header === alias || header.endsWith(` ${alias}`)),
    )
    if (index < 0 && field.required !== false) missingColumns.push(field.aliases[0])
    indexes[field.name] = index
  }
  if (missingColumns.length) {
    throw new Error(
      `The Google Sheet Portfolio is missing columns: ${missingColumns.join(', ')}`,
    )
  }

  const warnings = []
  const holdings = rows.slice(1).reduce((result, row, rowIndex) => {
    if (!Array.isArray(row) || row.every((value) => !String(value ?? '').trim())) return result
    const ticker = String(row[indexes.ticker] ?? '').trim()
    if (!ticker || spreadsheetError(ticker)) {
      if (String(row[indexes.ticker] ?? '').trim()) {
        warnings.push({ scope: 'holding', row: rowIndex + 2, field: 'ticker', code: 'formula_error' })
      }
      return result
    }

    const holding = { id: `portfolio-${rowIndex}`, ticker }
    for (const field of PORTFOLIO_SCHEMA.holdings) {
      if (field.name === 'ticker') continue
      const value = indexes[field.name] < 0 ? null : row[indexes[field.name]]
      const sourceError = spreadsheetError(value)
      holding[field.name] = field.type === 'number' ? parseLocalizedNumber(value) : sourceError ? '' : String(value ?? '').trim()
      const missingRequired =
        field.required !== false && (holding[field.name] == null || holding[field.name] === '')
      if (
        sourceError ||
        missingRequired ||
        (field.type === 'number' && holding[field.name] === null && String(value ?? '').trim())
      ) {
        warnings.push({
          scope: 'holding',
          row: rowIndex + 2,
          ticker,
          field: field.name,
          code: sourceError ? 'formula_error' : missingRequired ? 'missing_value' : 'invalid_value',
        })
      }
    }
    result.push(holding)
    return result
  }, [])
  return collectWarnings ? { holdings, warnings } : holdings
}

/**
 * Parses localized numbers with supported decimal and grouping separators.
 */
function parseLocalizedNumber(value) {
  if (spreadsheetError(value)) return null
  const stripped = String(value ?? '')
    .trim()
    .replace(/[^0-9,.()-]/g, '')
  // Accounting notation: "(12,50)" is -12.50.
  const parenthesized = /^\([^()]*\)$/.test(stripped)
  const digits = stripped.replace(/[()]/g, '')
  const input = parenthesized && !digits.startsWith('-') ? `-${digits}` : digits
  if (!input) return null

  const lastComma = input.lastIndexOf(',')
  const lastDot = input.lastIndexOf('.')
  let normalized = input
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalSeparator = lastComma > lastDot ? ',' : '.'
    normalized = normalized.replaceAll(decimalSeparator === ',' ? '.' : ',', '')
    const decimalIndex = normalized.lastIndexOf(decimalSeparator)
    normalized =
      normalized.slice(0, decimalIndex).replaceAll(decimalSeparator, '') +
      '.' +
      normalized.slice(decimalIndex + 1)
  } else {
    const separator = lastComma >= 0 ? ',' : lastDot >= 0 ? '.' : null
    if (separator) {
      const parts = normalized.split(separator)
      // A lone leading zero cannot be followed by a thousands group: "0,125" is 0.125.
      const leadingZero = parts.length === 2 && /^-?0$/.test(parts[0])
      const grouping =
        !leadingZero && (parts.length > 2 || (parts.length === 2 && parts[1].length === 3))
      normalized = grouping ? parts.join('') : `${parts[0]}.${parts[1]}`
    }
  }

  const number = Number(normalized)
  return Number.isFinite(number) ? number : null
}

/**
 * Creates an error tagged as a spreadsheet import failure.
 */
function spreadsheetError(value) {
  return /^#(?:N\/A|ERROR!?|REF!?|DIV\/0!?|VALUE!?|NAME\??|NUM!?|NULL!?|SPILL!?|CALC!?|LOADING)(?:\b|$)/i.test(
    String(value ?? '').trim(),
  )
}

/**
 * Returns canonical money or null for an empty sheet value.
 */
function nullableMoney(value) {
  return isNonNegativeNumber(value) ? roundMoneyOrZero(value) : null
}

const SUMMARY_FIELD_LABELS = {
  baseCurrency: 'base currency',
  netContributions: 'net contributions',
  totalPortfolioValue: 'portfolio value',
  totalDividendsReceived: 'dividends received',
  averageTaxPercent: 'average tax percent',
  annualDividendIncome: 'annual dividends',
}

/**
 * Returns the trimmed portfolio name, or null when the cell is empty or a formula error.
 */
function parsePortfolioName(value) {
  if (spreadsheetError(value)) return null
  return String(value ?? '').trim().slice(0, 120) || null
}

/**
 * Parses CSV text including quotes, escaped quotes, commas, and embedded line breaks.
 */
function parseCsv(value) {
  const csv = String(value || '').replace(/^\uFEFF/, '')
  if (!csv) return []

  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index]
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        field += character
      }
    } else if (character === '"' && field === '') {
      quoted = true
    } else if (character === ',') {
      row.push(field)
      field = ''
    } else if (character === '\n' || character === '\r') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      if (character === '\r' && csv[index + 1] === '\n') index += 1
    } else {
      field += character
    }
  }
  if (quoted) throw new Error('The Google Sheet returned an invalid response')
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/**
 * Returns the first valid three-letter currency candidate.
 */
function parseBaseCurrency(...values) {
  const inputs = values.map((value) => String(value ?? '').trim()).filter(Boolean)
  for (const input of inputs) {
    const code = input.toUpperCase().match(/(?:^|[^A-Z])([A-Z]{3})(?:[^A-Z]|$)/)?.[1]
    if (code) return code
  }
  const combined = inputs.join(' ')
  if (combined.includes('€')) return 'EUR'
  if (combined.includes('£')) return 'GBP'
  if (combined.includes('₹')) return 'INR'
  if (combined.includes('₩')) return 'KRW'
  if (combined.includes('¥')) return 'JPY'
  if (combined.includes('$')) return 'USD'
  return ''
}

/**
 * Normalizes a spreadsheet label for alias matching.
 */
function normalizeLabel(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[()%]/g, ' ')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Reports whether a value is a finite percentage between 0 and 100.
 */
function isPercentage(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100
}

/**
 * Reports whether a value is finite and non-negative.
 */
function isNonNegativeNumber(value) {
  return Number.isFinite(value) && value >= 0
}

export { PORTFOLIO_SCHEMA, normalizeInvestmentPortfolio, normalizeDividends, normalizeDeposits, normalizeSummary, normalizeHoldings, parseCsv, parseLocalizedNumber }
