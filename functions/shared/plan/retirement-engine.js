/**
 * Retirement Sustainability engine: the yearly settlement of a retirement that is funded by its own
 * income, an investment portfolio and a cash reserve. It is pure and portable (no Vue, Quasar,
 * stores, Firestore or DOM) and it is the only implementation of these rules: the deterministic
 * projection calls it with constant growth factors and a future Monte Carlo will call the same
 * `retirementYearSettlement` with sampled ones.
 *
 * Conventions (all amounts nominal, years y = 1..N counted from the start of retirement):
 *
 * - Timing within a year, in this order, with no circular step:
 *     1. Opening balances (investments by class, with the share of the class still held, and cash).
 *     2. Income and expenses of the year. Dividends are those of the shares held at the opening: they
 *        are paid in the year and available to fund it (a simplification: the year is one period). So
 *        is a positive return of the opening cash: it is income, never growth of the balance as well.
 *     3. Funding of `need = max(0, expenses - income)`, which is a NET amount:
 *          a. sell investments up to the target withdrawal ceiling (`targetWithdrawalRatePercent` of the
 *             opening portfolio, as GROSS sales), only as much as the need requires;
 *          b. complete the need with the cash reserve;
 *          c. if the cash is not enough, sell more investments, above the ceiling;
 *          d. what is left is the Funding Shortfall.
 *        Sales are taken from every class in proportion to its opening value and reduce its market
 *        value, cost basis and shares by the same proportion. Capital gains tax is charged on each
 *        class separately: `tax = max(0, grossSale - costBasisSold) * rate`, so the gross sale needed
 *        for a net amount is `net / sum(weight_i * (1 - rate * gainFraction_i))`.
 *     4. Capital appreciation of what remains invested (it never changes the cost basis).
 *     5. Loss of the cash that is left, when its return is negative (a loss is not income).
 *     6. Closing. An income surplus is added to Cash at the end of the year, without return that
 *        year, or invested in the classes in proportion to their closing value (the shares and the
 *        cost basis grow accordingly), as the hypothesis chooses.
 * - Return model: the Expected Total Return of a class is split into dividends and capital
 *   appreciation upstream (`capitalAppreciation = totalReturn - netDividendYield`). The engine pays
 *   the dividends as income and applies only the capital appreciation to the capital, so a return is
 *   never counted twice.
 * - Dividends: per class, `dividendAtStart * sharesHeld * dividendIndex`, where `dividendIndex` is the
 *   accumulated growth of the dividend per share (1 in the first year). It grows by the class's
 *   `dividendGrowthPercent`, independent of the capital appreciation (by default the same), so when
 *   they differ the yield over the value evolves and the Total Return is only the initial hypothesis.
 *   Dividends depend on the shares still held, not on the market value: selling x % of a class cuts
 *   the dividends of the following years by x %, and what is invested buys shares that pay the same
 *   dividend per share as the ones already held (all dividends are net, see Taxes).
 * - Dividend behavior with sampled markets (Monte Carlo, later): `dividendMode` is `lower-volatility`
 *   (default) or `market-linked`. The deterministic projection always grows the dividend by its
 *   growth rate. With a sampled capital factor `m`: `market-linked` grows the dividend per share by
 *   `m` (constant yield over the market value); `lower-volatility` keeps the growth rate unless the
 *   market falls (`m < 1`), when the dividend moves by `dividendDownsideSensitivityPercent` of the
 *   fall (25 %: a 20 % fall cuts the dividend by 5 %).
 * - Income sources: `amount * (1 + growth) ^ (y - baseYear)` in the calendar years in which they are
 *   active. `amount` is expressed in the money of `baseYear`, so inflation or growth is applied once.
 * - Expenses: the recurring Cost of Life starts at the retirement-year amount and grows with the
 *   retirement inflation from the second year; contractual debt payments are fixed nominal amounts
 *   supplied for each year and are never indexed.
 * - Taxes: only a flat tax on the positive realized gain of each class. Dividends, rents and the other
 *   income are net amounts and are never taxed again. Not modeled: country rules, brackets, loss
 *   offsetting, lot-level (FIFO) basis, fees, sale costs, new debt, contributions or rebalancing.
 * - The withdrawal policy only decides the gross-sales ceiling of step 3a, from information of the
 *   opening of the year (never from future markets), so an adaptive policy can replace it later.
 *
 * Rates come in percent (as everywhere in the app); growth factors are multipliers (1.07 = +7%).
 */

