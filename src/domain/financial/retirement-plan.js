/**
 * The Retirement Sustainability hypothesis of a Your Strategy scenario: it combines the accumulation
 * projection (what the investment portfolio, the Cash reserve and the Cost of Life are when
 * retirement starts), what the Financial Model says (dividends, rents, debts) and the transient
 * assumptions the user edits, and runs the canonical engine (`retirement-engine.js`). Nothing here is
 * persisted and nothing is written back to the model or to the scenario.
 *
 * Every assumption that has a source is either linked (`null` in the state: it follows the projection,
 * the model or the scenario) or manual (a value: it keeps that value whatever changes). Linked is
 * never decided by comparing values. Retirement assumptions are independent of the accumulation ones
 * even though they start from them.
 *
 * Money convention: the accumulation projection is nominal, so the starting portfolio, cash and Cost
 * of Life are amounts of the first year of retirement. Income sources are expressed in today's money.
 * Those of the Financial Model grow until retirement as the accumulation grows them, and with their
 * own rate from then on; those the user adds grow with their own rate from today, by months until
 * retirement like the others. Inflation is never applied twice.
 */
import {
  normalizeNonNegativeMoneyOrNull,
  roundMoneyOrZero as money,
} from '../../../functions/shared/core/money.js'
import { compoundReturnFactorForMonths } from '../../../functions/shared/core/rates.js'
import {
  RETIREMENT_INCOME_TYPES,
  RETIREMENT_ILLUSTRATIVE_DEFAULTS,
  RETIREMENT_INVESTMENT_CLASSES,
  SURPLUS_DESTINATIONS,
  projectRetirement,
} from '../../../functions/shared/plan/retirement-engine.js'
import {
  normalizeRetirementAllocation,
  portfolioShares,
  redistributeRetirementPortfolio,
} from '../../../functions/shared/plan/retirement-allocation.js'
import {
  buildRetirementStart,
  calendarYearAtProjectionMonth,
  defaultRetirementYear,
  minimumRetirementYear,
  projectedCostBasis,
  retirementDebtPayments,
  retirementMonthForYear,
  scaleRetirementBalances,
} from '../../../functions/shared/plan/retirement-start.js'
import {
  maxInvestmentVolatilityPercent,
  normalizeInvestmentVolatilities,
} from '../../../functions/shared/plan/what-if.js'

export const RETIREMENT_DURATIONS = Object.freeze([20, 30, 40, 50])
export const MAX_CUSTOM_INCOME_SOURCES = 20
export const TARGET_WITHDRAWAL_RATE_RANGE = Object.freeze({ min: 0, max: 10, step: 0.25 })
export const ALLOCATION_MODES = Object.freeze(['strategy', 'custom'])
const MAX_APPRECIATION_DROP = -99

export const DEFAULT_RETIREMENT_STATE = Object.freeze({
  retirementYear: null,
  years: 30,
  startingPortfolio: null,
  startingCash: null,
  annualCost: null,
  // Whether the portfolio is redistributed when retirement starts, and the target shares (percent by
  // class, 100 in total); `null` = the ones of the projection.
  allocationMode: 'strategy',
  allocation: null,
  surplusDestination: 'cash',
  // Sales ceiling (% of the opening portfolio) and tax on realized gains: illustrative defaults.
  targetWithdrawalRatePercent: RETIREMENT_ILLUSTRATIVE_DEFAULTS.targetWithdrawalRatePercent,
  capitalGainsTaxPercent: RETIREMENT_ILLUSTRATIVE_DEFAULTS.capitalGainsTaxPercent,
  // Unrealized gain of today's holdings; absent = the estimate. By class at retirement; absent =
  // what the projection says.
  currentGainPercent: null,
  gainPercent: Object.freeze({}),
  inflationPercent: null,
  cashReturnPercent: null,
  // Expected Total Return and Net Dividend Yield by class; absent = linked.
  returnPercent: Object.freeze({}),
  dividendYieldPercent: Object.freeze({}),
  // Annual growth of the dividend per share by class; absent = linked to the capital appreciation.
  dividendGrowthPercent: Object.freeze({}),
  // Annual volatility by class, only for Monte Carlo; absent = the one of the scenario.
  volatilityPercent: Object.freeze({}),
  // Changes to a source of the Financial Model, by source id; absent = as the model says.
  sourceOverrides: Object.freeze({}),
  // Sources the user adds (a state pension, a business...).
  customSources: Object.freeze([]),
})

