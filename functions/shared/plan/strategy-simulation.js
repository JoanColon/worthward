/**
 * Simulates allocation strategies from an observed financial position. It projects cash, investments, debt, real estate, inflation, net worth, and coverage while reporting incomplete model warnings.
 */
import {
  currentFinancialMonth,
  financialYearMonthCategoryValue,
} from '../positions/annual-projection.js'
import { calculateAnniversaryRealEstateValuation } from '../assets/real-estate.js'
import { compoundCashBalance } from '../assets/cash.js'
import { addCalendarMonthsClamped, dateInFinancialTimeZone } from '../core/dates.js'
import { roundMoneyOrZero as money } from '../core/money.js'
import {
  compoundGrowthFactorForMonths,
  effectiveMonthlyRateFromAnnualPercent,
} from '../core/rates.js'
import { buildFrenchMortgageScheduleFromBalance } from '../liabilities/mortgage.js'
import { investmentTypeDefinitions, normalizeStrategyForOptions } from './what-if.js'

const INVESTMENT_ASSET_TYPES = Object.freeze({
  brokerage: 'stockMarket',
  pension: 'stockMarket',
  bonds: 'fixedIncome',
  crypto: 'crypto',
  precious_metals: 'other',
  investment_other: 'other',
})

const REAL_ESTATE_ASSET_TYPES = Object.freeze({
  rental_property: 'realEstate',
  land: 'realEstate',
  real_estate_other: 'realEstate',
})

const BUSINESS_ASSET_TYPES = Object.freeze({
  private_business: 'businessEquity',
  business_other: 'businessEquity',
})

const FREEDOM_INVESTMENT_TYPES = Object.freeze([
  'stockMarket',
  'realEstate',
  'fixedIncome',
  'crypto',
  'other',
])

/** Finds the latest month containing observed asset or liability positions. */
export function findLatestObservedPositionMonth(
  financialYear,
  preferredMonth = currentFinancialMonth(),
) {
  const months = financialYear?.months || {}
  if (months[preferredMonth]) return preferredMonth
  const available = Object.keys(months)
    .filter((month) => /^\d{2}$/.test(month) && Number(month) <= Number(preferredMonth))
    .sort()
  return available.at(-1) || Object.keys(months).sort().at(-1) || preferredMonth
}

/** Builds the cash and investment starting balances for a strategy simulation. */
export function buildStrategyStartingPosition(
  financialYear,
  month = findLatestObservedPositionMonth(financialYear),
  memberId = 'all',
) {
  const investmentBalances = {
    stockMarket: 0,
    realEstate: 0,
    fixedIncome: 0,
    crypto: 0,
    businessEquity: 0,
    other: 0,
  }
  addMappedCategory(
    financialYear,
    month,
    'investment',
    INVESTMENT_ASSET_TYPES,
    investmentBalances,
    memberId,
  )
  addMappedCategory(
    financialYear,
    month,
    'real_estate',
    REAL_ESTATE_ASSET_TYPES,
    investmentBalances,
    memberId,
  )
  addMappedCategory(
    financialYear,
    month,
    'business',
    BUSINESS_ASSET_TYPES,
    investmentBalances,
    memberId,
  )
  return {
    month,
    cash: financialYearMonthCategoryValue(financialYear, month, 'assets', 'cash', memberId),
    investmentBalances,
    investmentTotal: money(
      Object.values(investmentBalances).reduce((sum, value) => sum + value, 0),
    ),
  }
}

/**
 * Resolves the inputs of the monthly asset path from a scenario. Shared by the deterministic
 * projection and the Monte Carlo simulation so both always run from the same assumptions.
 */
export function resolveStrategyPathInputs({
  startingPosition,
  scenario,
  simulatedMonthlySavings = 0,
  simulatedMonthlyCost = 0,
  debtAvailable = true,
  debt = null,
  asOfDate = new Date(),
} = {}) {
  const allocation = normalizeStrategyForOptions(scenario?.allocation, {
    cash: true,
    debt: debtAvailable,
  })
  return {
    startingPosition,
    allocation,
    debtPayoff: resolveStrategyDebtPayoff({
      debt,
      monthlyExtraPayment: (Math.max(0, Number(simulatedMonthlySavings) || 0) * allocation.debt) / 100,
      asOfDate,
    }),
    investmentMix: scenario?.investmentMix || {},
    investmentReturns: scenario?.investmentReturns || {},
    cashAnnualReturnPercent: scenario?.cashAnnualReturnPercent || 0,
    inflationAnnualPercent: scenario?.inflationAnnualPercent ?? 2,
    horizonYears: scenario?.horizonYears || 20,
    cashTargetMonths: scenario?.cashTargetMonths || 12,
    monthlySavings: simulatedMonthlySavings,
    monthlyCost: simulatedMonthlyCost,
  }
}