/** Investment classes of a retirement portfolio: financial investments only (no cash, no property). */
export const RETIREMENT_INVESTMENT_CLASSES = Object.freeze([
  'stockMarket',
  'fixedIncome',
  'crypto',
  'other',
])
export const RETIREMENT_INCOME_TYPES = Object.freeze(['rental', 'pension', 'dividends', 'other'])
export const SURPLUS_DESTINATIONS = Object.freeze(['cash', 'portfolio'])
export const DIVIDEND_MODES = Object.freeze(['lower-volatility', 'market-linked'])
export const MAX_RETIREMENT_YEARS = 100

/**
 * Illustrative defaults the app proposes. They are estimates, not data: the user can change them.
 * The engine itself is neutral when an input is absent (no tax, no sales ceiling, basis = value).
 */
export const RETIREMENT_ILLUSTRATIVE_DEFAULTS = Object.freeze({
  capitalGainsTaxPercent: 25,
  targetWithdrawalRatePercent: 4,
  // Share of a market fall that a dividend follows when it is sampled (`lower-volatility` mode).
  dividendDownsideSensitivityPercent: 25,
  // Unrealized gain of today's holdings by class: stocks and funds bought over the years carry a
  // moderate gain, fixed income stays near par, crypto is bought low and volatile.
  unrealizedGainPercent: Object.freeze({ stockMarket: 40, fixedIncome: 5, crypto: 60, other: 30 }),
})

/** A year is funded when the shortfall is at most this many currency units. */
export const RETIREMENT_FUNDING_TOLERANCE = 1e-6

/** Multiplier of the amounts of year `year` (1 = the first year of retirement). */
export function retirementInflationFactor(inflationAnnualPercent, year) {
  return (1 + Number(inflationAnnualPercent) / 100) ** (year - 1)
}

function requireNonNegative(name, value) {
  const number = Number(value)
  if (value == null || value === '' || !Number.isFinite(number) || number < 0) {
    throw new RangeError(`Retirement input "${name}" must be a non-negative finite number`)
  }
  return number
}

function requireRate(name, value, fallback = 0) {
  const number = Number(value ?? fallback)
  if (!Number.isFinite(number) || number <= -100) {
    throw new RangeError(`Retirement input "${name}" must be a finite number above -100`)
  }
  return number
}

function requirePercentBetween(name, value, fallback, max = 100) {
  const number = Number(value ?? fallback)
  if (!Number.isFinite(number) || number < 0 || number > max) {
    throw new RangeError(`Retirement input "${name}" must be a number from 0 to ${max}`)
  }
  return number
}

function requireYear(name, value, { optional = false } = {}) {
  if (value == null && optional) return null
  const number = Number(value)
  if (!Number.isInteger(number)) {
    throw new RangeError(`Retirement input "${name}" must be an integer year`)
  }
  return number
}

function normalizeSource(source, index) {
  if (!RETIREMENT_INCOME_TYPES.includes(source?.type)) {
    throw new RangeError(`Retirement income source ${index} has an unknown type`)
  }
  return {
    id: String(source.id ?? `source-${index}`),
    type: source.type,
    name: source.name ?? '',
    amount: requireNonNegative(`incomeSources[${index}].amount`, source.amount ?? 0),
    baseYear: requireYear(`incomeSources[${index}].baseYear`, source.baseYear),
    growthPercent: requireRate(`incomeSources[${index}].growthPercent`, source.growthPercent),
    startYear: requireYear(`incomeSources[${index}].startYear`, source.startYear, {
      optional: true,
    }),
    endYear: requireYear(`incomeSources[${index}].endYear`, source.endYear, { optional: true }),
  }
}

/**
 * Validates and normalizes the inputs of a retirement projection (see the module comment for the
 * meaning of each part).
 */