const finite = (value) => value !== '' && value != null && Number.isFinite(Number(value))
const nonNegative = (value) => finite(value) && Number(value) >= 0
const between = (min, max) => (value) =>
  finite(value) && Number(value) >= min && Number(value) <= max
const optionalYear = (value) =>
  value == null ||
  (Number.isInteger(Number(value)) && Number(value) >= 1900 && Number(value) <= 2300)

/** Parser of an amount field with a minimum: a lower amount is rejected, never raised to it. */
export const moneyAtLeast = (minimum) => (raw) => {
  const value = normalizeNonNegativeMoneyOrNull(raw)
  return value == null || value < minimum ? null : value
}

/** Parser of a year field with a minimum, under the same rule. */
export const yearAtLeast = (minimum) => (raw) => {
  const value = raw === '' || raw == null ? NaN : Number(raw)
  return Number.isInteger(value) && value >= minimum ? value : null
}

const PERCENT_RANGES = {
  inflationPercent: [-10, 30],
  cashReturnPercent: [-10, 30],
}
const RETURN_RANGE = [-50, 100]
const GAIN_RANGE = [-200, 100]
const YIELD_RANGE = [0, 100]
const GROWTH_RANGE = [-50, 50]
export const VOLATILITY_RANGE = Object.freeze([0, maxInvestmentVolatilityPercent])

function normalizeClassMap(next, previous, range) {
  const merged = { ...previous, ...next }
  return Object.freeze(
    Object.fromEntries(
      RETIREMENT_INVESTMENT_CLASSES.filter(
        (type) => merged[type] != null && between(...range)(merged[type]),
      ).map((type) => [type, Number(merged[type])]),
    ),
  )
}

function normalizeOverride(override = {}) {
  const result = {}
  if (typeof override.enabled === 'boolean') result.enabled = override.enabled
  if (nonNegative(override.amount)) result.amount = Number(override.amount)
  if (between(...GROWTH_RANGE)(override.growthPercent)) {
    result.growthPercent = Number(override.growthPercent)
  }
  for (const key of ['startYear', 'endYear']) {
    if (override[key] != null && optionalYear(override[key])) result[key] = Number(override[key])
  }
  return result
}

function normalizeCustomSource(source, index) {
  if (!RETIREMENT_INCOME_TYPES.includes(source?.type)) return null
  return {
    id: String(source.id || `custom-${index}`),
    type: source.type,
    name: String(source.name ?? '').slice(0, 80),
    enabled: source.enabled !== false,
    amount: nonNegative(source.amount) ? Number(source.amount) : 0,
    growthPercent: between(...GROWTH_RANGE)(source.growthPercent)
      ? Number(source.growthPercent)
      : 0,
    startYear:
      source.startYear != null && optionalYear(source.startYear) ? Number(source.startYear) : null,
    endYear: source.endYear != null && optionalYear(source.endYear) ? Number(source.endYear) : null,
  }
}

/**
 * Clamps an edited state to what the engine accepts; an invalid value keeps the previous one.
 * The assumptions by class and `sourceOverrides` merge by key; a `null` value removes the key (back to
 * linked).
 */
