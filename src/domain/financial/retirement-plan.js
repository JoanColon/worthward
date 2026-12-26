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
 * of Life are amounts of the first year of retirement. Income sources are expressed in today's money
 * (the valuation year) and indexed once with their own growth until each year, so inflation is never
 * applied twice. Real values divide nominal ones by the accumulated inflation.
 */
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
import {
  RETIREMENT_INCOME_TYPES,
  RETIREMENT_ILLUSTRATIVE_DEFAULTS,
  RETIREMENT_INVESTMENT_CLASSES,
  SURPLUS_DESTINATIONS,
  projectRetirement,
} from '../../../functions/shared/plan/retirement-engine.js'
import {
  buildRetirementStart,
  calendarYearAtProjectionMonth,
  defaultRetirementYear,
  projectedCostBasis,
  retirementMonthForYear,
  scaleRetirementBalances,
} from '../../../functions/shared/plan/retirement-start.js'
import {
  incomeTaxPercent,
  investmentTypeDefinitions,
} from '../../../functions/shared/plan/what-if.js'

export const RETIREMENT_DURATIONS = Object.freeze([20, 30, 40, 50])
export const MAX_CUSTOM_INCOME_SOURCES = 20
export const TARGET_WITHDRAWAL_RATE_RANGE = Object.freeze({ min: 0, max: 10, step: 0.25 })
const MAX_APPRECIATION_DROP = -99

export const DEFAULT_RETIREMENT_STATE = Object.freeze({
  retirementYear: null,
  years: 30,
  startingPortfolio: null,
  startingCash: null,
  annualCost: null,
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

const PERCENT_RANGES = {
  inflationPercent: [-10, 30],
  cashReturnPercent: [-10, 30],
}
const RETURN_RANGE = [-50, 100]
const GAIN_RANGE = [-200, 100]
const YIELD_RANGE = [0, 100]
const GROWTH_RANGE = [-50, 50]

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
 * `returnPercent`, `dividendYieldPercent`, `dividendGrowthPercent` and `sourceOverrides` merge by key; a `null` value removes
 * the key (back to linked).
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
    gainPercent: normalizeClassMap(
      Object.fromEntries(
        Object.entries(next?.gainPercent || {}).filter(([, value]) => value != null),
      ),
      Object.fromEntries(
        Object.entries(previous.gainPercent || {}).filter(
          ([type]) => next?.gainPercent?.[type] !== null,
        ),
      ),
      GAIN_RANGE,
    ),
    inflationPercent: scalarPercent('inflationPercent'),
    cashReturnPercent: scalarPercent('cashReturnPercent'),
    returnPercent: normalizeClassMap(
      Object.fromEntries(
        Object.entries(next?.returnPercent || {}).filter(([, value]) => value != null),
      ),
      Object.fromEntries(
        Object.entries(previous.returnPercent || {}).filter(
          ([type]) => next?.returnPercent?.[type] !== null,
        ),
      ),
      RETURN_RANGE,
    ),
    dividendYieldPercent: normalizeClassMap(
      Object.fromEntries(
        Object.entries(next?.dividendYieldPercent || {}).filter(([, value]) => value != null),
      ),
      Object.fromEntries(
        Object.entries(previous.dividendYieldPercent || {}).filter(
          ([type]) => next?.dividendYieldPercent?.[type] !== null,
        ),
      ),
      YIELD_RANGE,
    ),
    dividendGrowthPercent: normalizeClassMap(
      Object.fromEntries(
        Object.entries(next?.dividendGrowthPercent || {}).filter(([, value]) => value != null),
      ),
      Object.fromEntries(
        Object.entries(previous.dividendGrowthPercent || {}).filter(
          ([type]) => next?.dividendGrowthPercent?.[type] !== null,
        ),
      ),
      RETURN_RANGE,
    ),
    sourceOverrides: Object.freeze(
      Object.fromEntries(
        Object.entries(overrides).map(([id, value]) => [id, normalizeOverride(value)]),
      ),
    ),
    customSources,
  }
}

const defaultTotalReturn = (scenario, type) =>
  Number(
    scenario.investmentReturns?.[type] ??
      investmentTypeDefinitions.find(({ id }) => id === type)?.returnPercent ??
      0,
  )

