/**
 * Opening state of the dynamic Your Strategy engine, read from the Financial Model for a member scope
 * without changing it: monthly flows, balances, debts with the expense that pays them, and what each
 * class and Cash earn according to their linked income (see `strategy-engine.js` and
 * `strategy-assumptions.js`).
 *
 * Every income is used once. Investment income linked to an asset with a balance becomes the yield of
 * its class; the rest of Income is ordinary, rents included. Investment income without that asset
 * cannot follow a balance: it stays constant and is reported.
 */
import {
  financialYearAvailableIncomeValue,
  financialYearFlowValue,
  financialYearMonthCategoryValue,
  financialYearMonthItemValue,
  financialYearMonthValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { roundMoneyOrZero as money } from '../../../functions/shared/core/money.js'
import {
  buildStrategyStartingPosition,
  isStrategyRealEstateSubcategory,
  modeledRealEstateSeries,
} from '../../../functions/shared/plan/strategy-simulation.js'
import {
  investmentTypeDefinitions,
  strategyClassPaysIncome,
} from '../../../functions/shared/plan/what-if.js'
import { resolveStrategyAssumptions } from '../../../functions/shared/plan/strategy-assumptions.js'
import {
  canHaveRepaymentModel,
  extractPositionItems,
  extractPositionLiabilities,
  modeledRealEstateForPositions,
  strategyDebtInput,
  strategyDebtsForPositions,
  strategyEligibleDebts,
} from './calculation-context.js'
import { listIncomeItems, listRentalIncome } from './dividend-income.js'
import { projectedAssets, splitIncomeByKnownGross } from './investment-income.js'

const sum = (items, value) => items.reduce((total, item) => total + value(item), 0)
const available = ({ annualAmount, disposablePercent }) => (annualAmount * disposablePercent) / 100
const reinvestmentPercent = (items) => {
  const annual = sum(items, ({ annualAmount }) => annualAmount)
  return annual > 0 ? (1 - sum(items, available) / annual) * 100 : null
}

/** Expenses registered for each debt, by debt id: the year's total and its highest month. */
function linkedDebtExpenses(financialYear, memberId) {
  const byDebt = new Map()
  for (const [month, { expenses }] of Object.entries(financialYear?.months || {})) {
    const items = new Map(
      Object.values(expenses?.categories || {}).flatMap(({ subcategories }) =>
        Object.values(subcategories || {}).flatMap(({ items: found }) =>
          Object.entries(found || {}),
        ),
      ),
    )
    const monthTotals = new Map()
    for (const [id, { liabilityId }] of items) {
      if (!liabilityId) continue
      const value = financialYearMonthItemValue(financialYear, month, 'expenses', id, memberId)
      monthTotals.set(liabilityId, (monthTotals.get(liabilityId) || 0) + value)
    }
    for (const [id, value] of monthTotals) {
      const { annual = 0, highest = 0 } = byDebt.get(id) || {}
      byDebt.set(id, { annual: annual + value, highest: Math.max(highest, value) })
    }
  }
  return byDebt
}

/**
 * The monthly payment a linked expense stands for. A loan that starts or ends within the year has fewer
 * than twelve payments, so its annual amount over twelve would be less than what is really paid each
 * month. An expense registered in fewer, larger payments is spread, never below the installment.
 */
function monthlyLinkedPayment({ annual = 0, highest = 0 } = {}, installment) {
  return Math.min(highest, Math.max(annual / 12, installment))
}

/** Assigns every investment income to its class or its Cash account; the rest is `unlinked`. */
function assignInvestmentIncome({ items, assets, cashBalances }) {
  const byClass = Object.fromEntries(investmentTypeDefinitions.map(({ id }) => [id, []]))
  const byAccount = new Map()
  const unlinked = []
  for (const item of items) {
    const asset = assets.get(item.portfolioAssetId)
    // The asset itself needs a balance: another one of its class cannot carry its income.
    if (asset?.value > 0 && strategyClassPaysIncome(asset.assetClass)) {
      byClass[asset.assetClass].push(item)
    } else if (cashBalances.get(item.portfolioAssetId) > 0) {
      byAccount.set(item.portfolioAssetId, [...(byAccount.get(item.portfolioAssetId) || []), item])
    } else unlinked.push(item)
  }
  return { byClass, byAccount, unlinked }
}

/** Each account earns its linked interest or, without it, the return of its own model; never both. */
function linkedCash({ accounts, byAccount, cashAssets }) {
  const models = new Map(cashAssets.map(({ id, detail }) => [id, detail?.cash]))
  const total = sum(accounts, ({ value }) => value)
  if (!(total > 0)) return {}
  const interest = [...byAccount.values()].flat()
  const own = accounts.filter(({ id, value }) => value > 0 && !byAccount.has(id) && models.get(id))
  const modelAnnual = (sign) =>
    sum(
      own,
      ({ id, value }) =>
        Math.max(0, sign * (Number(models.get(id).annualReturnPercent) || 0)) * (value / 100),
    )
  const linkedAnnual = sum(interest, ({ annualAmount }) => annualAmount)
  return {
    linkedNetYieldPercent: interest.length ? (linkedAnnual / total) * 100 : null,
    modelYieldPercent: own.length ? (modelAnnual(1) / total) * 100 : null,
    lossPercent: -(modelAnnual(-1) / total) * 100,
    linkedReinvestmentPercent: reinvestmentPercent(interest),
  }
}

/**
 * @returns `{ opening, assumptions, scenario }`, the input of `projectStrategy` and `prepareStrategy`,
 *   plus `linked` (what the model says of each class), `investmentIncome` (every investment income
 *   item) and `notices`:
 *   - `unlinkedIncome`: `{ annual, reinvestedAnnual, items }`, the investment income kept constant.
 *     Its reinvested part has no asset to go to, so it is not in any total;
 *   - `unlinkedRents`: rents without a property while there are investment properties, so the suggested
 *     appreciation of Real Estate may count them again;
 *   - `unlinkedDebtIds`: debts whose installment stays in Living Expenses and is never released;
 *   - `unmodeledDebts`: debts that could be repaid but have no usable repayment model;
 *   - `models`: property models that could not be calculated, with the name of the property.
 */
export function buildDynamicStrategy({
  financialYear,
  month,
  memberId = 'all',
  scenario,
  cashAssets = [],
  realEstateAssets = [],
  investmentAssets = [],
  asOfDate = null,
  liabilityModels = [],
  resolveCategoryName = () => null,
}) {
  const months = Math.max(1, Math.round(Number(scenario.horizonYears ?? 20) * 12))
  const position = buildStrategyStartingPosition(financialYear, month, memberId)
  const balances = position.investmentBalances
  const accounts = extractPositionItems(financialYear, month, 'assets', {
    categoryIds: ['cash'],
    memberId,
  })

  // Properties. The ones Your Strategy does not project (the home) only change Net Worth.
  const modelWarnings = []
  const series = (assets) =>
    modeledRealEstateSeries({
      assets,
      asOfDate,
      months,
      onWarning: (warning) => modelWarnings.push(warning),
    })
  const properties = modeledRealEstateForPositions({
    financialYear,
    month,
    memberId,
    realEstateAssets,
  })
  const propertyNames = new Map(
    extractPositionItems(financialYear, month, 'assets', { categoryIds: ['real_estate'] }).map(
      ({ id, name }) => [id, name],
    ),
  )
  const isInvestment = ({ subcategoryId }) => isStrategyRealEstateSubcategory(subcategoryId)
  const modeled = scenario.realEstateValuation === 'scenario' ? [] : properties.filter(isInvestment)
  const otherProperties = series(properties.filter((property) => !isInvestment(property)))

  // Income.
  const investmentIncome = listIncomeItems(financialYear, memberId, { categoryId: 'investments' })
  const assets = projectedAssets(financialYear, month, memberId)
  const { byClass, byAccount, unlinked } = assignInvestmentIncome({
    items: investmentIncome,
    assets,
    cashBalances: new Map(accounts.map(({ id, value }) => [id, value])),
  })
  const linked = Object.fromEntries(
    Object.entries(byClass).map(([type, items]) => {
      if (!items.length) return [type, { netYieldPercent: null, reinvestmentPercent: null }]
      const yieldOf = (annual) => (annual / balances[type]) * 100
      const { taxPercent, netOnlyAnnual } = splitIncomeByKnownGross(items, investmentAssets)
      return [
        type,
        {
          netYieldPercent: yieldOf(sum(items, ({ annualAmount }) => annualAmount)),
          netOnlyYieldPercent: yieldOf(netOnlyAnnual),
          reinvestmentPercent: reinvestmentPercent(items),
          taxPercent,
        },
      ]
    }),
  )
  const modeledIds = new Set(modeled.map(({ id }) => id))
  const scenarioRealEstate = balances.realEstate - sum(modeled, ({ currentValue }) => currentValue)
  const rentalIncome = listRentalIncome(financialYear, memberId)
  const rents = rentalIncome.filter(
    ({ propertyAssetId }) =>
      assets.get(propertyAssetId)?.assetClass === 'realEstate' && !modeledIds.has(propertyAssetId),
  )
  linked.realEstate.rentYieldPercent =
    scenarioRealEstate > 0
      ? (sum(rents, ({ annualAmount }) => annualAmount) / scenarioRealEstate) * 100
      : 0
  linked.cash = linkedCash({ accounts, byAccount, cashAssets })

  // Debts, each with the expense that already pays it.
  const expenses = linkedDebtExpenses(financialYear, memberId)
  const liabilities = extractPositionLiabilities(
    financialYear,
    month,
    memberId,
    resolveCategoryName,
  )
  const debts = strategyEligibleDebts(
    strategyDebtsForPositions(liabilities, liabilityModels, memberId),
  )
  const debtInputs = debts.map((debt) => {
    const input = strategyDebtInput(debt, asOfDate)
    return {
      ...input,
      linkedPayment: monthlyLinkedPayment(expenses.get(debt.id), input.monthlyPayment),
    }
  })
  const repaidIds = new Set(debts.map(({ id }) => id))
  // A debt without a balance, whoever owns it, has no payments left: the ones of this year are over.
  const settledIds = new Set(
    extractPositionItems(financialYear, month, 'liabilities')
      .filter(({ value }) => !(value > 0))
      .map(({ id }) => id),
  )
  // Payments that follow the schedule of their debt instead of the average of the year.
  const scheduledExpenses = sum([...expenses], ([id, { annual }]) =>
    repaidIds.has(id) || settledIds.has(id) ? annual : 0,
  )
  const recurringExpenses = money(
    financialYearFlowValue(financialYear, 'expenses', memberId) - scheduledExpenses,
  )
  const otherAssets =
    financialYearMonthValue(financialYear, month, 'assets', memberId) -
    position.cash -
    position.investmentTotal
  const otherLiabilities =
    financialYearMonthValue(financialYear, month, 'liabilities', memberId) -
    sum(debts, ({ balance }) => balance)

  // Parts of the Net Worth that no flow of the strategy changes; only the home has its own model.
  const allRealEstate = financialYearMonthCategoryValue(
    financialYear,
    month,
    'assets',
    'real_estate',
    memberId,
  )
  const homeValue = allRealEstate - balances.realEstate

  return {
    opening: {
      // What Home calls Available Income, without the investment income the engine adds on its own.
      ordinaryIncome:
        (financialYearAvailableIncomeValue(financialYear, memberId) -
          sum(investmentIncome, available)) /
        12,
      unlinkedIncome: sum(unlinked, available) / 12,
      // The expenses that go on, plus the current payment of every debt that is still open.
      costOfLife: recurringExpenses / 12 + sum(debtInputs, ({ linkedPayment }) => linkedPayment),
      cash: position.cash,
      balances,
      debts: debtInputs,
      modeledRealEstate: series(modeled),
      otherNetWorth: Array.from(
        { length: months + 1 },
        (_, index) =>
          otherAssets -
          otherLiabilities +
          (otherProperties ? otherProperties[index] - otherProperties[0] : 0),
      ),
    },
    assumptions: resolveStrategyAssumptions({ scenario, linked }),
    scenario,
    linked,
    investmentIncome,
    /** The debts the strategy repays, with their name and model, in repayment order. */
    debts,
    /** Investment properties with a valuation model, whether or not the scenario follows it. */
    modeledProperties: properties.filter(isInvestment).length,
    /** What Net Worth holds outside the recurrence: `opening.otherNetWorth` split by kind. */
    otherNetWorth: {
      realEstate: Array.from(
        { length: months + 1 },
        (_, index) =>
          homeValue + (otherProperties ? otherProperties[index] - otherProperties[0] : 0),
      ),
      assets: otherAssets - homeValue,
      liabilities: otherLiabilities,
    },
    notices: {
      unlinkedIncome: {
        annual: sum(unlinked, ({ annualAmount }) => annualAmount),
        reinvestedAnnual: sum(unlinked, (item) => item.annualAmount - available(item)),
        items: unlinked,
      },
      unlinkedDebtIds: debts
        .filter(({ id }) => !(expenses.get(id)?.annual > 0))
        .map(({ id }) => id),
      unlinkedRents:
        balances.realEstate > 0 ? rentalIncome.filter((item) => !item.propertyAssetId) : [],
      unmodeledDebts: liabilities.filter(
        (debt) => !repaidIds.has(debt.id) && canHaveRepaymentModel(debt),
      ),
      models: modelWarnings.map((warning) => ({
        ...warning,
        name: propertyNames.get(warning.id) ?? null,
      })),
    },
  }
}
