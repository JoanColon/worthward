/**
 * Simulates allocation strategies from an observed financial position. It projects cash, investments, debt, real estate, inflation, net worth, and coverage while reporting incomplete model warnings.
 */
import {
  currentFinancialMonth,
  financialYearMonthCategoryValue,
} from '../positions/annual-projection.js'
import { calculateRealEstateValuation } from '../assets/real-estate.js'
import { compoundCashBalance } from '../assets/cash.js'
import { addCalendarMonthsClamped, dateInFinancialTimeZone } from '../core/dates.js'
import { roundMoneyOrZero as money } from '../core/money.js'
import {
  compoundGrowthFactorForMonths,
  effectiveMonthlyReturnRateFromAnnualPercent,
} from '../core/rates.js'
import { INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS } from '../positions/available-wealth.js'
import { buildDebtPayoffPlan } from './debt-payoff-plan.js'
import { investmentTypeDefinitions, normalizeStrategyForOptions } from './what-if.js'

const INVESTMENT_ASSET_TYPES = Object.freeze({
  brokerage: 'stockMarket',
  pension: 'stockMarket',
  bonds: 'fixedIncome',
  crypto: 'crypto',
  precious_metals: 'other',
  investment_other: 'other',
})

// The investment real estate of Available Wealth, from its single classifier.
const REAL_ESTATE_ASSET_TYPES = Object.freeze(
  Object.fromEntries(INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS.map((id) => [id, 'realEstate'])),
)

/**
 * Investment type an asset subcategory belongs to in the projections (`null` for what Your Strategy
 * does not project, such as the primary home). Retirement Sustainability and the income that each
 * type pays read it to assign portfolios and properties to their class.
 */
export function strategyInvestmentTypeForAsset(categoryId, subcategoryId) {
  const types = {
    investment: INVESTMENT_ASSET_TYPES,
    real_estate: REAL_ESTATE_ASSET_TYPES,
    business: BUSINESS_ASSET_TYPES,
  }[categoryId]
  return types?.[subcategoryId] || null
}

/** Whether a Real estate subcategory is an investment property, which Your Strategy projects. */
export function isStrategyRealEstateSubcategory(subcategoryId) {
  return Object.hasOwn(REAL_ESTATE_ASSET_TYPES, subcategoryId)
}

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
  simulatedSavingsCapacity = simulatedMonthlySavings,
  debts = [],
  asOfDate = null,
} = {}) {
  // A debt is available when the plan can amortize at least one of the debts it receives.
  const allocation = normalizeStrategyForOptions(scenario?.allocation, {
    cash: true,
    debt: buildDebtPayoffPlan({ debts, months: 0 }).order.length > 0,
  })
  const horizonYears = scenario?.horizonYears || 20
  const monthlySavings = Math.max(0, Number(simulatedMonthlySavings) || 0)
  const months = Math.max(1, Math.round(Number(horizonYears) * 12))
  const debtPlan = buildDebtPayoffPlan({
    debts,
    monthlyExtraPayment: (monthlySavings * allocation.debt) / 100,
    months,
  })
  return {
    startingPosition,
    // Computed once: every Monte Carlo trajectory walks the same deterministic property values.
    modeledRealEstate: modeledRealEstateSeries({
      assets: startingPosition?.modeledRealEstate,
      asOfDate,
      months,
    }),
    allocation,
    debtPlan,
    freedInstallments: resolveFreedInstallments({
      debtPlan,
      mode: scenario?.freedDebtPayments,
      monthlyCost: simulatedMonthlyCost,
      savingsCapacity: simulatedSavingsCapacity,
    }),
    investmentMix: scenario?.investmentMix || {},
    investmentReturns: scenario?.investmentReturns || {},
    investmentReinvestedYields: scenario?.investmentReinvestedYields || {},
    cashAnnualReturnPercent: scenario?.cashAnnualReturnPercent || 0,
    inflationAnnualPercent: scenario?.inflationAnnualPercent ?? 2,
    horizonYears,
    cashTargetMonths: scenario?.cashTargetMonths || 12,
    monthlySavings: simulatedMonthlySavings,
    monthlyCost: simulatedMonthlyCost,
  }
}

/**
 * What happens to the regular installments once every debt is repaid. With `save` they stop being
 * Cost of Life from the month after the last payment and are saved instead; with `spend` (the
 * default) Cost of Life does not change because the money goes to other expenses. Returns `null`
 * when nothing changes. `monthlySavings` is the increase of the savings, which never go below zero:
 * a freed installment first covers a deficit, if there is one.
 */