/** Contractual payments of the debts that remain at the start of retirement, by retirement year. */
function remainingDebtPayments({ debtInputs, debtPlan, month, years }) {
  const remaining = []
  for (const debt of debtInputs) {
    const track = debtPlan?.debts?.[debt.id]
    if (!track) continue
    const repaid = track.reductions[Math.min(month, track.reductions.length - 1)] || 0
    const balance =
      track.payoffMonth != null && track.payoffMonth <= month
        ? 0
        : Math.max(0, (Number(debt.balance) || 0) - repaid)
    if (!(balance > 0)) continue
    remaining.push({
      id: debt.id,
      balance,
      annualInterestRate: debt.annualInterestRate,
      monthlyPayment: debt.monthlyPayment,
      remainingPayments: Number.isInteger(debt.remainingPayments)
        ? Math.max(0, debt.remainingPayments - month)
        : null,
    })
  }
  // Contractual payments only: the extra payments of the Your Strategy allocation stop at retirement.
  const plan = buildDebtPayoffPlan({ debts: remaining, monthlyExtraPayment: 0, months: years * 12 })
  const payments = Array.from({ length: years }, () => 0)
  for (const track of Object.values(plan.debts)) {
    for (const { paymentNumber, payment } of track.schedule) {
      payments[Math.ceil(paymentNumber / 12) - 1] += payment
    }
  }
  return {
    payments,
    monthlyInstallments: remaining.reduce((sum, { monthlyPayment }) => sum + monthlyPayment, 0),
    ids: remaining.map(({ id }) => id),
  }
}

function incomeSourceRows({ state, reference, asOfYear, inflationPercent }) {
  const overrideOf = (id) => state.sourceOverrides[id] || {}
  const fromModel = (source, type, growthDefault) => {
    const override = overrideOf(source.id)
    return {
      id: source.id,
      origin: 'model',
      type,
      name: source.name,
      enabled: override.enabled ?? true,
      amount: override.amount ?? source.annualAmount,
      growthPercent: override.growthPercent ?? growthDefault,
      startYear: override.startYear ?? null,
      endYear: override.endYear ?? null,
      linked: {
        amount: override.amount == null,
        growthPercent: override.growthPercent == null,
      },
      reference: { amount: source.annualAmount, growthPercent: growthDefault },
      netGuaranteed: source.netGuaranteed,
    }
  }
  const custom = state.customSources.map((source) => ({
    ...source,
    origin: 'custom',
    linked: null,
    reference: null,
    netGuaranteed: false,
  }))
  return [
    ...reference.rentalSources.map((source) => fromModel(source, 'rental', inflationPercent)),
    ...reference.unassignedDividends.map((source) =>
      fromModel(source, 'dividends', inflationPercent),
    ),
    ...custom,
  ].map((row) => ({ ...row, baseYear: asOfYear }))
}

/**
 * Builds the retirement hypothesis.
 *
 * - `state`: the transient assumptions (see `DEFAULT_RETIREMENT_STATE`).
 * - `asOfDate` and `horizonYears` (of the selected scenario) decide the default year: the current
 *   year plus the horizon.
 * - `projectionUntil(months)`: `{ monthlyPoints, debtPlan }` of the same strategy with at least that
 *   many months. It runs a temporary projection when the saved horizon is shorter; it never changes
 *   the saved scenario.
 * - `scenario`: the assumptions of the accumulation scenario (returns, cash return, inflation,
 *   investment mix); the retirement assumptions start from them.
 * - `reference`: `buildRetirementReference()` of the Financial Model.
 * - `debtInputs`: the debts of the accumulation simulation (balance, rate, installment).
 * - `liabilities`: whether the workspace has debts and whether all of them have a repayment model.
 */
