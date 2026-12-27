/**
 * Normalizes planning assumptions and calculates independent what-if scenarios for savings capacity, cash buffers, investing, debt, and safety coverage.
 */
import { normalizeDisposableIncomePercent } from '../income/calculations.js'
import { compoundCashBalance } from '../assets/cash.js'
import { roundMoneyOrZero as money } from '../core/money.js'
import {
  compoundGrowthFactorForMonths,
  effectiveMonthlyRateFromAnnualPercent,
  normalizeAnnualPercent,
} from '../core/rates.js'
import { calculateSavingsCapacity } from '../positions/metrics.js'
import { normalizeDiscretionaryExpenseIds } from './discretionary-expenses.js'
const investmentHorizons = Object.freeze([10, 20, 30])

export const investmentTypeDefinitions = Object.freeze([
  { id: 'stockMarket', returnPercent: 7, volatilityPercent: 18 },
  { id: 'realEstate', returnPercent: 5, volatilityPercent: 15 },
  { id: 'fixedIncome', returnPercent: 2.5, volatilityPercent: 6 },
  { id: 'crypto', returnPercent: 8, volatilityPercent: 60 },
  { id: 'businessEquity', returnPercent: 6, volatilityPercent: 25 },
  { id: 'other', returnPercent: 4, volatilityPercent: 15 },
])

/**
 * Default expected return per investment type, derived from `investmentTypeDefinitions`. What If
 * uses these directly and they are not editable there; in Your Strategy they are the estimate of a
 * class whose return the user has not set (see `strategy-assumptions.js`).
 */
export const defaultInvestmentReturns = Object.freeze(
  Object.fromEntries(investmentTypeDefinitions.map(({ id, returnPercent }) => [id, returnPercent])),
)

/**
 * Default annual volatility (standard deviation of the simple annual return) per investment type.
 * Illustrative, editable starting assumptions for the Your Strategy Monte Carlo simulation; they
 * are not market estimates.
 */
export const defaultInvestmentVolatilities = Object.freeze(
  Object.fromEntries(
    investmentTypeDefinitions.map(({ id, volatilityPercent }) => [id, volatilityPercent]),
  ),
)

export const maxInvestmentVolatilityPercent = 200

/** Default annual inflation used by What If and by new Your Strategy scenarios. */
export const defaultInflationAnnualPercent = 2

/**
 * What a scenario does with the regular installment of each debt once it is repaid: `spend` moves it
 * to other expenses, `save` leaves it in the Savings Capacity, which follows the whole allocation.
 */
export const FREED_DEBT_PAYMENT_MODES = Object.freeze(['spend', 'save'])
export const DEFAULT_FREED_DEBT_PAYMENTS = 'spend'

/** Version of the saved `whatIfStrategies` document. Any other version is an error, never converted. */
export const STRATEGY_SCHEMA_VERSION = 3

/** The user's own return assumptions of a class or of Cash, with their accepted range in percent. */
export const STRATEGY_ASSUMPTION_RANGES = Object.freeze({
  appreciationPercent: Object.freeze([-99, 100]),
  grossYieldPercent: Object.freeze([0, 100]),
  incomeTaxPercent: Object.freeze([0, 99]),
  reinvestmentPercent: Object.freeze([0, 100]),
})
export const ORDINARY_INCOME_GROWTH_RANGE = Object.freeze([-50, 50])

/** Their income (rents, business income) is ordinary income, so they only appreciate. */
const APPRECIATION_ONLY_TYPES = Object.freeze(['realEstate', 'businessEquity'])

/** Whether the class can pay investment income that its return has to split. */
export const strategyClassPaysIncome = (type) => !APPRECIATION_ONLY_TYPES.includes(type)

/**
 * Estimated tax of the income whose gross is unknown. It lowers the suggested
 * appreciation and is where a person starts when they set the gross themselves.
 */
export const DEFAULT_DIVIDEND_TAX_PERCENT = 25

export const defaultStrategyScenario = Object.freeze({
  id: 'default',
  name: 'Balanced strategy',
  allocation: Object.freeze({ cash: 20, invest: 60, debt: 20 }),
  investmentMix: Object.freeze({
    stockMarket: Object.freeze({ allocation: 100 }),
  }),
  investmentVolatilities: defaultInvestmentVolatilities,
  inflationAnnualPercent: defaultInflationAnnualPercent,
  horizonYears: 20,
  cashTargetMonths: 12,
  freedDebtPayments: DEFAULT_FREED_DEBT_PAYMENTS,
})

export const defaultWhatIfConfig = Object.freeze({
  discretionaryReductionPercent: 0,
  extraMonthlySavings: 0,
  discretionaryExpenseIds: Object.freeze([]),
  activeScenarioId: defaultStrategyScenario.id,
  scenarios: Object.freeze([defaultStrategyScenario]),
})