export function normalizeRetirementState(next, previous = DEFAULT_RETIREMENT_STATE) {
  const merged = { ...previous, ...next }
  const keep = (key, value, valid) => (valid(value) ? value : previous[key])
  const nullable = (key, valid) =>
    keep(
      key,
      merged[key] == null ? null : Number(merged[key]),
      (value) => value === null || valid(value),
    )
  const scalarPercent = (key) => {
    if (merged[key] == null) return null
    return between(...PERCENT_RANGES[key])(merged[key]) ? Number(merged[key]) : previous[key]
  }
  // The edited classes over the previous ones; a `null` removes the class (back to linked).
  const classMap = (key, range) => {
    const edits = Object.entries(next?.[key] || {}).filter(([, value]) => value != null)
    const kept = Object.entries(previous[key] || {}).filter(
      ([type]) => next?.[key]?.[type] !== null,
    )
    return normalizeClassMap(Object.fromEntries(edits), Object.fromEntries(kept), range)
  }
  const overrides = { ...previous.sourceOverrides, ...(next?.sourceOverrides || {}) }
  for (const [id, value] of Object.entries(next?.sourceOverrides || {})) {
    if (value == null) delete overrides[id]
  }
  const customSources = (Array.isArray(merged.customSources) ? merged.customSources : [])
    .slice(0, MAX_CUSTOM_INCOME_SOURCES)
    .map(normalizeCustomSource)
    .filter(Boolean)
  return {
    retirementYear: keep(
      'retirementYear',
      merged.retirementYear == null ? null : Number(merged.retirementYear),
      (value) => value === null || Number.isInteger(value),
    ),
    years: keep('years', Number(merged.years), (value) => RETIREMENT_DURATIONS.includes(value)),
    startingPortfolio: nullable('startingPortfolio', nonNegative),
    startingCash: nullable('startingCash', nonNegative),
    annualCost: nullable('annualCost', nonNegative),
    allocationMode: keep('allocationMode', merged.allocationMode, (value) =>
      ALLOCATION_MODES.includes(value),
    ),
    // All or nothing: shares that do not add up to 100 keep the previous ones.
    allocation:
      merged.allocation == null
        ? null
        : (normalizeRetirementAllocation(merged.allocation) ?? previous.allocation),
    surplusDestination: keep('surplusDestination', merged.surplusDestination, (value) =>
      SURPLUS_DESTINATIONS.includes(value),
    ),
    targetWithdrawalRatePercent: keep(
      'targetWithdrawalRatePercent',
      Number(merged.targetWithdrawalRatePercent),
      between(TARGET_WITHDRAWAL_RATE_RANGE.min, TARGET_WITHDRAWAL_RATE_RANGE.max),
    ),
    capitalGainsTaxPercent: keep(
      'capitalGainsTaxPercent',
      Number(merged.capitalGainsTaxPercent),
      between(0, 100),
    ),
    currentGainPercent: nullable('currentGainPercent', between(...GAIN_RANGE)),
    gainPercent: classMap('gainPercent', GAIN_RANGE),
    inflationPercent: scalarPercent('inflationPercent'),
    cashReturnPercent: scalarPercent('cashReturnPercent'),
    returnPercent: classMap('returnPercent', RETURN_RANGE),
    dividendYieldPercent: classMap('dividendYieldPercent', YIELD_RANGE),
    dividendGrowthPercent: classMap('dividendGrowthPercent', RETURN_RANGE),
    volatilityPercent: classMap('volatilityPercent', VOLATILITY_RANGE),
    sourceOverrides: Object.freeze(
      Object.fromEntries(
        Object.entries(overrides).map(([id, value]) => [id, normalizeOverride(value)]),
      ),
    ),
    customSources,
  }
}

/**
 * The income of the Financial Model that goes on, plus the sources the user adds. Rents and pensions
 * follow Ordinary Income until retirement; investment income without an asset is constant.
 */
function incomeSourceRows({ state, reference, assumptions, inflationPercent, month }) {
  const { value: growthUntilRetirement, source } = assumptions.ordinaryIncomeGrowth
  // A growth of the user's own is kept in retirement; without it, the source follows inflation.
  const ordinary = {
    growthBefore: growthUntilRetirement,
    growthAfter: source === 'user' ? growthUntilRetirement : inflationPercent,
  }
  const constant = { growthBefore: 0, growthAfter: 0 }
  const fromModel = (item, type, { growthBefore, growthAfter }) => {
    const override = state.sourceOverrides[item.id] || {}
    const amount = override.amount ?? item.annualAmount
    return {
      id: item.id,
      origin: 'model',
      type,
      name: item.name,
      enabled: override.enabled ?? true,
      amount,
      amountAtStart: amount * compoundReturnFactorForMonths(growthBefore, month),
      growthPercent: override.growthPercent ?? growthAfter,
      startYear: override.startYear ?? null,
      endYear: override.endYear ?? null,
      linked: {
        amount: override.amount == null,
        growthPercent: override.growthPercent == null,
      },
      reference: { amount: item.annualAmount, growthPercent: growthAfter },
      netGuaranteed: item.netGuaranteed,
    }
  }
  return [
    ...reference.rentalSources.map((item) => fromModel(item, 'rental', ordinary)),
    ...reference.pensionSources.map((item) => fromModel(item, 'pension', ordinary)),
    ...reference.unlinkedIncome.map((item) =>
      fromModel(item, item.subcategoryId === 'dividends' ? 'dividends' : 'other', constant),
    ),
    ...state.customSources.map((custom) => ({
      ...custom,
      origin: 'custom',
      linked: null,
      reference: null,
      netGuaranteed: false,
      amountAtStart: custom.amount * compoundReturnFactorForMonths(custom.growthPercent, month),
    })),
  ]
}

