/**
 * Retirement withdrawals: the yearly settlement of a portfolio that funds a Cost of Life. This module
 * is pure and portable (no Vue, Quasar, stores, Firestore or DOM): the app, the Monte Carlo
 * simulation and, later, the public Learn simulator all call the same `retirementYearStep`.
 *
 * Model (nominal amounts, years y = 1..N counted from the start of retirement):
 *
 *   inflationFactor = (1 + inflation) ^ (y - 1)
 *   cost            = annualCostAtRetirement * inflationFactor
 *   otherIncome     = annualOtherIncomeAtRetirement * inflationFactor
 *   fixed:       planned = P0 * W * inflationFactor   (P0: portfolio at the start of retirement)
 *   percentage:  planned = P * W                      (P: opening portfolio of the year)
 *   withdrawal      = min(P, max(0, planned))
 *   availableIncome = withdrawal + otherIncome
 *   shortfall       = max(0, cost - availableIncome); surplus = max(0, availableIncome - cost)
 *
 * The withdrawal happens at the start of the year and is taken from every asset class in proportion
 * to its opening balance, without rebalancing. Each remaining balance then grows by the nominal
 * annual factor of its class, and the closing balance opens the next year. Cost and income keep going
 * when the portfolio reaches zero. Nothing else is modeled: no contributions after retirement, taxes,
 * fees, sale costs, new debt or automatic extra withdrawals to cover a gap. The part of the income
 * above the cost is simply available; it is not reinvested.
 *
 * Rates come in percent (as everywhere in the app); growth factors are multipliers (1.07 = +7%).
 */

/** Asset classes of a retirement portfolio: Cash and the investments Available Wealth counts. */
export const RETIREMENT_ASSET_CLASSES = Object.freeze([
  'cash',
  'stockMarket',
  'realEstate',
  'fixedIncome',
  'crypto',
  'other',
])

export const WITHDRAWAL_STRATEGIES = Object.freeze(['fixed', 'percentage'])
export const MAX_RETIREMENT_YEARS = 100

/** A year is funded when the available income is at least the cost, up to this many currency units. */
export const RETIREMENT_FUNDING_TOLERANCE = 1e-6

/** Multiplier applied to the amounts of year `year` (1 = the first year of retirement). */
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

/**
 * Validates and normalizes the inputs of a retirement projection. Every amount is nominal, in the
 * currency of the workspace and in the money of the year retirement starts.
 */
export function normalizeRetirementInputs(inputs = {}) {
  const balances = Object.fromEntries(
    RETIREMENT_ASSET_CLASSES.map((type) => [
      type,
      inputs.balances?.[type] == null ? 0 : requireNonNegative(`balances.${type}`, inputs.balances[type]),
    ]),
  )
  const strategy = inputs.strategy ?? 'fixed'
  if (!WITHDRAWAL_STRATEGIES.includes(strategy)) {
    throw new RangeError('Retirement input "strategy" must be "fixed" or "percentage"')
  }
  const withdrawalRatePercent = requireNonNegative(
    'withdrawalRatePercent',
    inputs.withdrawalRatePercent ?? 4,
  )
  if (withdrawalRatePercent > 100) {
    throw new RangeError('Retirement input "withdrawalRatePercent" must not exceed 100')
  }
  const inflationAnnualPercent = Number(inputs.inflationAnnualPercent ?? 0)
  if (!Number.isFinite(inflationAnnualPercent) || inflationAnnualPercent <= -100) {
    throw new RangeError('Retirement input "inflationAnnualPercent" must be a finite number above -100')
  }
  const years = Number(inputs.years)
  if (!Number.isInteger(years) || years < 1 || years > MAX_RETIREMENT_YEARS) {
    throw new RangeError(`Retirement input "years" must be an integer from 1 to ${MAX_RETIREMENT_YEARS}`)
  }
  return {
    balances,
    startingPortfolio: RETIREMENT_ASSET_CLASSES.reduce((sum, type) => sum + balances[type], 0),
    annualCostAtRetirement: requireNonNegative('annualCostAtRetirement', inputs.annualCostAtRetirement ?? 0),
    annualOtherIncomeAtRetirement: requireNonNegative(
      'annualOtherIncomeAtRetirement',
      inputs.annualOtherIncomeAtRetirement ?? 0,
    ),
    strategy,
    withdrawalRatePercent,
    inflationAnnualPercent,
    years,
  }
}