export function normalizeRetirementInputs(inputs = {}) {
  const years = Number(inputs.years)
  if (!Number.isInteger(years) || years < 1 || years > MAX_RETIREMENT_YEARS) {
    throw new RangeError(
      `Retirement input "years" must be an integer from 1 to ${MAX_RETIREMENT_YEARS}`,
    )
  }
  const surplusDestination = inputs.surplusDestination ?? 'cash'
  if (!SURPLUS_DESTINATIONS.includes(surplusDestination)) {
    throw new RangeError('Retirement input "surplusDestination" must be "cash" or "portfolio"')
  }
  const classes = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => {
      const source = inputs.classes?.[type] || {}
      const value = requireNonNegative(`classes.${type}.value`, source.value ?? 0)
      return [
        type,
        {
          value,
          capitalAppreciationPercent: requireRate(
            `classes.${type}.capitalAppreciationPercent`,
            source.capitalAppreciationPercent,
          ),
          // Acquisition cost of what is held; it can exceed the value (an unrealized loss).
          costBasis: requireNonNegative(`classes.${type}.costBasis`, source.costBasis ?? value),
          // A class with no capital holds no shares, so it pays no dividends.
          dividendAtStart: dividendAtStartOf(type, value, source),
          // Annual growth of the dividend per share; absent = the capital appreciation.
          dividendGrowthPercent: requireRate(
            `classes.${type}.dividendGrowthPercent`,
            source.dividendGrowthPercent ?? source.capitalAppreciationPercent,
          ),
        },
      ]
    }),
  )
  const dividendMode = inputs.dividendMode ?? DIVIDEND_MODES[0]
  if (!DIVIDEND_MODES.includes(dividendMode)) {
    throw new RangeError('Retirement input "dividendMode" must be "lower-volatility" or "market-linked"')
  }
  const debtPayments = Array.from({ length: years }, (_, index) =>
    requireNonNegative(`debtPayments[${index}]`, inputs.debtPayments?.[index] ?? 0),
  )
  return {
    startYear: requireYear('startYear', inputs.startYear),
    years,
    inflationAnnualPercent: requireRate('inflationAnnualPercent', inputs.inflationAnnualPercent),
    classes,
    cash: {
      value: requireNonNegative('cash.value', inputs.cash?.value ?? 0),
      returnPercent: requireRate('cash.returnPercent', inputs.cash?.returnPercent),
    },
    recurringCostAtStart: requireNonNegative('recurringCostAtStart', inputs.recurringCostAtStart ?? 0),
    debtPayments,
    incomeSources: (inputs.incomeSources || []).map(normalizeSource),
    surplusDestination,
    capitalGainsTaxPercent: requirePercentBetween(
      'capitalGainsTaxPercent',
      inputs.capitalGainsTaxPercent,
      0,
    ),
    targetWithdrawalRatePercent: requirePercentBetween(
      'targetWithdrawalRatePercent',
      inputs.targetWithdrawalRatePercent,
      100,
    ),
    dividendMode,
    dividendDownsideSensitivityPercent: requirePercentBetween(
      'dividendDownsideSensitivityPercent',
      inputs.dividendDownsideSensitivityPercent,
      RETIREMENT_ILLUSTRATIVE_DEFAULTS.dividendDownsideSensitivityPercent,
    ),
  }
}

/** Amount of an income source in a calendar year (0 when it is not active). */
export function incomeSourceAmount(source, calendarYear) {
  if (source.startYear != null && calendarYear < source.startYear) return 0
  if (source.endYear != null && calendarYear > source.endYear) return 0
  return source.amount * (1 + source.growthPercent / 100) ** (calendarYear - source.baseYear)
}

/**
 * Withdrawal policy of this version, the only one: a fixed ceiling on the gross investment sales of
 * the year, `targetWithdrawalRatePercent` of the opening portfolio. Sales up to it are preferred to
 * cash; the cash and the sales above it only complete what it does not cover. A policy returns that
 * ceiling from the opening state; it must not use information of the future.
 */
export function targetRateWithdrawalCeiling({ portfolio, inputs }) {
  return (portfolio * inputs.targetWithdrawalRatePercent) / 100
}

const sum = (values) => values.reduce((total, value) => total + value, 0)

/** Opening state of a projection: every class holds all of its shares (`1`) if it has capital. */
export function openingState(inputs) {
  return {
    classes: Object.fromEntries(
      RETIREMENT_INVESTMENT_CLASSES.map((type) => [
        type,
        {
          value: inputs.classes[type].value,
          costBasis: inputs.classes[type].costBasis,
          shares: inputs.classes[type].value > 0 ? 1 : 0,
          // Accumulated growth of the dividend per share of the class.
          dividendIndex: 1,
        },
      ]),
    ),
    cash: inputs.cash.value,
  }
}