export function resolveFreedInstallments({
  debtPlan = null,
  mode = 'spend',
  monthlyCost = 0,
  savingsCapacity = 0,
} = {}) {
  if (mode !== 'save' || debtPlan?.allPaidMonth == null) return null
  const installments = Math.min(
    Math.max(0, Number(debtPlan.installmentTotal) || 0),
    Math.max(0, Number(monthlyCost) || 0),
  )
  if (!(installments > 0)) return null
  const capacity = Number(savingsCapacity) || 0
  return {
    fromMonth: debtPlan.allPaidMonth + 1,
    monthlyCostReduction: money(installments),
    monthlySavings: money(Math.max(0, capacity + installments) - Math.max(0, capacity)),
  }
}

/**
 * Monthly Cost of Life of each projection month, in today's money (inflation is applied to it
 * afterwards). It only changes when `freedInstallments` removes the repaid installments.
 */
export function strategyMonthlyCosts({ monthlyCost = 0, freedInstallments = null, months = 0 } = {}) {
  const base = Math.max(0, Number(monthlyCost) || 0)
  return Array.from({ length: Math.max(0, Math.round(Number(months) || 0)) + 1 }, (_, month) =>
    freedInstallments && month >= freedInstallments.fromMonth ?
      Math.max(0, base - freedInstallments.monthlyCostReduction) :
      base,
  )
}

/** Runs the selected allocation strategy from a normalized starting position. */
export function simulateAllocationStrategy(options = {}) {
  const inputs = resolveStrategyPathInputs(options)
  return {
    strategy: projectStrategyAssetPath(inputs),
    allocation: inputs.allocation,
    debtPlan: inputs.debtPlan,
    monthlyCosts: strategyMonthlyCosts({
      monthlyCost: inputs.monthlyCost,
      freedInstallments: inputs.freedInstallments,
      months: Math.max(1, Math.round(Number(inputs.horizonYears) * 12)),
    }),
  }
}

/**
 * Principal repaid by a debt plan up to a projection month. Beyond the plan's horizon the last value
 * is kept.
 */
export function debtPlanReductionAtMonth(debtPlan, month) {
  let total = 0
  for (const debt of Object.values(debtPlan?.debts || {})) {
    const { reductions } = debt
    total += reductions[Math.min(Math.max(0, month), reductions.length - 1)] || 0
  }
  return money(total)
}

/** Warnings of the debts a plan could not amortize, in the shape of the other projection warnings. */
function debtPlanWarnings(debtPlan) {
  return (debtPlan?.failed || []).map(({ id, message }) =>
    projectionWarning(`mortgage:${id}`, 'mortgage', id, { message }),
  )
}

/**
 * Projects net worth while combining strategy assets, modeled real estate, and the repayment of
 * every debt of `debtPlan`. Debts outside the plan keep their balance.
 */