/** Normalizes the canonical scenario-based What If configuration. */
export function normalizeWhatIfConfig(config = {}) {
  const reduction = normalizeDisposableIncomePercent(config.discretionaryReductionPercent, 0)
  const sourceScenarios = Array.isArray(config.scenarios) ? config.scenarios : [defaultStrategyScenario]
  const scenarios = sourceScenarios.slice(0, 10).map(normalizeStrategyScenario).filter(Boolean)
  if (!scenarios.length) scenarios.push(normalizeStrategyScenario(defaultStrategyScenario))
  const activeScenarioId = scenarios.some(({ id }) => id === config.activeScenarioId) ?
    config.activeScenarioId :
    scenarios[0].id
  return {
    discretionaryReductionPercent: reduction ?? 0,
    extraMonthlySavings: normalizeMoneyInput(config.extraMonthlySavings),
    discretionaryExpenseIds: normalizeDiscretionaryExpenseIds(config.discretionaryExpenseIds),
    activeScenarioId,
    scenarios,
  }
}

/**
 * Validates and fills defaults for one named planning scenario (version 3 of the contract). The user's
 * return assumptions are optional: an absent one follows the Financial Model or the class estimate.
 */
export function normalizeStrategyScenario(scenario = {}) {
  if (!scenario || typeof scenario !== 'object') return null
  const id = String(scenario.id || '')
    .trim()
    .slice(0, 80)
  if (!id) return null
  const allocation = normalizeStrategy(scenario.allocation)
  const investmentMix = normalizeInvestmentMix(scenario.investmentMix)
  const investmentVolatilities = normalizeInvestmentVolatilities(scenario.investmentVolatilities)
  const horizon = Number(scenario.horizonYears)
  const cashTarget = Number(scenario.cashTargetMonths)
  return {
    id,
    name:
      String(scenario.name || 'Strategy')
        .trim()
        .slice(0, 80) || 'Strategy',
    allocation: allocation || { ...defaultStrategyScenario.allocation },
    investmentMix,
    investmentVolatilities,
    ...normalizedAssumptions(scenario.assumptions),
    ...normalizedOrdinaryIncomeGrowth(scenario.ordinaryIncomeGrowthPercent),
    // Properties follow their own valuation model unless the scenario values them itself.
    ...(scenario.realEstateValuation === 'scenario' && { realEstateValuation: 'scenario' }),
    inflationAnnualPercent:
      normalizeReturn(scenario.inflationAnnualPercent) ?? defaultInflationAnnualPercent,
    horizonYears: Number.isFinite(horizon) ? Math.min(50, Math.max(1, Math.round(horizon))) : 20,
    cashTargetMonths: [3, 6, 12].includes(cashTarget) ? cashTarget : 12,
    freedDebtPayments: FREED_DEBT_PAYMENT_MODES.includes(scenario.freedDebtPayments) ?
      scenario.freedDebtPayments :
      DEFAULT_FREED_DEBT_PAYMENTS,
  }
}

/** An assumption out of its range is reported, not replaced: it would silently change the projection. */
function assumptionInRange(value, [min, max], name) {
  const number = Number(value)
  if (value === '' || !Number.isFinite(number) || number < min || number > max) {
    throw new RangeError(`Strategy assumption "${name}" must be between ${min} and ${max}`)
  }
  return number
}

function normalizedAssumptions(assumptions) {
  const entries = [...investmentTypeDefinitions.map(({ id }) => id), 'cash'].flatMap((id) => {
    const own = Object.entries(STRATEGY_ASSUMPTION_RANGES)
      .filter(
        ([field]) =>
          assumptions?.[id]?.[field] != null &&
          (field === 'appreciationPercent' || strategyClassPaysIncome(id)),
      )
      .map(([field, range]) => [
        field,
        assumptionInRange(assumptions[id][field], range, `${id}.${field}`),
      ])
    return own.length ? [[id, Object.fromEntries(own)]] : []
  })
  return entries.length ? { assumptions: Object.fromEntries(entries) } : {}
}

function normalizedOrdinaryIncomeGrowth(value) {
  if (value == null) return {}
  return {
    ordinaryIncomeGrowthPercent: assumptionInRange(
      value,
      ORDINARY_INCOME_GROWTH_RANGE,
      'ordinaryIncomeGrowthPercent',
    ),
  }
}

/**
 * Fills every investment type with a finite annual volatility in the 0-200 percent range. Zero is
 * a valid assumption; a missing, non-numeric or out-of-range value falls back to the default.
 */
export function normalizeInvestmentVolatilities(volatilities = {}) {
  return Object.fromEntries(
    investmentTypeDefinitions.map(({ id, volatilityPercent }) => {
      const value = volatilities?.[id]
      const number = typeof value === 'number' || typeof value === 'string' ? value : NaN
      const parsed = number === '' ? NaN : Number(number)
      const valid =
        Number.isFinite(parsed) && parsed >= 0 && parsed <= maxInvestmentVolatilityPercent
      return [id, valid ? parsed : volatilityPercent]
    }),
  )
}