/**
 * The canonical yearly settlement. `inputs` is the result of `normalizeRetirementInputs`; `opening`
 * the state at the start of year `year` (`openingState` for the first one); `growth` optionally
 * replaces the deterministic multipliers: `{ classes: { stockMarket: 1.04, ... }, cash: 1.02 }`
 * (capital appreciation factor of each class and cash factor of the year). Returns the figures of the
 * year and the closing state, which is the opening of the next year.
 */
export function retirementYearSettlement({
  inputs,
  year,
  opening,
  growth = {},
  withdrawalPolicy = targetRateWithdrawalCeiling,
}) {
  const calendarYear = inputs.startYear + year - 1
  const inflationFactor = retirementInflationFactor(inputs.inflationAnnualPercent, year)
  const types = RETIREMENT_INVESTMENT_CLASSES

  // Income.
  const cashFactor = growth.cash ?? 1 + inputs.cash.returnPercent / 100
  const dividendsByClass = Object.fromEntries(
    types.map((type) => [type, classDividend(inputs, opening, type)]),
  )
  const bySource = inputs.incomeSources.map((source) => ({
    id: source.id,
    type: source.type,
    amount: incomeSourceAmount(source, calendarYear),
  }))
  const sourceTotal = (type) =>
    sum(bySource.filter((source) => source.type === type).map((source) => source.amount))
  const portfolioDividends = sum(Object.values(dividendsByClass))
  const income = {
    // The part of the dividends that comes from the portfolio itself, not from an income source.
    portfolioDividends,
    netDividends: portfolioDividends + sourceTotal('dividends'),
    rental: sourceTotal('rental'),
    pension: sourceTotal('pension'),
    other: sourceTotal('other'),
    cashInterest: Math.max(0, opening.cash * (cashFactor - 1)),
  }
  income.total =
    income.netDividends + income.cashInterest + income.rental + income.pension + income.other

  // Expenses.
  const expenses = {
    costOfLife: inputs.recurringCostAtStart * inflationFactor,
    debtPayments: inputs.debtPayments[year - 1],
  }
  expenses.total = expenses.costOfLife + expenses.debtPayments

  // Funding of the net need: investments up to the ceiling, then cash, then investments again.
  const need = Math.max(0, expenses.total - income.total)
  const surplus = Math.max(0, income.total - expenses.total)
  const portfolio = sum(types.map((type) => opening.classes[type].value))
  const taxRate = inputs.capitalGainsTaxPercent / 100
  // Net cash obtained per unit of gross sale: the sale is proportional to the class values.
  const netPerGross = netProceedsPerGrossSale(opening, taxRate, portfolio)
  const ceiling = Math.min(
    portfolio,
    Math.max(0, withdrawalPolicy({ need, portfolio, opening, year, inputs })),
  )
  const grossFor = (net, available) =>
    netPerGross > 0 ? Math.min(available, net / netPerGross) : 0
  const grossWithinTarget = grossFor(need, ceiling)
  const needAfterTarget = Math.max(0, need - grossWithinTarget * netPerGross)
  const cashUsed = Math.min(opening.cash, needAfterTarget)
  const grossAboveTarget = grossFor(needAfterTarget - cashUsed, portfolio - grossWithinTarget)
  const grossSales = grossWithinTarget + grossAboveTarget
  const rawShortfall = needAfterTarget - cashUsed - grossAboveTarget * netPerGross
  const shortfall = rawShortfall > RETIREMENT_FUNDING_TOLERANCE ? rawShortfall : 0

  // Sales, taxes, appreciation and closing of each class.
  const classRows = {}
  const closingClasses = {}
  for (const type of types) {
    const { value, costBasis, shares, dividendIndex } = opening.classes[type]
    const sold = portfolio > 0 ? (grossSales * value) / portfolio : 0
    const remaining = value - sold
    const basisSold = value > 0 ? (costBasis * sold) / value : 0
    const realizedGain = sold - basisSold
    const tax = Math.max(0, realizedGain) * taxRate
    const sharesAfterSale = value > 0 ? (shares * remaining) / value : 0
    const factor = growth.classes?.[type] ?? 1 + inputs.classes[type].capitalAppreciationPercent / 100
    const dividendFactor = dividendGrowthFactor({
      inputs,
      type,
      sampledCapitalFactor: growth.classes?.[type],
    })
    const afterGrowth = Math.max(0, remaining * factor)
    classRows[type] = {
      opening: value,
      costBasisOpening: costBasis,
      shares,
      dividends: dividendsByClass[type],
      withdrawal: sold,
      costBasisSold: basisSold,
      realizedGain,
      capitalGainsTax: tax,
      netProceeds: sold - tax,
      capitalAppreciation: afterGrowth - remaining,
      purchase: 0,
      closing: afterGrowth,
      // Appreciation never changes the basis; a class that is gone keeps none.
      costBasisClosing: afterGrowth > 0 ? costBasis - basisSold : 0,
      closingShares: sharesAfterSale,
      closingDividendIndex: dividendIndex * dividendFactor,
    }
  }
  const netSales = sum(types.map((type) => classRows[type].netProceeds))
  const capitalGainsTax = sum(types.map((type) => classRows[type].capitalGainsTax))

  // Cash and the destination of the surplus.
  const cashAfterUse = opening.cash - cashUsed
  const cashLoss = Math.max(0, cashAfterUse * (1 - cashFactor))
  const investedClosing = sum(types.map((type) => classRows[type].closing))
  const surplusToPortfolio =
    inputs.surplusDestination === 'portfolio' && investedClosing > 0 ? surplus : 0
  const surplusToCash = surplus - surplusToPortfolio
  if (surplusToPortfolio > 0) {
    for (const type of types) {
      const row = classRows[type]
      if (!(row.closing > 0)) continue
      row.purchase = (surplusToPortfolio * row.closing) / investedClosing
      row.closingShares = row.closingShares * (1 + row.purchase / row.closing)
      row.costBasisClosing += row.purchase
      row.closing += row.purchase
    }
  }
  const closingCash = cashAfterUse - cashLoss + surplusToCash
  for (const type of types) {
    closingClasses[type] = {
      value: classRows[type].closing,
      costBasis: classRows[type].costBasisClosing,
      shares: classRows[type].closingShares,
      dividendIndex: classRows[type].closingDividendIndex,
    }
  }

  const closingPortfolio = sum(types.map((type) => classRows[type].closing))
  const incomeUsed = Math.min(income.total, expenses.total)
  return {
    row: {
      year,
      calendarYear,
      inflationFactor,
      investments: {
        opening: portfolio,
        costBasisOpening: sum(types.map((type) => classRows[type].costBasisOpening)),
        // Gross sales, taxes included; the net proceeds are what funds the year.
        withdrawals: grossSales,
        grossWithinTarget,
        grossAboveTarget,
        targetCeiling: ceiling,
        costBasisSold: sum(types.map((type) => classRows[type].costBasisSold)),
        realizedGains: sum(types.map((type) => classRows[type].realizedGain)),
        capitalGainsTax,
        netWithdrawals: netSales,
        costBasisClosing: sum(types.map((type) => classRows[type].costBasisClosing)),
        capitalAppreciation: sum(types.map((type) => classRows[type].capitalAppreciation)),
        surplusInvested: surplusToPortfolio,
        closing: closingPortfolio,
        classes: classRows,
      },
      income: { ...income, sources: bySource },
      expenses,
      cash: {
        opening: opening.cash,
        surplusAdded: surplusToCash,
        used: cashUsed,
        loss: cashLoss,
        closing: closingCash,
      },
      funding: {
        need,
        surplus,
        // Gross sales over the opening portfolio: dividends and cash used are not part of it.
        effectiveWithdrawalRate: portfolio > 0 ? grossSales / portfolio : null,
        incomeUsed,
        capitalUsed: netSales + cashUsed,
        shortfall,
        funded: shortfall <= RETIREMENT_FUNDING_TOLERANCE,
      },
    },
    closing: { classes: closingClasses, cash: closingCash },
  }
}