/**
 * Resolves when the debt share of a strategy stops being needed. The share is paid on top of the
 * regular installment (already part of Cost of Life), so it all goes to principal: an amortizable
 * `model` gives the payoff month, and without one the extra payments alone repay the balance.
 * Returns the number of months with a debt contribution and the contribution of the last one, or
 * null when no payoff applies.
 */
export function resolveStrategyDebtPayoff({
  debt = null,
  monthlyExtraPayment = 0,
  asOfDate = new Date(),
} = {}) {
  if (!debt) return null
  const balance = money(Math.max(0, Number(debt.balance) || 0))
  if (!balance) return { months: 0, finalContribution: 0 }
  const extra = Math.max(0, Number(monthlyExtraPayment) || 0)
  if (!(extra > 0)) return null

  if (debt.model) {
    try {
      const schedule = buildFrenchMortgageScheduleFromBalance({
        currentBalance: balance,
        annualInterestRate: debt.model.annualInterestRate,
        monthlyPayment: debt.model.monthlyPayment,
        extraMonthlyPayment: extra,
        asOfDate,
      })
      const usedExtra = schedule.at(-1).payment - money(debt.model.monthlyPayment)
      return {
        months: schedule.length,
        finalContribution: money(Math.min(extra, Math.max(0, usedExtra))),
      }
    } catch {
      // An unusable model is treated like a missing one.
    }
  }

  const months = Math.ceil(balance / extra)
  return { months, finalContribution: money(balance - extra * (months - 1)) }
}

/** Runs the selected allocation strategy from a normalized starting position. */
export function simulateAllocationStrategy(options = {}) {
  const inputs = resolveStrategyPathInputs(options)
  return {
    strategy: projectStrategyAssetPath(inputs),
    allocation: inputs.allocation,
  }
}

/**
 * Projects net worth while combining strategy assets, modeled real estate, and mortgage payoff.
 */