/** Normalizes the capital distribution across investment types. */
function normalizeInvestmentMix(mix = {}) {
  const entries = investmentTypeDefinitions.map((definition) => {
    const input = mix?.[definition.id] || {}
    return [
      definition.id,
      { allocation: Number(input.allocation) || 0 },
    ]
  })
  const total = entries.reduce((sum, [, value]) => sum + value.allocation, 0)
  if (Math.abs(total - 100) >= 0.001 || entries.some(([, value]) => value.allocation < 0)) {
    return {
      stockMarket: { allocation: 100 },
    }
  }
  return Object.fromEntries(entries.filter(([, value]) => value.allocation > 0))
}

/** Calculates monthly savings capacity after discretionary reductions and extra savings. */
export function calculateSavingsCapacityScenario({
  availableIncome = 0,
  costOfLife = 0,
  discretionary = 0,
  reductionPercent = 0,
  extraMonthlySavings = 0,
} = {}) {
  const reduction = normalizeDisposableIncomePercent(reductionPercent, 0) ?? 0
  const monthlyAvailableIncome = money(availableIncome / 12)
  const monthlyCostOfLife = money(costOfLife / 12)
  const monthlyDiscretionary = money(discretionary / 12)
  const currentSavingsCapacity = money(
    calculateSavingsCapacity(monthlyAvailableIncome, monthlyCostOfLife),
  )
  const spendingReductionSavings = money((monthlyDiscretionary * reduction) / 100)
  const directExtraSavings = normalizeMoneyInput(extraMonthlySavings)
  const extraSavings = money(spendingReductionSavings + directExtraSavings)
  const simulatedSavingsCapacity = money(currentSavingsCapacity + extraSavings)
  return {
    monthlyAvailableIncome,
    monthlyCostOfLife,
    monthlyDiscretionary,
    currentSavingsCapacity,
    spendingReductionSavings,
    directExtraSavings,
    extraSavings,
    simulatedCostOfLife: money(monthlyCostOfLife - spendingReductionSavings),
    simulatedSavingsCapacity,
    // Savings that did not exist before: what only makes a deficit smaller cannot repay a debt.
    extraDebtPayment: money(
      Math.max(0, simulatedSavingsCapacity) - Math.max(0, currentSavingsCapacity),
    ),
    breakEvenReductionPercent: breakEvenReduction(
      money(currentSavingsCapacity + directExtraSavings),
      monthlyDiscretionary,
    ),
  }
}

/**
 * Compares investment outcomes across the supported planning horizons. What If is a standard
 * simulation: unless a caller deliberately supplies a rate, it uses the central Stock Market
 * default, never the personalized returns of a Your Strategy scenario.
 */
export function calculateInvestmentContributionScenario({
  monthlyContribution = 0,
  currentMonthlyContribution = 0,
  annualReturnPercent = defaultInvestmentReturns.stockMarket,
  startingValue = 0,
} = {}) {
  const rate = normalizeReturn(annualReturnPercent) ?? defaultInvestmentReturns.stockMarket
  return investmentHorizons.map((years) => {
    const startingValueAtHorizon = futureValueOfPrincipal(startingValue, rate, years)
    const projectedValue = money(
      startingValueAtHorizon + futureValueOfMonthlyContributions(monthlyContribution, rate, years),
    )
    const currentPathValue = money(
      startingValueAtHorizon +
        futureValueOfMonthlyContributions(Math.max(0, currentMonthlyContribution), rate, years),
    )
    return {
      years,
      projectedValue,
      currentPathValue,
      difference: calculateProjectionDelta(projectedValue, currentPathValue),
    }
  })
}

/** Compares inflation-adjusted cash safety coverage between baseline and scenario paths. */
export function calculateSafetyCoverageScenario({
  cash = 0,
  currentMonthlyCost = 0,
  simulatedMonthlyCost = 0,
  currentMonthlySavings = 0,
  simulatedMonthlySavings = 0,
  horizonMonths = 12,
  targetMonths = 12,
  cashAnnualReturnPercent = 1,
  inflationAnnualPercent = defaultInflationAnnualPercent,
} = {}) {
  const baselineCost = Math.max(0, Number(currentMonthlyCost) || 0)
  const scenarioCost = Math.max(0, Number(simulatedMonthlyCost) || 0)
  if (!(baselineCost > 0) || !(scenarioCost > 0)) return null
  const months = Math.max(0, Math.round(Number(horizonMonths) || 0))
  const startingCash = Math.max(0, Number(cash) || 0)
  const baselineCash = projectedCashBalance(
    startingCash,
    currentMonthlySavings,
    cashAnnualReturnPercent,
    months,
  )
  const scenarioCash = projectedCashBalance(
    startingCash,
    simulatedMonthlySavings,
    cashAnnualReturnPercent,
    months,
  )
  const inflationFactor = compoundGrowthFactorForMonths(inflationAnnualPercent, months)
  const baselineSafetyMonths = money(baselineCash / (baselineCost * inflationFactor))
  const scenarioSafetyMonths = money(scenarioCash / (scenarioCost * inflationFactor))
  return {
    horizonMonths: months,
    baselineSafetyMonths,
    scenarioSafetyMonths,
    additionalSafetyMonths: Math.max(
      0,
      calculateProjectionDelta(scenarioSafetyMonths, baselineSafetyMonths),
    ),
    alreadyFunded: startingCash / baselineCost >= targetMonths,
  }
}