/**
 * Projects a whole retirement. `growthForYear(year)` optionally supplies the growth multipliers of a
 * year (see `retirementYearSettlement`): none for the deterministic projection, sampled for Monte
 * Carlo. The recurrence is the same in both.
 */
export function projectRetirement(rawInputs, { growthForYear } = {}) {
  const inputs = normalizeRetirementInputs(rawInputs)
  const rows = []
  let state = openingState(inputs)
  for (let year = 1; year <= inputs.years; year += 1) {
    const step = retirementYearSettlement({
      inputs,
      year,
      opening: state,
      growth: growthForYear?.(year),
    })
    rows.push(step.row)
    state = step.closing
  }
  return { inputs, years: rows, summary: summarizeRetirement(rows, inputs) }
}

/** Compact reading of a projection: when it is funded, the first gap and how it ends. */
export function summarizeRetirement(rows, inputs) {
  const first = rows[0]
  const last = rows.at(-1)
  const gap = rows.findIndex(({ funding }) => !funding.funded)
  const total = (read) => sum(rows.map(read))
  // Years without an opening portfolio have no rate: they are left out of the average and the maximum.
  const rates = rows
    .map(({ funding }) => funding.effectiveWithdrawalRate)
    .filter((rate) => rate != null)
  return {
    initialInvestmentPortfolio: first.investments.opening,
    initialCashReserve: first.cash.opening,
    initialIncome: first.income.total,
    initialExpenses: first.expenses.total,
    initialEffectiveWithdrawalRate: first.funding.effectiveWithdrawalRate,
    averageEffectiveWithdrawalRate: rates.length ? sum(rates) / rates.length : null,
    maximumEffectiveWithdrawalRate: rates.length ? Math.max(...rates) : null,
    yearsFullyFunded: rows.filter(({ funding }) => funding.funded).length,
    totalYears: rows.length,
    firstGapYear: gap === -1 ? null : rows[gap].year,
    totalFundingShortfall: total((row) => row.funding.shortfall),
    finalInvestmentPortfolio: last.investments.closing,
    finalCashReserve: last.cash.closing,
    totalInvestmentWithdrawals: total((row) => row.investments.withdrawals),
    totalNetInvestmentWithdrawals: total((row) => row.investments.netWithdrawals),
    totalCapitalGainsTax: total((row) => row.investments.capitalGainsTax),
    totalRealizedGains: total((row) => row.investments.realizedGains),
    initialCostBasis: first.investments.costBasisOpening,
    finalCostBasis: last.investments.costBasisClosing,
    totalDividends: total((row) => row.income.netDividends),
    totalCashUsed: total((row) => row.cash.used),
    investmentsDepletedYear:
      rows.find(({ investments }) => investments.closing <= RETIREMENT_FUNDING_TOLERANCE)?.year ??
      null,
    expensesAreZero: rows.every(({ expenses }) => expenses.total === 0),
    startYear: inputs.startYear,
  }
}

