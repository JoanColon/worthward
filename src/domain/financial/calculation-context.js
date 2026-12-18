import {
  financialYearMonthCategoryValue,
  financialYearMonthValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { moneyForOwnershipScope } from '../../../functions/shared/core/ownership.js'
import { remainingContractualPayments } from '../../../functions/shared/liabilities/mortgage.js'
import { buildDebtPayoffPlan } from '../../../functions/shared/plan/debt-payoff-plan.js'
import { buildStrategyStartingPosition } from '../../../functions/shared/plan/strategy-simulation.js'
import { calculateWeightedCashAnnualReturn } from '../../../functions/shared/assets/cash.js'

function extractPositionItems(
  financialYear,
  month,
  section,
  { categoryIds = null, memberId = 'all' } = {},
) {
  const allowedCategories = categoryIds ? new Set(categoryIds) : null
  const categories = financialYear?.months?.[month]?.[section]?.categories || {}
  return Object.entries(categories).flatMap(([categoryId, category]) => {
    if (allowedCategories && !allowedCategories.has(categoryId)) return []
    return Object.entries(category?.subcategories || {}).flatMap(([subcategoryId, subcategory]) => {
      const items = Object.entries(subcategory?.items || {})
      if (items.length) {
        return items.map(([id, item]) => ({
          id,
          categoryId,
          subcategoryId,
          name: item.itemName || null,
          value: scopedPositionValue(item, memberId),
        }))
      }
      return [
        {
          id: subcategoryId,
          categoryId,
          subcategoryId,
          name: null,
          value: scopedPositionValue(subcategory, memberId),
        },
      ]
    })
  })
}

export function extractPositionLiabilities(
  financialYear,
  month,
  memberId = 'all',
  resolveCategoryName = () => null,
) {
  return extractPositionItems(financialYear, month, 'liabilities', { memberId })
    .map(({ value, ...liability }) => ({
      ...liability,
      name: liability.name || resolveCategoryName(liability.categoryId),
      balance: value,
    }))
    .filter(({ balance }) => balance > 0)
    .sort((left, right) => right.balance - left.balance)
}

/**
 * The real-estate assets that have a valuation model, with their observed, ownership-scoped value
 * in `month`. Shared by the starting position of a simulation and the Net Worth projection.
 */
export function modeledRealEstateForPositions({
  financialYear,
  month,
  memberId = 'all',
  realEstateAssets = [],
} = {}) {
  const assetPositions = new Map(
    extractPositionItems(financialYear, month, 'assets', {
      categoryIds: ['real_estate'],
      memberId,
    }).map((item) => [item.id, item.value]),
  )
  return realEstateAssets
    .filter(({ id, detail }) => id && detail?.realEstate && assetPositions.has(id))
    .map((asset) => {
      const model = asset.detail.realEstate
      return {
        id: asset.id,
        subcategoryId: asset.subcategoryId,
        currentValue: assetPositions.get(asset.id),
        model: {
          ...model,
          purchasePrice: moneyForOwnershipScope(model.purchasePrice, asset.ownership, memberId),
        },
      }
    })
    .filter(({ currentValue }) => currentValue > 0)
}

export function buildStrategyCalculationContext({
  financialYear,
  month,
  memberId = 'all',
  realEstateAssets = [],
  cashAssets = [],
} = {}) {
  return {
    startingPosition: buildStrategyStartingPosition(financialYear, month, memberId),
    suggestedCashAnnualReturnPercent: calculateScopedCashAnnualReturn({
      financialYear,
      month,
      memberId,
      cashAssets,
    }),
    currentAssets: financialYearMonthValue(financialYear, month, 'assets', memberId),
    currentLiabilities: financialYearMonthValue(financialYear, month, 'liabilities', memberId),
    currentNetWorth: financialYearMonthValue(financialYear, month, 'netWorth', memberId),
    currentRealEstate: financialYearMonthCategoryValue(
      financialYear,
      month,
      'assets',
      'real_estate',
      memberId,
    ),
    liabilities: extractPositionLiabilities(financialYear, month, memberId),
    modeledRealEstateAssets: modeledRealEstateForPositions({
      financialYear,
      month,
      memberId,
      realEstateAssets,
    }),
  }
}

/** Uses observed, ownership-scoped Cash positions as weights for their optional L3 returns. */
export function calculateScopedCashAnnualReturn(options = {}) {
  return calculateScopedCashModelReturn(options) ?? 0
}

/**
 * The Cash return of the financial model: the balance-weighted return of the accounts. `null` when
 * no account in scope has a return model, which is different from a model that returns 0%.
 */
export function calculateScopedCashModelReturn({
  financialYear,
  month,
  memberId = 'all',
  cashAssets = [],
} = {}) {
  const modelsById = new Map(cashAssets.map((asset) => [asset.id, asset]))
  const positions = extractPositionItems(financialYear, month, 'assets', {
    categoryIds: ['cash'],
    memberId,
  }).map(({ id, value }) => ({
    balance: value,
    hasModel: Boolean(modelsById.get(id)?.detail?.cash),
    annualReturnPercent: modelsById.get(id)?.detail?.cash?.annualReturnPercent ?? 0,
  }))
  if (!positions.some(({ balance, hasModel }) => balance > 0 && hasModel)) return null
  return calculateWeightedCashAnnualReturn(positions)
}

/**
 * The annual appreciation of the investment properties that follow their valuation model, weighted
 * by value. Informative: the projection values each property by its own model. `null` when none.
 */
export function calculateModeledRealEstateReturn(modeledAssets = []) {
  const total = modeledAssets.reduce((sum, { currentValue }) => sum + currentValue, 0)
  if (!(total > 0)) return null
  return (
    modeledAssets.reduce(
      (sum, { currentValue, model }) => sum + currentValue * Number(model.annualAppreciationRate),
      0,
    ) / total
  )
}

export function modeledLiabilitiesForPositions(
  positionLiabilities = [],
  modelLiabilities = [],
  memberId = 'all',
) {
  const positionsById = new Map(positionLiabilities.map((liability) => [liability.id, liability]))
  return modelLiabilities.flatMap((model) => {
    const position = positionsById.get(model.id)
    if (!position) return []
    const mortgage = model.detail?.mortgage
    return [
      {
        ...model,
        balance: position.balance,
        name: position.name || model.itemName || null,
        ...(mortgage
          ? {
              detail: {
                ...model.detail,
                mortgage: {
                  ...mortgage,
                  originalPrincipal: moneyForOwnershipScope(
                    mortgage.originalPrincipal,
                    model.ownership,
                    memberId,
                  ),
                  monthlyPayment: moneyForOwnershipScope(
                    mortgage.monthlyPayment,
                    model.ownership,
                    memberId,
                  ),
                },
              },
            }
          : {}),
      },
    ]
  })
}

/**
 * Debts a Your Strategy scenario can repay: every position liability, with its amortization model
 * attached when it has one. Modeled debts come first.
 */
export function strategyDebtsForPositions(
  positionLiabilities = [],
  modelLiabilities = [],
  memberId = 'all',
) {
  const modeled = modeledLiabilitiesForPositions(positionLiabilities, modelLiabilities, memberId)
  const modeledIds = new Set(modeled.map(({ id }) => id))
  return [...modeled, ...positionLiabilities.filter(({ id }) => !modeledIds.has(id))]
}

/** Credit cards revolve and have no fixed repayment, so a strategy never repays them. */
const STRATEGY_EXCLUDED_DEBT_CATEGORY_IDS = new Set(['credit_card_debt'])

/** The part of a debt the repayment plan needs. */
export function strategyDebtInput(debt, asOfDate = null) {
  const mortgage = debt?.detail?.mortgage
  const input = {
    id: debt.id,
    balance: debt.balance,
    annualInterestRate: mortgage?.annualInterestRate,
    monthlyPayment: mortgage?.monthlyPayment,
  }
  // With the date, the plan knows which payment is the last one of the contract.
  const remainingPayments =
    asOfDate && mortgage?.startDate ? remainingContractualPayments(mortgage, asOfDate) : null
  return remainingPayments == null ? input : { ...input, remainingPayments }
}

/**
 * The debts a Your Strategy scenario repays, in repayment order (highest interest first). Only debts
 * with an amortization model take part, because the others have no interest rate or installment;
 * credit cards are left out. Shared by Your Strategy, Plan and Home so they repay the same debts.
 */
export function strategyEligibleDebts(debts = []) {
  const eligible = debts.filter(
    (debt) =>
      !STRATEGY_EXCLUDED_DEBT_CATEGORY_IDS.has(debt.categoryId) &&
      debt.detail?.mortgage?.amortizationType === 'french' &&
      Number(debt.detail.mortgage.monthlyPayment) > 0 &&
      Number(debt.balance) > 0,
  )
  const byId = new Map(eligible.map((debt) => [debt.id, debt]))
  // The plan has the last word: it leaves out a debt whose installment does not cover its
  // interest, so what the pages show as repayable is exactly what the engine repays.
  return buildDebtPayoffPlan({ debts: eligible.map(strategyDebtInput), months: 0 }).order.map(
    (id) => byId.get(id),
  )
}

function scopedPositionValue(item, memberId) {
  const value = memberId !== 'all' ? item?.memberValues?.[memberId] : item?.total
  return Math.max(0, Number(value) || 0)
}