export function calculateStrategyNetWorthProjection({
  currentNetWorth = 0,
  currentAssets = null,
  currentLiabilities = 0,
  currentRealEstate = 0,
  strategy,
  monthlyDebtContribution = 0,
  selectedDebtId = null,
  realEstateAssets = [],
  mortgages = [],
  debtBalance = 0,
  asOfDate = new Date(),
} = {}) {
  const warnings = []
  const startingValue = Number(strategy?.startingValue) || 0
  const monthlyDebt = Math.max(0, Number(monthlyDebtContribution) || 0)
  if (currentAssets == null) {
    return {
      warnings,
      points: (strategy?.points || []).map((point) => {
        const month = Number(point.month || 0)
        const assetChange = (Number(point.value) || 0) - startingValue
        return {
          month,
          value: money(
            Number(currentNetWorth || 0) +
              assetChange +
              extraPrincipalAtMonth(debtBalance, monthlyDebt, month),
          ),
        }
      }),
    }
  }

  const points = strategy?.points || []
  const initialPoint = points[0] || {}
  const initialCash = Number(initialPoint.cash) || 0
  const initialInvestmentValue = Number(initialPoint.investmentValue) || 0
  const initialStrategyRealEstate = Number(initialPoint.investmentBalances?.realEstate) || 0
  const startingInvestments = initialInvestmentValue - initialStrategyRealEstate
  const frozenOtherAssets =
    Number(currentAssets || 0) - initialCash - startingInvestments - Number(currentRealEstate || 0)
  const mortgageSchedules = mortgages.map((mortgage) => {
    const result = mortgageSchedule(
      mortgage,
      mortgage.id === selectedDebtId ? monthlyDebt : 0,
      asOfDate,
    )
    if (result.warning) warnings.push(result.warning)
    return { ...mortgage, schedule: result.schedule }
  })
  // A selected debt without a usable schedule is repaid by the extra payments alone.
  const amortized = mortgageSchedules.some(
    ({ id, schedule }) => id === selectedDebtId && schedule.length,
  )
  const unmodeledBalance = amortized ? 0 : debtBalance
  const projectionPoints = points.map((point) => {
    const month = Number(point.month || 0)
    const cash = Number(point.cash) || 0
    const strategyRealEstate = Number(point.investmentBalances?.realEstate) || 0
    const contributedRealEstate = Number(point.investmentContributionBalances?.realEstate) || 0
    const investments =
      (Number(point.investmentValue) || 0) - strategyRealEstate + contributedRealEstate
    const realEstateChange = realEstateAssets.reduce((sum, asset) => {
      const result = projectedRealEstateChange(asset, month, asOfDate)
      if (result.warning && !warnings.some(({ key }) => key === result.warning.key)) {
        warnings.push(result.warning)
      }
      return sum + result.value
    }, 0)
    const realEstate = Number(currentRealEstate || 0) + realEstateChange
    const modeledDebtReduction = mortgageSchedules.reduce(
      (sum, mortgage) => sum + mortgageReductionAtMonth(mortgage, month),
      0,
    )
    const liabilities = Math.max(
      0,
      Number(currentLiabilities || 0) -
        modeledDebtReduction -
        extraPrincipalAtMonth(unmodeledBalance, monthlyDebt, month),
    )
    const otherAssets = frozenOtherAssets
    const value = cash + investments + realEstate + otherAssets - liabilities
    return {
      month,
      value: money(value),
      breakdown: {
        cash: money(cash),
        investments: money(investments),
        realEstate: money(realEstate),
        otherAssets: money(otherAssets),
        liabilities: money(-liabilities),
      },
    }
  })
  return { points: projectionPoints, warnings }
}

/**
 * Returns the principal repaid by constant extra payments up to a projection month.
 */
function extraPrincipalAtMonth(balance, monthlyPayment, month) {
  return Math.min(Math.max(0, Number(balance) || 0), monthlyPayment * month)
}

/** Returns the deterministic monthly growth factor of one investment type. */
export function deterministicInvestmentGrowthFactor(type, investmentReturns = {}) {
  const defaultReturn =
    investmentTypeDefinitions.find((definition) => definition.id === type)?.returnPercent || 0
  return 1 + effectiveMonthlyRateFromAnnualPercent(Number(investmentReturns[type] ?? defaultReturn))
}

/** Sums the balances of the investment types that count towards Freedom. */
export function sumFreedomInvestableBalances(balances) {
  return FREEDOM_INVESTMENT_TYPES.reduce((sum, type) => sum + (balances[type] || 0), 0)
}

/**
 * Runs the monthly cash and investment recurrence of a strategy. This is the only implementation
 * of that recurrence: the deterministic projection and every Monte Carlo trajectory go through it
 * and differ only in `growthFactorsForMonth`, which returns the growth factor of each investment
 * type for a month (deterministic when omitted). Balances grow before the month's contributions
 * are added. `onMonth` observes unrounded state from month 0; the balance objects are mutated in
 * place between calls. Once `debtPayoff` is reached, the debt share is split between Cash and
 * investments in their own ratio; without `debtPayoff` it is withheld for the whole horizon.
 */