const EMPTY_REFERENCE = Object.freeze({
  rentalSources: [],
  pensionSources: [],
  unlinkedIncome: [],
})

/**
 * Builds the retirement hypothesis.
 *
 * - `state`: the transient assumptions (see `DEFAULT_RETIREMENT_STATE`).
 * - `asOfDate` and the horizon of the scenario decide the default year: the current year plus it.
 * - `projectionUntil(months)`: the result of `projectStrategy` with at least that many months. It may
 *   run a longer projection than the saved horizon; it never changes the saved scenario.
 * - `scenario` and `assumptions`: the accumulation scenario and what `resolveStrategyAssumptions` makes
 *   of it. The retirement assumptions start from them. The reinvestment does not come along: in
 *   retirement all the net income can pay expenses.
 * - `debts`: the debts of the accumulation (`opening.debts`).
 * - `reference`: `buildRetirementReference()` of the Financial Model.
 *
 * An accumulation that runs out of savings before the retirement date does not produce a starting
 * point (`reason: 'notViable'`). The hypothesis can still run on a portfolio, a Cash reserve and a
 * Cost of Life set by the user, which then covers every expense, debts included.
 *
 * A manual Cost of Life below the installments still open at retirement does not run either
 * (`reason: 'costBelowDebtPayments'`, with `minimumAnnualCost`).
 */