export function calculateStrategyNetWorthProjection({
  currentNetWorth = 0,
  currentAssets = null,
  currentLiabilities = 0,
  currentRealEstate = 0,
  strategy,
  debtPlan = null,
  realEstateAssets = [],
  asOfDate = new Date(),
} = {}) {
  const warnings = debtPlanWarnings(debtPlan)
  const startingValue = Number(strategy?.startingValue) || 0
  if (currentAssets == null) {
    return {
      warnings,
      points: (strategy?.points || []).map((point) => {
        const month = Number(point.month || 0)
        const assetChange = (Number(point.value) || 0) - startingValue
        return {
          month,
          value: money(
            Number(currentNetWorth || 0) + assetChange + debtPlanReductionAtMonth(debtPlan, month),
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
  const projectionPoints = points.map((point) => {
    const month = Number(point.month || 0)
    const cash = Number(point.cash) || 0
    const strategyRealEstate = Number(point.investmentBalances?.realEstate) || 0
    const investments = (Number(point.investmentValue) || 0) - strategyRealEstate
    // Investment properties are part of the strategy path, so Net Worth reads the same balance as
    // Investments and Freedom. The other modeled properties (the primary home) follow their model.
    const realEstateChange = realEstateAssets.reduce((sum, asset) => {
      const result = projectedRealEstateChange(asset, month, asOfDate)
      if (result.warning && !warnings.some(({ key }) => key === result.warning.key)) {
        warnings.push(result.warning)
      }
      return isStrategyRealEstateSubcategory(asset.subcategoryId) ? sum : sum + result.value
    }, 0)
    const realEstate =
      Number(currentRealEstate || 0) - initialStrategyRealEstate + realEstateChange + strategyRealEstate
    const liabilities = Math.max(
      0,
      Number(currentLiabilities || 0) - debtPlanReductionAtMonth(debtPlan, month),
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
 * Monte Carlo helper for Net Worth. Of the Net Worth of `calculateStrategyNetWorthProjection`
 * (detailed path, with `currentAssets`) only the investments outside Real estate depend on the
 * random growth: cash, modeled real estate, other assets and liabilities are deterministic. Returns,
 * per month of `strategyPoints`, the Net Worth minus that investment value, so a trajectory's Net
 * Worth is `fixedValues[month] + (investments - real estate balance)`.
 */
export function calculateStrategyNetWorthFixedValues({ netWorthPoints, strategyPoints }) {
  return strategyPoints.map((point, index) => {
    const investments =
      (Number(point.investmentValue) || 0) - (Number(point.investmentBalances?.realEstate) || 0)
    return Number(netWorthPoints[index]?.value || 0) - investments
  })
}

/** Returns the deterministic monthly growth factor of one investment type. */
export function deterministicInvestmentGrowthFactor(type, investmentReturns = {}) {
  const defaultReturn =
    investmentTypeDefinitions.find((definition) => definition.id === type)?.returnPercent || 0
  // Signed: an effective return below zero (appreciation lower than the income paid out) is a loss.
  return 1 + effectiveMonthlyReturnRateFromAnnualPercent(Number(investmentReturns[type] ?? defaultReturn))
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
 * place between calls. The debt share pays the debts of `debtPlan` (see `buildDebtPayoffPlan`) while
 * there is any; whatever it does not pay in a month is split between Cash and investments in their
 * own ratio, from the first month if there is no plan. The installments `freedInstallments`
 * releases are saved the same way.
 */
export function walkStrategyAssetPath(
  {
    startingPosition = {},
    modeledRealEstate = null,
    allocation = { cash: 0, invest: 100, debt: 0 },
    debtPlan = null,
    freedInstallments = null,
    investmentMix = {},
    investmentReturns = {},
    investmentReinvestedYields = {},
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
  // Money put into each class, never grown: what raises the cost basis of the position.
  const contributedBalances = normalizedStartingBalances()
  const startingCash = cash
  let cashContributions = 0
  let cashGrowth = 0
  let investmentContributions = 0
  let freedomInvestmentContributions = 0
  let debtContributions = 0
  const freedomMixShare = freedomShareOfInvestmentMix(investmentMix)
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
  onMonth(0, cash, balances, contributionBalances, contributedBalances)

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
      // Income that stays in the position is part of its return: it is money put in, so it raises the
      // cost basis, unlike market appreciation. Measured on the balance the month starts with.
      contributedBalances[type] +=
        (balances[type] * (Number(investmentReinvestedYields[type]) || 0)) / 1200
      if (type === 'realEstate' && modeledRealEstate) {
        // The properties that follow their own model are worth exactly what it says, whatever the
        // scenario assumes; only the rest of Real estate (and its contributions) grows by it.
        const rest = Math.max(0, balances.realEstate - modeledRealEstate[month - 1])
        balances.realEstate = rest * factors.realEstate + modeledRealEstate[month]
      } else {
        balances[type] *= factors[type]
      }
      contributionBalances[type] *= factors[type]
    }

    const debtShare = (savings * allocation.debt) / 100
    const debtContribution = Math.min(debtShare, Number(debtPlan?.extraPayments?.[month]) || 0)
    const releasedInstallments =
      freedInstallments && month >= freedInstallments.fromMonth ? freedInstallments.monthlySavings : 0
    const freed = debtShare - debtContribution + releasedInstallments
    const cashContribution = (savings * allocation.cash) / 100 + freed * freedCashRatio
    const investmentContribution = (savings * allocation.invest) / 100 + freed * (1 - freedCashRatio)
    cash += cashContribution
    distributeInvestmentContribution(balances, investmentMix, investmentContribution)
    distributeInvestmentContribution(contributionBalances, investmentMix, investmentContribution)
    distributeInvestmentContribution(contributedBalances, investmentMix, investmentContribution)
    cashContributions += cashContribution
    investmentContributions += investmentContribution
    freedomInvestmentContributions += investmentContribution * freedomMixShare
    debtContributions += debtContribution

    onMonth(month, cash, balances, contributionBalances, contributedBalances)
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
    freedomInvestmentContributions,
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
  const horizonMonths = Math.max(1, Math.round(Number(inputs.horizonYears ?? 20) * 12))
  const monthlyCosts = strategyMonthlyCosts({
    monthlyCost: inputs.monthlyCost,
    freedInstallments: inputs.freedInstallments,
    months: horizonMonths,
  })
  const initialCashTarget = money(monthlyCosts[0] * cashTargetMonths)
  let cashTargetMonth = null
  let startingValue = 0
  let startingInvestmentValue = 0
  const points = []
  const monthlyPoints = []

  const path = walkStrategyAssetPath(inputs, {
    onMonth(month, cash, balances, contributionBalances, contributedBalances) {
      const inflationFactor = month ?
        calculateInflationFactorAtMonth(inflationAnnualPercent, month) :
        1
      const cashTarget = month ?
        monthlyCosts[month] * inflationFactor * cashTargetMonths :
        initialCashTarget
      if (!month) {
        startingInvestmentValue = Object.values(balances).reduce((sum, value) => sum + value, 0)
        startingValue = money(cash + startingInvestmentValue)
      }
      if (cashTargetMonth == null && cashTarget > 0 && cash >= cashTarget) cashTargetMonth = month
      const point = projectionPoint(
        month,
        cash,
        balances,
        contributionBalances,
        contributedBalances,
        { inflationFactor, monthlyCost: monthlyCosts[month], cashTarget },
      )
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
    // What was added to Cash and to the investments Freedom counts (Business equity is not one).
    availableWealthContributions: money(
      path.cashContributions + path.freedomInvestmentContributions,
    ),
    contributions: assetContributions,
    // Cash interest is `cashGrowth`; this is the growth of the investments alone, so that
    // initial + contributions + growth equals the final value of each side.
    investmentGrowth: money(
      Object.values(balances).reduce((sum, value) => sum + value, 0) -
        startingInvestmentValue -
        path.investmentContributions,
    ),
    debtContributions: money(path.debtContributions),
    annualDebtContribution: money((path.savings * allocation.debt * 12) / 100),
    initialCashTarget,
    cashTarget: money(
      monthlyCosts[path.months] *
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
  contributedBalances,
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
    // Cumulative contributions by class since month 0, without growth (cost basis of the new money).
    investmentContributedBalances: Object.fromEntries(
      Object.entries(contributedBalances).map(([type, value]) => [type, money(value)]),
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
    const projectedValue = calculateRealEstateValuation(
      model,
      addCalendarMonthsClamped(dateString(asOfDate), month),
    )
    const modeledCurrentValue = calculateRealEstateValuation(model, dateString(asOfDate))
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
 * Month-by-month value of the investment properties that follow their own valuation model: the
 * observed value today plus the change the model projects. `null` when there are none. Month `m` is
 * `asOfDate` plus `m` calendar months, the same date every other projection uses.
 */
export function modeledRealEstateSeries({ assets = [], asOfDate = null, months = 0 } = {}) {
  if (!assets?.length) return null
  const series = Array.from({ length: months + 1 }, () => 0)
  for (const asset of assets) {
    for (let month = 0; month <= months; month += 1) {
      series[month] +=
        (Number(asset.currentValue) || 0) + projectedRealEstateChange(asset, month, asOfDate).value
    }
  }
  return series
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
 * Available Wealth of a projection point: the Cash and the Freedom investments of that month, gross.
 * No liability is subtracted and repaying principal does not raise it; installments that are saved
 * do, because they go to Cash or investments. Month 0 equals `availableWealthAt` of the snapshot.
 */
export function availableWealthOfPoint({ cash = 0, investableValue = 0 } = {}) {
  return money(Math.max(0, (Number(cash) || 0) + (Number(investableValue) || 0)))
}

/**
 * Returns the first projected month that reaches an inflation-adjusted coverage target.
 * `periodCosts[month]` is the annual Cost of Life of that month in today's money; without it
 * `currentPeriodCost` applies to every month.
 */
export function findCoverageTargetMonth({
  monthlyPoints = [],
  currentPeriodCost = 0,
  annualInflationPercent = 0,
  target = 0,
  periodCosts = [],
} = {}) {
  if (!(Number(currentPeriodCost) > 0) || !(Number(target) > 0)) return null
  const reached = monthlyPoints.find(
    (point) =>
      calculateInflationAdjustedCoverage({
        projectedValue: availableWealthOfPoint(point),
        currentPeriodCost: periodCosts[point.month] ?? currentPeriodCost,
        annualInflationPercent,
        month: point.month,
      }) >= target,
  )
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
 * Share of an investment contribution that ends up in the types Freedom counts. It reads the mix the
 * same way `distributeInvestmentContribution` spreads the money (allocation / 100 of each type).
 */
function freedomShareOfInvestmentMix(mix) {
  const entries = Object.entries(mix || {}).filter(([, value]) => Number(value?.allocation) > 0)
  // Without a mix the contribution goes to the stock market, as `distributeInvestmentContribution` does.
  const targets = entries.length ? entries : [['stockMarket', { allocation: 100 }]]
  return targets
    .filter(([type]) => FREEDOM_INVESTMENT_TYPES.includes(type))
    .reduce((sum, [, value]) => sum + Number(value.allocation) / 100, 0)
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