export function walkStrategyAssetPath(
  {
    startingPosition = {},
    allocation = { cash: 0, invest: 100, debt: 0 },
    debtPayoff = null,
    investmentMix = {},
    investmentReturns = {},
    cashAnnualReturnPercent = 0,
    horizonYears = 20,
    monthlySavings = 0,
  } = {},
  { growthFactorsForMonth = null, onMonth = () => {} } = {},
) {
  const months = Math.max(1, Math.round(Number(horizonYears) * 12))
  const savings = Math.max(0, Number(monthlySavings) || 0)
  let cash = Math.max(0, Number(startingPosition.cash) || 0)
  const balances = normalizedStartingBalances(startingPosition.investmentBalances)
  const contributionBalances = normalizedStartingBalances()
  const startingCash = cash
  let cashContributions = 0
  let cashGrowth = 0
  let investmentContributions = 0
  let debtContributions = 0
  const assetShare = allocation.cash + allocation.invest
  const freedCashRatio = assetShare > 0 ? allocation.cash / assetShare : 1
  const constantFactors = growthFactorsForMonth ?
    null :
    Object.fromEntries(
        [...new Set([...Object.keys(balances), ...Object.keys(investmentMix)])].map((type) => [
          type,
          deterministicInvestmentGrowthFactor(type, investmentReturns),
        ]),
      )
  onMonth(0, cash, balances, contributionBalances)

  for (let month = 1; month <= months; month += 1) {
    const cashBeforeGrowth = cash
    cash = compoundCashBalance({
      currentBalance: cash,
      annualReturnPercent: cashAnnualReturnPercent,
      months: 1,
    })
    cashGrowth += cash - cashBeforeGrowth

    const factors = constantFactors || growthFactorsForMonth(month)
    for (const type of Object.keys(balances)) {
      balances[type] *= factors[type]
      contributionBalances[type] *= factors[type]
    }

    const debtShare = (savings * allocation.debt) / 100
    let debtContribution = debtShare
    if (debtPayoff && month >= debtPayoff.months) {
      debtContribution =
        month === debtPayoff.months ? Math.min(debtShare, debtPayoff.finalContribution) : 0
    }
    const freed = debtShare - debtContribution
    const cashContribution = (savings * allocation.cash) / 100 + freed * freedCashRatio
    const investmentContribution = (savings * allocation.invest) / 100 + freed * (1 - freedCashRatio)
    cash += cashContribution
    distributeInvestmentContribution(balances, investmentMix, investmentContribution)
    distributeInvestmentContribution(contributionBalances, investmentMix, investmentContribution)
    cashContributions += cashContribution
    investmentContributions += investmentContribution
    debtContributions += debtContribution

    onMonth(month, cash, balances, contributionBalances)
  }

  return {
    months,
    savings,
    startingCash,
    cash,
    balances,
    cashContributions,
    cashGrowth,
    investmentContributions,
    debtContributions,
  }
}

/** Projects cash and investment balances for each month of a strategy horizon. */
export function projectStrategyAssetPath(inputs = {}) {
  const {
    allocation = { cash: 0, invest: 100, debt: 0 },
    inflationAnnualPercent = 0,
    cashTargetMonths = 12,
  } = inputs
  const nominalMonthlyCost = Math.max(0, Number(inputs.monthlyCost) || 0)
  const initialCashTarget = money(nominalMonthlyCost * cashTargetMonths)
  const horizonMonths = Math.max(1, Math.round(Number(inputs.horizonYears ?? 20) * 12))
  let cashTargetMonth = null
  let startingValue = 0
  const points = []
  const monthlyPoints = []

  const path = walkStrategyAssetPath(inputs, {
    onMonth(month, cash, balances, contributionBalances) {
      const inflationFactor = month ?
        calculateInflationFactorAtMonth(inflationAnnualPercent, month) :
        1
      const cashTarget = month ?
        nominalMonthlyCost * inflationFactor * cashTargetMonths :
        initialCashTarget
      if (!month) {
        startingValue = money(
          cash + Object.values(balances).reduce((sum, value) => sum + value, 0),
        )
      }
      if (cashTargetMonth == null && cashTarget > 0 && cash >= cashTarget) cashTargetMonth = month
      const point = projectionPoint(month, cash, balances, contributionBalances, {
        inflationFactor,
        monthlyCost: nominalMonthlyCost,
        cashTarget,
      })
      monthlyPoints.push(point)
      if (month % 12 === 0 || month === horizonMonths) points.push(point)
    },
  })

  const { cash, balances } = path
  const investmentValue = money(Object.values(balances).reduce((sum, value) => sum + value, 0))
  const finalValue = money(cash + investmentValue)
  const assetContributions = money(path.cashContributions + path.investmentContributions)
  return {
    startingValue,
    finalValue,
    cash: money(cash),
    investmentValue,
    cashContributions: money(path.cashContributions),
    cashGrowth: money(path.cashGrowth),
    investmentContributions: money(path.investmentContributions),
    contributions: assetContributions,
    growth: money(finalValue - startingValue - assetContributions),
    debtContributions: money(path.debtContributions),
    annualDebtContribution: money((path.savings * allocation.debt * 12) / 100),
    initialCashTarget,
    cashTarget: money(
      nominalMonthlyCost *
        calculateInflationFactorAtMonth(inflationAnnualPercent, path.months) *
        cashTargetMonths,
    ),
    cashTargetMonth,
    points,
    monthlyPoints,
    investmentBalances: Object.fromEntries(
      Object.entries(balances).map(([type, value]) => [type, money(value)]),
    ),
  }
}