export function buildRetirementPlan({
  state = DEFAULT_RETIREMENT_STATE,
  asOfDate,
  horizonYears = 20,
  projectionUntil,
  scenario = {},
  reference,
  debtInputs = [],
  liabilities = { present: false, allModeled: true },
}) {
  const defaultYear = defaultRetirementYear({ asOfDate, horizonYears })
  const year = state.retirementYear ?? defaultYear.year
  const yearSource = state.retirementYear == null ? defaultYear.source : 'manual'
  const base = { year, yearSource }
  const when = retirementMonthForYear({ asOfDate, retirementYear: year })
  if (!when.valid) return { ...base, status: 'unavailable', reason: when.reason }

  const { monthlyPoints, debtPlan } = projectionUntil(when.month)
  const point = monthlyPoints[when.month]
  if (!point) return { ...base, status: 'unavailable', reason: 'beyondProjection' }

  const start = buildRetirementStart(point)
  // The estimate of today's gain is by class; one figure from the user replaces it for all of them.
  const currentGainByClass = Object.fromEntries(
    RETIREMENT_INVESTMENT_CLASSES.map((type) => [
      type,
      state.currentGainPercent ?? RETIREMENT_ILLUSTRATIVE_DEFAULTS.unrealizedGainPercent[type],
    ]),
  )
  const estimatedGainPercent = weightedGainPercent(
    monthlyPoints[0],
    RETIREMENT_ILLUSTRATIVE_DEFAULTS.unrealizedGainPercent,
  )
  const currentGainPercent = state.currentGainPercent ?? estimatedGainPercent
  const referenceBasis = projectedCostBasis({
    initialPoint: monthlyPoints[0],
    point,
    currentGainPercent: currentGainByClass,
  })
  const asOfYear = calendarYearAtProjectionMonth(asOfDate, 0)
  const linked = {
    startingPortfolio: state.startingPortfolio == null,
    startingCash: state.startingCash == null,
    annualCost: state.annualCost == null,
    inflation: state.inflationPercent == null,
    cashReturn: state.cashReturnPercent == null,
  }
  const scenarioInflation = Number(scenario.inflationAnnualPercent ?? 0)
  const inflationPercent = state.inflationPercent ?? scenarioInflation
  const cashReturnPercent = state.cashReturnPercent ?? Number(scenario.cashAnnualReturnPercent ?? 0)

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

  // Return model by class: Total Return = dividends (net yield) + capital appreciation.
  const classes = RETIREMENT_INVESTMENT_CLASSES.map((type) => {
    const value = composition.balances[type]
    const referenceReturn = defaultTotalReturn(scenario, type)
    // The gross yield Your Strategy uses (the income of the financial model, grossed up with the tax,
    // or none); what the model records is net. Without the scenario's, the model's own is read.
    const taxPercent = incomeTaxPercent(scenario, type)
    const referenceYield =
      scenario.investmentYields?.[type] ??
      (reference?.dividendYieldPercent?.[type] != null
        ? reference.dividendYieldPercent[type] / (1 - taxPercent / 100)
        : null) ??
      0
    const totalReturnPercent = state.returnPercent[type] ?? referenceReturn
    const dividendYieldPercent = state.dividendYieldPercent[type] ?? referenceYield ?? 0
    const capitalAppreciationPercent = totalReturnPercent - dividendYieldPercent
    const netDividendYieldPercent = dividendYieldPercent * (1 - taxPercent / 100)
    // The dividend per share grows like the capital unless the user sets its own rate.
    const dividendGrowthPercent = state.dividendGrowthPercent[type] ?? capitalAppreciationPercent
    // Unrealized gain of the class at retirement: what the projection says (a manual portfolio keeps
    // the proportion) or the user's figure. A class with no reference holds the estimate.
    const referenceValue = start.balances[type]
    const referenceGainPercent =
      referenceValue > 0
        ? (1 - referenceBasis[type] / referenceValue) * 100
        : currentGainByClass[type]
    const gainPercent = state.gainPercent[type] ?? referenceGainPercent
    return {
      type,
      value,
      costBasis: value * (1 - gainPercent / 100),
      gainPercent,
      gainLinked: state.gainPercent[type] == null,
      referenceGainPercent,
      totalReturnPercent,
      dividendYieldPercent,
      taxPercent,
      // What is received: the dividends of the model and of the income are net.
      netDividendYieldPercent,
      capitalAppreciationPercent,
      dividendGrowthPercent,
      dividendAtStart: value > 0 ? (value * netDividendYieldPercent) / 100 : 0,
      linked: {
        totalReturn: state.returnPercent[type] == null,
        dividendYield: state.dividendYieldPercent[type] == null,
        dividendGrowth: state.dividendGrowthPercent[type] == null,
      },
      reference: {
        totalReturnPercent: referenceReturn,
        dividendYieldPercent: referenceYield,
        dividendGrowthPercent: capitalAppreciationPercent,
      },
    }
  })

  // Expenses: the recurring Cost of Life and the contractual debt payments that outlive retirement.
  const debts = remainingDebtPayments({
    debtInputs,
    debtPlan,
    month: when.month,
    years: state.years,
  })
  // With `spend` (the Your Strategy default) the installments of a repaid debt stay in the Cost of
  // Life as other expenses, so the remaining ones are not split out and nothing drops when they end.
  const keepsSpendingFreed = scenario.freedDebtPayments !== 'save'
  const debtPayments = keepsSpendingFreed ? debts.payments.map(() => 0) : debts.payments
  const installmentsInCost = keepsSpendingFreed
    ? 0
    : debts.monthlyInstallments * 12 * (linked.annualCost ? start.inflationFactor || 1 : 1)
  const recurringCost = Math.max(0, annualCost - Math.min(annualCost, installmentsInCost))

  const sources = incomeSourceRows({
    state,
    reference: reference || { rentalSources: [], unassignedDividends: [] },
    asOfYear,
    inflationPercent,
  })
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
    debtPayments,
    incomeSources: sources
      .filter(({ enabled }) => enabled)
      .map(({ id, type, name, amount, baseYear, growthPercent, startYear, endYear }) => ({
        id,
        type,
        name,
        amount,
        baseYear,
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
  // read against them: the portfolio dividends at today's balances and the sources active today.
  // The projection rounds its inflation factor, so the exact one is the ratio of the point's costs.
  const costInflation =
    point.annualCost > 0
      ? point.inflationAdjustedAnnualCost / point.annualCost
      : start.inflationFactor || 1
  const todayCost = linked.annualCost
    ? buildRetirementStart(monthlyPoints[0]).annualCost
    : annualCost / (start.inflationFactor || 1)
  const today = {
    annualCost: todayCost,
    // Today's cost grown by inflation, and the part of it that the debts repaid before retirement no
    // longer take (their installments leave the Cost of Life; the debts that remain are separate).
    inflatedAnnualCost: todayCost * costInflation,
    repaidDebtPayments: linked.annualCost ? Math.max(0, todayCost * costInflation - annualCost) : 0,
    income:
      classes.reduce(
        (sum, { type, netDividendYieldPercent }) =>
          sum +
          ((monthlyPoints[0]?.investmentBalances?.[type] || 0) * netDividendYieldPercent) / 100,
        0,
      ) +
      sources
        .filter(
          ({ enabled, startYear, endYear }) =>
            enabled && (startYear ?? asOfYear) <= asOfYear && (endYear ?? asOfYear) >= asOfYear,
        )
        .reduce((sum, { amount }) => sum + amount, 0),
  }

  const modeledActive = debts.ids
  const reconciled = new Set(reference?.reconciledLiabilityIds || [])
  const modelSources = [...(reference?.dividendSources || []), ...(reference?.rentalSources || [])]
  return {
    ...base,
    status: 'ready',
    month: when.month,
    linked,
    reference: {
      investmentPortfolio: start.investmentPortfolio,
      cash: start.cash,
      annualCost: start.annualCost,
      inflationPercent: scenarioInflation,
      cashReturnPercent: Number(scenario.cashAnnualReturnPercent ?? 0),
    },
    effective: {
      investmentPortfolio,
      cash,
      annualCost,
      inflationPercent,
      cashReturnPercent,
    },
    composition,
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
    debtPayments,
    result,
    today,
    excluded: start.excluded,
    warnings: {
      debtUnmodeled: liabilities.present && !liabilities.allModeled,
      debtUnreconciled: modeledActive.some((id) => !reconciled.has(id)),
      unassignedDividends: reference?.unassignedDividends?.length > 0,
      costNotConfigured: linked.annualCost && start.annualCost === 0,
      zeroWealth: investmentPortfolio === 0 && cash === 0,
      yieldAboveReturn: classes.some(
        ({ value, capitalAppreciationPercent }) => value > 0 && capitalAppreciationPercent < 0,
      ),
      excludedAssets: start.excluded.realEstate > 0 || start.excluded.businessEquity > 0,
      // Only a dividend supplied by a linked portfolio is known to be net; the rest is read as entered.
      netNotGuaranteed: modelSources.some(({ netGuaranteed }) => !netGuaranteed),
    },
  }
}

/** Today's gain as one figure: the estimate of each class weighted by what is held in it. */
function weightedGainPercent(initialPoint, gainByClass) {
  const held = RETIREMENT_INVESTMENT_CLASSES.map(
    (type) => initialPoint?.investmentBalances?.[type] || 0,
  )
  const total = held.reduce((sum, value) => sum + value, 0)
  if (total <= 0) return gainByClass.stockMarket
  return RETIREMENT_INVESTMENT_CLASSES.reduce(
    (sum, type, index) => sum + (held[index] / total) * gainByClass[type],
    0,
  )
}