/** Projected Cash after `months`. A monthly deficit takes it down, never below zero. */
function projectedCashBalance(startingCash, monthlyContribution, annualReturnPercent, months) {
  const contribution = Number(monthlyContribution) || 0
  let balance = Math.max(0, Number(startingCash) || 0)
  for (let month = 0; month < months; month += 1) {
    balance = Math.max(
      0,
      compoundCashBalance({ currentBalance: balance, annualReturnPercent, months: 1 }) + contribution,
    )
  }
  return money(balance)
}

/** Returns the rounded difference between a scenario result and its baseline. */
export function calculateProjectionDelta(scenarioResult = 0, baselineResult = 0) {
  return money((Number(scenarioResult) || 0) - (Number(baselineResult) || 0))
}

/** Calculates future value of end-of-month contributions at an effective annual return. */
function futureValueOfMonthlyContributions(monthlyContribution, annualReturnPercent, years) {
  const contribution = Math.max(0, Number(monthlyContribution) || 0)
  const months = Math.max(0, Math.round(Number(years) * 12))
  const monthlyRate = effectiveMonthlyRateFromAnnualPercent(annualReturnPercent)
  if (!months || !contribution) return 0
  if (!monthlyRate) return money(contribution * months)
  return money(contribution * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate))
}

/** Calculates future value of an opening principal at an effective annual return. */
function futureValueOfPrincipal(principal, annualReturnPercent, years) {
  const value = Math.max(0, Number(principal) || 0)
  const months = Math.max(0, Number(years) || 0) * 12
  return money(value * compoundGrowthFactorForMonths(annualReturnPercent, months))
}

/** Expresses a monthly debt contribution as monthly and annual amounts. */
export function calculateDebtScenario(monthlyAmount = 0) {
  const monthly = money(Math.max(0, Number(monthlyAmount) || 0))
  return { monthly, annual: money(monthly * 12) }
}

/**
 * Reallocates unavailable percentages: Cash goes to investments, and a debt share with no debt to
 * repay is split between Cash and investments in their own ratio, like after a payoff.
 */
export function normalizeStrategyForOptions(strategy, { cash = true, debt = true } = {}) {
  const normalized = normalizeStrategy(strategy) || { ...defaultStrategyScenario.allocation }
  const result = {
    cash: cash ? normalized.cash : 0,
    invest: normalized.invest,
    debt: debt ? normalized.debt : 0,
  }
  const kept = result.cash + result.invest
  if (!debt && normalized.debt > 0) {
    result.cash = kept > 0 ? money((result.cash * 100) / kept) : (cash ? 100 : 0)
    result.invest = money(100 - result.cash)
    return result
  }
  result.invest = money(result.invest + 100 - kept - result.debt)
  return result
}

/** Validates a cash/invest/debt allocation that totals exactly 100 percent. */
function normalizeStrategy(strategy) {
  if (!strategy || typeof strategy !== 'object') return null
  const values = ['cash', 'invest', 'debt'].map((key) => Number(strategy[key]))
  if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100)) return null
  if (Math.abs(values.reduce((sum, value) => sum + value, 0) - 100) >= 0.001) return null
  return { cash: money(values[0]), invest: money(values[1]), debt: money(values[2]) }
}

/**
 * Returns the discretionary reduction required to eliminate negative savings.
 */
function breakEvenReduction(currentSavings, discretionary) {
  if (currentSavings >= 0) return 0
  if (!(discretionary > 0)) return null
  return Math.ceil(((-currentSavings / discretionary) * 100 + Number.EPSILON) * 10) / 10
}

/**
 * Returns a finite annual return with a zero fallback.
 */
function normalizeReturn(value) {
  return normalizeAnnualPercent(value)
}

/**
 * Returns non-negative canonical money with a zero fallback.
 */
function normalizeMoneyInput(value) {
  const number = Number(value)
  return Number.isFinite(number) ? money(Math.min(100000, Math.max(0, number))) : 0
}