/**
 * Creates point metadata for a projected result.
 */
function projectionPoint(
  month,
  cash,
  balances,
  investmentContributionBalances,
  { inflationFactor, monthlyCost, cashTarget },
) {
  const investmentValue = Object.values(balances).reduce((sum, value) => sum + value, 0)
  const investableValue = sumFreedomInvestableBalances(balances)
  return {
    month,
    value: money(cash + investmentValue),
    cash: money(cash),
    investmentValue: money(investmentValue),
    investmentBalances: Object.fromEntries(
      Object.entries(balances).map(([type, value]) => [type, money(value)]),
    ),
    investmentContributionBalances: Object.fromEntries(
      Object.entries(investmentContributionBalances).map(([type, value]) => [type, money(value)]),
    ),
    investableValue: money(investableValue),
    inflationFactor: money(inflationFactor),
    monthlyCost: money(monthlyCost),
    annualCost: money(monthlyCost * 12),
    inflationAdjustedMonthlyCost: money(monthlyCost * inflationFactor),
    inflationAdjustedAnnualCost: money(monthlyCost * 12 * inflationFactor),
    cashTarget: money(cashTarget),
    realValue: calculatePresentValue(cash + investmentValue, inflationFactor),
    realCash: calculatePresentValue(cash, inflationFactor),
    realInvestmentValue: calculatePresentValue(investmentValue, inflationFactor),
    realInvestableValue: calculatePresentValue(investableValue, inflationFactor),
  }
}

/**
 * Calculates modeled property-value change at a projection month.
 */
function projectedRealEstateChange(asset, month, asOfDate) {
  const model = asset?.model || {}
  if (!month) return { value: 0, warning: null }
  try {
    if (model.schemaVersion !== 2) throw new RangeError('Unsupported real estate model version')
    const projectedValue = calculateAnniversaryRealEstateValuation(
      model,
      addCalendarMonthsClamped(dateString(asOfDate), month),
    )
    const modeledCurrentValue = calculateAnniversaryRealEstateValuation(model, dateString(asOfDate))
    return { value: projectedValue - modeledCurrentValue, warning: null }
  } catch (error) {
    return {
      value: 0,
      warning: projectionWarning(
        `real-estate:${asset?.id || asset?.itemName || 'unknown'}`,
        'real_estate',
        asset?.id || null,
        error,
      ),
    }
  }
}

/**
 * Builds a simulation mortgage schedule and captures model failures as warnings.
 */
function mortgageSchedule(mortgage, extraMonthlyPayment, asOfDate) {
  try {
    return {
      schedule: buildFrenchMortgageScheduleFromBalance({
        currentBalance: mortgage.currentBalance,
        annualInterestRate: mortgage.annualInterestRate,
        monthlyPayment: mortgage.monthlyPayment,
        extraMonthlyPayment,
        asOfDate,
        startDate: mortgage.startDate,
      }),
      warning: null,
    }
  } catch (error) {
    return {
      schedule: [],
      warning: projectionWarning(
        `mortgage:${mortgage?.id || 'unknown'}`,
        'mortgage',
        mortgage?.id || null,
        error,
      ),
    }
  }
}

/**
 * Returns cumulative mortgage principal reduction at a projection month.
 */
function mortgageReductionAtMonth(mortgage, month) {
  const currentBalance = Math.max(0, Number(mortgage.currentBalance) || 0)
  if (!month || !mortgage.schedule.length) return 0
  const payment = mortgage.schedule[Math.min(month, mortgage.schedule.length) - 1]
  const remainingBalance = month >= mortgage.schedule.length ? 0 : payment.remainingBalance
  return Math.max(0, currentBalance - remainingBalance)
}

/**
 * Returns the YYYY-MM-DD portion of a date value.
 */
function dateString(value) {
  return value instanceof Date ?
    dateInFinancialTimeZone(value) :
    String(value || '').slice(0, 10)
}