export function buildRetirementPlan({
  state = DEFAULT_RETIREMENT_STATE,
  asOfDate,
  projectionUntil,
  scenario = {},
  assumptions,
  debts: openDebts = [],
  reference = EMPTY_REFERENCE,
}) {
  const defaultYear = defaultRetirementYear({ asOfDate, horizonYears: scenario.horizonYears })
  const year = state.retirementYear ?? defaultYear.year
  const yearSource = state.retirementYear == null ? defaultYear.source : 'manual'
  // A saved year that is no longer valid is reported, never replaced.
  const base = { year, yearSource, minimumYear: minimumRetirementYear(asOfDate) }
  const when = retirementMonthForYear({ asOfDate, retirementYear: year })
  if (!when.valid) return { ...base, status: 'unavailable', reason: when.reason }

  const { month } = when
  const linked = {
    startingPortfolio: state.startingPortfolio == null,
    startingCash: state.startingCash == null,
    annualCost: state.annualCost == null,
    inflation: state.inflationPercent == null,
    cashReturn: state.cashReturnPercent == null,
  }
  const { monthlyPoints, viability } = projectionUntil(month)
  const viable = month <= viability.viableThroughMonth
  const accumulation = {
    viable,
    // Calendar year of the first month without savings, for the interface to say when it happens.
    deficitYear: viable
      ? null
      : calendarYearAtProjectionMonth(asOfDate, viability.firstDeficitMonth),
    deficit: viable ? 0 : viability.deficit,
  }
  if (!viable && (linked.startingPortfolio || linked.startingCash || linked.annualCost)) {
    return { ...base, status: 'unavailable', reason: 'notViable', accumulation }
  }
  const [initialPoint] = monthlyPoints
  // Without a viable accumulation, the last viable point only says how the portfolio is made up.
  const point = viable ? monthlyPoints[month] : monthlyPoints.at(-1)

  const start = buildRetirementStart(point)
  // The estimate of today's gain is by class; one figure from the user replaces it for all of them.
  const currentGainByClass = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [
      type,
      state.currentGainPercent ?? RETIREMENT_ILLUSTRATIVE_DEFAULTS.unrealizedGainPercent[type],
    ]),
  )
  const estimatedGainPercent = weightedGainPercent(
    initialPoint,
    RETIREMENT_ILLUSTRATIVE_DEFAULTS.unrealizedGainPercent,
  )
  const currentGainPercent = state.currentGainPercent ?? estimatedGainPercent
  const referenceBasis = projectedCostBasis({
    initialPoint,
    point,
    currentGainPercent: currentGainByClass,
  })
  const asOfYear = calendarYearAtProjectionMonth(asOfDate, 0)
  const inflationPercent = state.inflationPercent ?? assumptions.inflationPercent
  const cashReturnPercent = state.cashReturnPercent ?? assumptions.cash.netTotalPercent

  const investmentPortfolio = linked.startingPortfolio
    ? start.investmentPortfolio
    : state.startingPortfolio
  const cash = linked.startingCash ? start.cash : state.startingCash
  const annualCost = linked.annualCost ? start.annualCost : state.annualCost
  // A manual portfolio keeps the proportions of the projection; a linked one is the projection.
  const composition = linked.startingPortfolio
    ? { source: 'reference', balances: start.balances }
    : scaleRetirementBalances({
        reference: start.balances,
        total: investmentPortfolio,
        investmentMix: scenario.investmentMix,
      })

  const scenarioVolatilities = normalizeInvestmentVolatilities(scenario.investmentVolatilities)
  // Unrealized gain of each class at retirement: what the projection says (a manual portfolio keeps the
  // proportion) or the user's figure. A class with no reference holds the estimate.
  const holdings = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => {
      const value = composition.balances[type]
      const referenceValue = start.balances[type]
      const referenceGainPercent =
        referenceValue > 0
          ? (1 - referenceBasis[type] / referenceValue) * 100
          : currentGainByClass[type]
      const gainPercent = state.gainPercent[type] ?? referenceGainPercent
      return [
        type,
        { value, costBasis: value * (1 - gainPercent / 100), gainPercent, referenceGainPercent },
      ]
    }),
  )
  const allocation = retirementAllocation({ state, holdings })

  // Return model by class: Total Return = gross yield + capital appreciation.
  const classes = RETIREMENT_INVESTMENT_CLASSES.map((type) => {
    const original = holdings[type]
    // What retirement starts with, after the redistribution when there is one.
    const { value, costBasis } = allocation.classes[type]
    const accumulated = assumptions.classes[type]
    // The tax on all the income of the class: the part without a known gross pays none on top.
    const grossYield = accumulated.grossYield.value
    const taxPercent =
      grossYield > 0
        ? Number(((1 - accumulated.netYieldPercent / grossYield) * 100).toFixed(10))
        : 0
    const totalReturnPercent = state.returnPercent[type] ?? accumulated.grossTotalPercent
    const dividendYieldPercent = state.dividendYieldPercent[type] ?? grossYield
    const capitalAppreciationPercent = totalReturnPercent - dividendYieldPercent
    const netDividendYieldPercent =
      state.dividendYieldPercent[type] == null
        ? accumulated.netYieldPercent
        : dividendYieldPercent * (1 - taxPercent / 100)
    // The dividend per share grows like the capital unless the user sets its own rate.
    const dividendGrowthPercent = state.dividendGrowthPercent[type] ?? capitalAppreciationPercent
    return {
      type,
      value,
      costBasis,
      // Before the redistribution, with the gain it is taxed on.
      original: { value: original.value, costBasis: original.costBasis },
      gainPercent: original.gainPercent,
      gainLinked: state.gainPercent[type] == null,
      referenceGainPercent: original.referenceGainPercent,
      totalReturnPercent,
      dividendYieldPercent,
      taxPercent,
      grossKnown: accumulated.grossKnown,
      // What is received: the income the model records is net.
      netDividendYieldPercent,
      capitalAppreciationPercent,
      dividendGrowthPercent,
      // The projection ignores it: only Monte Carlo reads it.
      volatilityPercent: state.volatilityPercent[type] ?? scenarioVolatilities[type],
      dividendAtStart: value > 0 ? (value * netDividendYieldPercent) / 100 : 0,
      linked: {
        totalReturn: state.returnPercent[type] == null,
        dividendYield: state.dividendYieldPercent[type] == null,
        dividendGrowth: state.dividendGrowthPercent[type] == null,
        volatility: state.volatilityPercent[type] == null,
      },
      reference: {
        totalReturnPercent: accumulated.grossTotalPercent,
        dividendYieldPercent: grossYield,
        dividendGrowthPercent: capitalAppreciationPercent,
        volatilityPercent: scenarioVolatilities[type],
      },
    }
  })

  // Expenses: the recurring Cost of Life and the debt payments that outlive the accumulation.
  const debts = retirementDebtPayments({
    debts: viable ? openDebts : [],
    balances: point.debts,
    month,
    years: state.years,
    spendsFreedPayments: scenario.freedDebtPayments !== 'save',
    inflationPercent,
  })
  // A manual Cost of Life includes the installments: they are not added on top of it.
  const recurringCost = linked.annualCost
    ? start.recurringCost
    : Math.max(0, annualCost - debts.monthlyInstallments * 12)

  const sources = incomeSourceRows({
    state,
    reference,
    assumptions,
    inflationPercent,
    month,
  })
  // The installments are part of the Cost of Life, so it cannot be lower. The limit moves with the
  // retirement year, and an amount that no longer reaches it is reported, never replaced.
  const minimumAnnualCost = Math.ceil(money(debts.monthlyInstallments * 12))
  if (!linked.annualCost && annualCost < minimumAnnualCost) {
    return {
      ...base,
      status: 'unavailable',
      reason: 'costBelowDebtPayments',
      accumulation,
      minimumAnnualCost,
    }
  }

  const inputs = {
    startYear: when.calendarYear,
    years: state.years,
    inflationAnnualPercent: inflationPercent,
    classes: Object.fromEntries(
      classes.map(
        ({
          type,
          value,
          costBasis,
          capitalAppreciationPercent,
          dividendGrowthPercent,
          dividendAtStart,
        }) => [
          type,
          {
            value,
            costBasis,
            dividendGrowthPercent: Math.max(MAX_APPRECIATION_DROP, dividendGrowthPercent),
            // A class cannot lose more than it holds in a year.
            capitalAppreciationPercent: Math.max(MAX_APPRECIATION_DROP, capitalAppreciationPercent),
            dividendAtStart,
          },
        ],
      ),
    ),
    cash: { value: cash, returnPercent: cashReturnPercent },
    recurringCostAtStart: recurringCost,
    debtPayments: debts.payments,
    incomeSources: sources
      .filter(({ enabled }) => enabled)
      .map(({ id, type, name, amountAtStart, growthPercent, startYear, endYear }) => ({
        id,
        type,
        name,
        amount: amountAtStart,
        baseYear: when.calendarYear,
        growthPercent,
        startYear,
        endYear,
      })),
    surplusDestination: state.surplusDestination,
    capitalGainsTaxPercent: state.capitalGainsTaxPercent,
    targetWithdrawalRatePercent: state.targetWithdrawalRatePercent,
  }
  const result = projectRetirement(inputs)
  // With a dividend growth different from the appreciation, the yield over the value moves: the one
  // of the last year in which the class still has capital, for the interface to show where the
  // assumption leads.
  const classesWithFinalYield = classes.map((row) => {
    const last = result.years.findLast(
      ({ investments }) => investments.classes[row.type].opening > 0,
    )
    const final = last?.investments.classes[row.type]
    return {
      ...row,
      finalDividendYieldPercent: final ? (final.dividends / final.opening) * 100 : null,
    }
  })
  // The same Cost of Life and income as of today, for the figures of the first retirement year to be
  // read against them: the portfolio dividends and Cash interest at today's balances and the sources active today.
  const costInflation = compoundReturnFactorForMonths(assumptions.inflationPercent, month)
  const todayStart = buildRetirementStart(initialPoint)
  // Debt payments do not grow, so only the rest of today's cost is carried to the retirement year.
  const inflatedAnnualCost = linked.annualCost
    ? todayStart.recurringCost * costInflation + todayStart.annualCost - todayStart.recurringCost
    : annualCost
  const today = {
    // Inflation from today to the start of retirement: takes amounts of its first year to today's money.
    inflationFactor: costInflation,
    annualCost: linked.annualCost ? todayStart.annualCost : annualCost / costInflation,
    inflatedAnnualCost,
    // Installments of the debts repaid before retirement, which are no longer in its Cost of Life.
    repaidDebtPayments: linked.annualCost ? Math.max(0, inflatedAnnualCost - annualCost) : 0,
    income:
      classes.reduce(
        (sum, { type, netDividendYieldPercent }) =>
          sum + ((initialPoint.balances[type] || 0) * netDividendYieldPercent) / 100,
        0,
      ) +
      Math.max(0, (initialPoint.cash * cashReturnPercent) / 100) +
      sources
        .filter(
          ({ enabled, startYear, endYear }) =>
            enabled && (startYear ?? asOfYear) <= asOfYear && (endYear ?? asOfYear) >= asOfYear,
        )
        .reduce((sum, { amount }) => sum + amount, 0),
  }

  return {
    ...base,
    status: 'ready',
    month,
    accumulation,
    linked,
    minimumAnnualCost,
    reference: {
      investmentPortfolio: start.investmentPortfolio,
      cash: start.cash,
      annualCost: start.annualCost,
      inflationPercent: assumptions.inflationPercent,
      cashReturnPercent: assumptions.cash.netTotalPercent,
    },
    effective: {
      investmentPortfolio,
      cash,
      annualCost,
      inflationPercent,
      cashReturnPercent,
    },
    // How the portfolio is made up before the redistribution.
    composition,
    allocation,
    classes: classesWithFinalYield,
    taxes: {
      capitalGainsTaxPercent: state.capitalGainsTaxPercent,
      targetWithdrawalRatePercent: state.targetWithdrawalRatePercent,
      currentGainPercent,
      currentGainLinked: state.currentGainPercent == null,
      estimatedGainPercent,
    },
    sources,
    recurringCost,
    debtPayments: debts.payments,
    result,
    today,
    excluded: start.excluded,
    /** What only this hypothesis can say; the Financial Model has its own notices. */
    warnings: {
      accumulationNotViable: !viable,
      zeroWealth: allocation.startingPortfolio === 0 && cash === 0,
      yieldAboveReturn: classes.some(
        ({ value, capitalAppreciationPercent }) => value > 0 && capitalAppreciationPercent < 0,
      ),
    },
  }
}