function dividendAtStartOf(type, value, source) {
  if (!(value > 0)) return 0
  return requireNonNegative(`classes.${type}.dividendAtStart`, source.dividendAtStart ?? 0)
}

function classDividend(inputs, opening, type) {
  const { value, shares, dividendIndex } = opening.classes[type]
  if (!(value > 0)) return 0
  return inputs.classes[type].dividendAtStart * shares * dividendIndex
}

/**
 * Growth multiplier of the dividend per share of a class in a year (see the module comment).
 * `sampledCapitalFactor` is the capital factor of a sampled market; without it the projection is
 * deterministic and the dividend grows by its own rate.
 */
export function dividendGrowthFactor({ inputs, type, sampledCapitalFactor }) {
  const own = 1 + inputs.classes[type].dividendGrowthPercent / 100
  if (sampledCapitalFactor == null) return Math.max(0, own)
  if (inputs.dividendMode === 'market-linked') return Math.max(0, sampledCapitalFactor)
  if (sampledCapitalFactor >= 1) return Math.max(0, own)
  return Math.max(0, 1 + (inputs.dividendDownsideSensitivityPercent / 100) * (sampledCapitalFactor - 1))
}

/** Net proceeds per unit of a sale spread over the classes by value, after the tax of each class. */
function netProceedsPerGrossSale(opening, taxRate, portfolio) {
  if (!(portfolio > 0)) return 0
  return sum(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => {
      const { value, costBasis } = opening.classes[type]
      const gainFraction = value > 0 ? Math.max(0, 1 - costBasis / value) : 0
      return (value / portfolio) * (1 - taxRate * gainFraction)
    }),
  )
}