function totalOf(balances) {
  let total = 0
  for (const type of RETIREMENT_ASSET_CLASSES) total += balances[type]
  return total
}

/**
 * The canonical yearly settlement. `inputs` is the result of `normalizeRetirementInputs`;
 * `openingBalances` are the balances at the start of year `year`; `growthFactors` the nominal growth
 * multipliers of that year for each class. Returns the figures of the year and the closing balances.
 */
export function retirementYearStep({ inputs, year, openingBalances, growthFactors }) {
  const inflationFactor = retirementInflationFactor(inputs.inflationAnnualPercent, year)
  const opening = totalOf(openingBalances)
  const rate = inputs.withdrawalRatePercent / 100
  const planned =
    inputs.strategy === 'fixed' ?
      inputs.startingPortfolio * rate * inflationFactor :
      opening * rate
  const withdrawal = Math.min(opening, Math.max(0, planned))
  const cost = inputs.annualCostAtRetirement * inflationFactor
  const otherIncome = inputs.annualOtherIncomeAtRetirement * inflationFactor
  const availableIncome = withdrawal + otherIncome
  // Taken from every class in proportion to its opening balance.
  const remainingShare = opening > 0 ? 1 - withdrawal / opening : 0
  const closingBalances = {}
  for (const type of RETIREMENT_ASSET_CLASSES) {
    closingBalances[type] = openingBalances[type] * remainingShare * growthFactors[type]
  }
  return {
    year,
    inflationFactor,
    openingPortfolio: opening,
    plannedWithdrawal: planned,
    withdrawal,
    otherIncome,
    availableIncome,
    cost,
    shortfall: Math.max(0, cost - availableIncome),
    surplus: Math.max(0, availableIncome - cost),
    funded: availableIncome + RETIREMENT_FUNDING_TOLERANCE >= cost,
    closingBalances,
    closingPortfolio: totalOf(closingBalances),
  }
}

/** Annual growth factors of the deterministic projection: `1 + annualReturn` for each class. */
export function constantGrowthFactors(factors) {
  return () => factors
}

/**
 * Projects a whole retirement. `growthFactorsForYear(year)` supplies the nominal growth factors of
 * each class for a year: constant for the deterministic projection, sampled for Monte Carlo. The
 * recurrence is the same in both, only the factors differ.
 */
export function projectRetirement(rawInputs, { growthFactorsForYear } = {}) {
  if (typeof growthFactorsForYear !== 'function') {
    throw new TypeError('projectRetirement needs a growthFactorsForYear function')
  }
  const inputs = normalizeRetirementInputs(rawInputs)
  const rows = []
  let balances = { ...inputs.balances }
  for (let year = 1; year <= inputs.years; year += 1) {
    const step = retirementYearStep({
      inputs,
      year,
      openingBalances: balances,
      growthFactors: growthFactorsForYear(year),
    })
    rows.push(step)
    balances = step.closingBalances
  }
  return { inputs, years: rows, summary: summarizeRetirement(rows) }
}

/** Compact reading of a projection: when it is funded, the first gap and how it ends. */
export function summarizeRetirement(rows) {
  const first = rows[0]
  const last = rows.at(-1)
  const gap = rows.findIndex(({ funded }) => !funded)
  const coverage = (row) => (row.cost > 0 ? row.availableIncome / row.cost : null)
  // Years in which the funded status changes with respect to the previous year (year 1 excluded).
  const coverageChanges = rows
    .map((row, index) => (index > 0 && row.funded !== rows[index - 1].funded ? row.year : null))
    .filter((year) => year != null)
  return {
    yearsFullyFunded: rows.filter(({ funded }) => funded).length,
    totalYears: rows.length,
    firstGapYear: gap === -1 ? null : rows[gap].year,
    initialAvailableIncome: first.availableIncome,
    initialCoverage: coverage(first),
    finalCoverage: coverage(last),
    finalShortfall: last.shortfall,
    finalSurplus: last.surplus,
    closingPortfolio: last.closingPortfolio,
    portfolioDepletedYear:
      rows.find(({ closingPortfolio }) => closingPortfolio <= RETIREMENT_FUNDING_TOLERANCE)?.year ??
      null,
    costIsZero: rows.every(({ cost }) => cost === 0),
    coverageChanges,
  }
}