/**
 * The position retirement starts with. Keeping the allocation of Your Strategy hands over the holdings
 * as they are; a custom one redistributes them once (see `retirement-allocation.js`).
 */
function retirementAllocation({ state, holdings }) {
  const originalShares = portfolioShares(
    Object.fromEntries(Object.entries(holdings).map(([type, { value }]) => [type, value])),
  )
  const custom = state.allocationMode === 'custom' ? state.allocation : null
  return {
    ...redistributeRetirementPortfolio({
      classes: holdings,
      allocation: custom,
      capitalGainsTaxPercent: state.capitalGainsTaxPercent,
    }),
    mode: state.allocationMode,
    // Without shares of the user, the target is the composition of the projection.
    linked: state.allocation == null,
    shares: custom ?? originalShares,
    originalShares,
  }
}

/** Today's gain as one figure: the estimate of each class weighted by what is held in it. */
function weightedGainPercent(initialPoint, gainByClass) {
  const held = RETIREMENT_INVESTMENT_CLASSES.map((type) => initialPoint?.balances?.[type] || 0)
  const total = held.reduce((sum, value) => sum + value, 0)
  if (total <= 0) return gainByClass.stockMarket
  return RETIREMENT_INVESTMENT_CLASSES.reduce(
    (sum, type, index) => sum + (held[index] / total) * gainByClass[type],
    0,
  )
}

/** Options of `simulateRetirementMonteCarlo` for a ready plan: the same inputs its projection ran on. */
export function retirementMonteCarloOptions({ result, classes }) {
  return {
    inputs: result.inputs,
    volatilities: Object.fromEntries(
      classes.map(({ type, volatilityPercent }) => [type, volatilityPercent]),
    ),
  }
}