/**
 * Builds a stable warning for an incomplete projected model.
 */
function projectionWarning(key, type, id, error) {
  return {
    key,
    type,
    id,
    message: error?.message || 'The projection could not be calculated',
  }
}

/** Returns the compound inflation factor at a zero-based projection month. */
export function calculateInflationFactorAtMonth(annualPercent = 0, month = 0) {
  return compoundGrowthFactorForMonths(annualPercent, month)
}

/** Converts a future nominal amount to present purchasing power. */
export function calculatePresentValue(value, inflationFactor = 1) {
  const factor = Math.max(1, Number(inflationFactor) || 1)
  return money((Number(value) || 0) / factor)
}

/** Calculates inflation-adjusted coverage metrics for projected liquid assets. */
export function calculateInflationAdjustedCoverage({
  projectedValue = 0,
  currentPeriodCost = 0,
  annualInflationPercent = 0,
  month = 0,
} = {}) {
  const cost = Math.max(0, Number(currentPeriodCost) || 0)
  if (!(cost > 0)) return 0
  const realValue = calculatePresentValue(
    projectedValue,
    calculateInflationFactorAtMonth(annualInflationPercent, month),
  )
  return money(realValue / cost)
}

/**
 * Projects net investable wealth from the canonical current value while
 * applying the simulated change in gross investable assets. This keeps the
 * projection's month zero aligned with the current Freedom calculation.
 */
export function calculateProjectedNetInvestableWealth({
  currentNetInvestableWealth = 0,
  currentGrossInvestableWealth = 0,
  projectedGrossInvestableWealth = 0,
} = {}) {
  return money(
    Math.max(
      0,
      Number(currentNetInvestableWealth || 0) +
        Number(projectedGrossInvestableWealth || 0) -
        Number(currentGrossInvestableWealth || 0),
    ),
  )
}

/** Returns the first projected month that reaches an inflation-adjusted coverage target. */
export function findCoverageTargetMonth({
  monthlyPoints = [],
  currentNetInvestableWealth = 0,
  currentGrossInvestableWealth = 0,
  currentPeriodCost = 0,
  annualInflationPercent = 0,
  target = 0,
} = {}) {
  if (!(Number(currentPeriodCost) > 0) || !(Number(target) > 0)) return null
  const reached = monthlyPoints.find(({ month, cash, investableValue }) => {
    const projectedValue = calculateProjectedNetInvestableWealth({
      currentNetInvestableWealth,
      currentGrossInvestableWealth,
      projectedGrossInvestableWealth: Number(cash || 0) + Number(investableValue || 0),
    })
    return (
      calculateInflationAdjustedCoverage({
        projectedValue,
        currentPeriodCost,
        annualInflationPercent,
        month,
      }) >= target
    )
  })
  return reached?.month ?? null
}

/**
 * Adds mapped category to the target aggregate.
 */
function addMappedCategory(financialYear, month, categoryId, mapping, target, memberId) {
  const subcategories =
    financialYear?.months?.[month]?.assets?.categories?.[categoryId]?.subcategories || {}
  for (const [subcategoryId, subcategory] of Object.entries(subcategories)) {
    const type = mapping[subcategoryId]
    if (type) {
      const value =
        memberId && memberId !== 'all' ? subcategory?.memberValues?.[memberId] : subcategory?.total
      target[type] += Number(value) || 0
    }
  }
}

/**
 * Returns canonical non-negative balances for every investment type.
 */
function normalizedStartingBalances(input = {}) {
  return Object.fromEntries(
    ['stockMarket', 'realEstate', 'fixedIncome', 'crypto', 'businessEquity', 'other'].map(
      (type) => [type, Math.max(0, Number(input?.[type]) || 0)],
    ),
  )
}

/**
 * Allocates a contribution across balances using the configured mix.
 */
function distributeInvestmentContribution(balances, mix, amount) {
  const entries = Object.entries(mix).filter(([, value]) => Number(value?.allocation) > 0)
  const targetEntries = entries.length ?
    entries :
    [['stockMarket', { allocation: 100 }]]
  for (const [type, value] of targetEntries) {
    balances[type] = (balances[type] || 0) + (amount * Number(value.allocation)) / 100
  }
}

