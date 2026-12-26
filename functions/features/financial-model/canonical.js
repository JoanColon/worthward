/**
 * Canonical shapes of the financial-model documents: what every section accepts to persist, and the
 * validators shared by the mutations of the model and of Expenses planning.
 */
import {
  isLoanCollateralAsset,
  isLoanPaymentExpense,
  supportsLoanModel,
} from '../../shared/liabilities/categories.js'
import { itemStructureViolation } from '../../shared/core/breakdown.js'
import { expenseCategoryViolations, expenseStructureViolation } from '../../shared/expenses/contract.js'
import { classifiedExpense, getExpenseSubcategory } from '../../shared/expenses/categories.js'
import {
  EXPENSE_FREQUENCIES,
  EXPENSE_NECESSITIES,
  EXPENSE_RECURRENCES,
  EXPENSE_START_MONTH_FREQUENCIES,
  EXPENSE_VARIABILITIES,
} from '../../shared/expenses/calculations.js'
import { normalizeIncomeCalculationModel } from '../../shared/income/calculations.js'
import { calculateRealEstateValuation } from '../../shared/assets/real-estate.js'
import { normalizeAnnualReturnPercent } from '../../shared/core/rates.js'
import { roundMoneyOrZero } from '../../shared/core/money.js'
import { calculateFrenchMortgagePaymentStep } from '../../shared/liabilities/mortgage.js'
import { dateInFinancialTimeZone, isCanonicalDate } from '../../shared/core/dates.js'
import { getAssetCategory } from '../../shared/assets/categories.js'
import { isInvestmentIncome } from '../../shared/financial-links/index.js'
import {
  canonicalModelValueSource,
  financialItemHasControllingModel,
} from '../../shared/billing/model-management.js'
import { CALENDAR_MONTH_IDS } from '../../shared/core/calendar-months.js'
import { assertText, isPlainObject } from '../../shared/core/validation.js'

/**
 * Builds and validates the canonical persisted shape for an item in the requested financial section.
 */
function validatedCanonicalItem(section, item = {}) {
  const category = item.categoryId
  assertText(category, `A valid ${section} category is required`)
  if (category !== category.trim()) throw new Error(`A valid ${section} category is required`)
  assertCanonicalOwnership(item.ownership)

  if (section === 'assets') {
    assertCanonicalText(item.subcategoryId, 'A valid asset subcategory is required')
    if (!getAssetCategory(category)?.subcategories.includes(item.subcategoryId)) {
      throw new Error('A valid asset subcategory is required')
    }
    assertCanonicalText(item.itemName, 'An asset name is required')
    assertCanonicalTextField(item.notes, 'Canonical asset notes are required')
    assertNonNegativeMoney(item.currentValue, 'A non-negative numeric value is required')
    assertCanonicalStructure(item, 'asset')
    if (!isPlainObject(item.detail)) throw new Error('A canonical asset is required')
    if (item.mortgageLiabilityId != null) {
      assertCanonicalText(item.mortgageLiabilityId, 'A valid linked mortgage is required')
      if (!isLoanCollateralAsset(item)) {
        throw new Error('This asset cannot link a loan')
      }
    }
    if (item.detail.realEstate != null) {
      assertCanonicalRealEstate(item.detail.realEstate, item)
      item.valueSource = canonicalModelValueSource({
        hasModel: true,
        valueSource: item.valueSource,
      })
    }
    if (item.detail.cash != null) assertCanonicalCash(item.detail.cash, item)
    item.valueSource = canonicalModelValueSource({
      hasModel: financialItemHasControllingModel('assets', item),
      valueSource: item.valueSource,
    })
    if (
      item.valueSource !== 'manual' &&
      !(item.valueSource === 'model' && financialItemHasControllingModel('assets', item))
    ) {
      throw new Error('A canonical asset is required')
    }
    return cleanItem({
      ...item,
      categoryId: category,
    })
  }

  if (section === 'liabilities') {
    assertCanonicalText(item.subcategoryId, 'A valid liability subcategory is required')
    assertCanonicalText(item.itemName, 'A liability name is required')
    assertCanonicalTextField(item.notes, 'Canonical liability notes are required')
    assertNonNegativeMoney(item.balance, 'A non-negative balance is required')
    assertCanonicalStructure(item, 'liability')
    if (item.detail != null) {
      if (!supportsLoanModel(item.categoryId)) {
        throw new Error('This liability category does not support a loan model')
      }
      if (!isPlainObject(item.detail) || Object.keys(item.detail).some((key) => key !== 'mortgage')) {
        throw new Error('A canonical mortgage detail is required')
      }
      assertCanonicalMortgage(item.detail.mortgage, item.balance)
    }
    item.valueSource = canonicalModelValueSource({
      hasModel: financialItemHasControllingModel('liabilities', item),
      valueSource: item.valueSource,
    })
    if (item.valueAsOfDate != null && !isCanonicalDate(item.valueAsOfDate)) {
      throw new Error('A valid liability value date is required')
    }
    if (
      item.valueAsOfKind != null &&
      !['observed', 'model_snapshot'].includes(item.valueAsOfKind)
    ) {
      throw new Error('A valid liability value kind is required')
    }
    if ((item.valueAsOfDate == null) !== (item.valueAsOfKind == null)) {
      throw new Error('Liability value metadata must be complete')
    }
    return cleanItem({ ...item, categoryId: category })
  }

  if (section === 'income') {
    assertCanonicalText(item.subcategoryId, 'A valid income subcategory is required')
    assertCanonicalText(item.itemName, 'An income item name is required')
    assertCanonicalTextField(item.notes, 'Canonical income notes are required')
    assertCanonicalIncomeCalculation(item.calculation)
    assertCanonicalStructure(item, 'income')
    if (item.portfolioAssetId != null) {
      if (!isInvestmentIncome({ categoryId: category })) {
        throw new Error('Only investment income can link to an investment or a Cash account')
      }
      assertCanonicalText(item.portfolioAssetId, 'A valid linked investment is required')
    }
    if (item.propertyAssetId != null) {
      if (category !== 'rental') throw new Error('Only rental income can link to a property')
      assertCanonicalText(item.propertyAssetId, 'A valid linked property is required')
    }
    // A link always carries its sync decision; one that was never chosen is a manual link.
    if (item.portfolioAssetId != null) item.portfolioIncomeSync ??= false
    if (item.portfolioIncomeSync != null) {
      if (typeof item.portfolioIncomeSync !== 'boolean' || (item.portfolioIncomeSync && !item.portfolioAssetId)) {
        throw new Error('A valid dividend sync setting is required')
      }
      if (item.portfolioIncomeSync && item.subcategoryId !== 'dividends') {
        throw new Error('Only dividend income can sync with a portfolio')
      }
    }
    const disposablePercentage = isInvestmentIncome({ categoryId: category }) ?
      item.disposablePercentage ?? 100 :
      100
    assertPercentage(disposablePercentage, 'A valid available-income percentage is required')
    return cleanItem({ ...item, categoryId: category, disposablePercentage })
  }

  return canonicalExpense(item, category)
}

/** Entry mode and residual structure shared by every section. */
function assertCanonicalStructure(item, label) {
  const violation = itemStructureViolation(item)
  if (violation) throw new Error(`Invalid ${label} structure: ${violation}`)
}

/**
 * Validates canonical mortgage and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalMortgage(mortgage, currentBalance) {
  if (!isPlainObject(mortgage) || mortgage.schemaVersion !== 2) {
    throw new Error('A canonical mortgage model is required')
  }
  assertNonNegativeMoney(mortgage.originalPrincipal, 'A valid original principal is required')
  assertNonNegativeMoney(mortgage.monthlyPayment, 'A valid monthly payment is required')
  if (mortgage.monthlyPayment <= 0) throw new Error('A valid monthly payment is required')
  if (
    typeof mortgage.annualInterestRate !== 'number' ||
    !Number.isFinite(mortgage.annualInterestRate) ||
    mortgage.annualInterestRate < 0 ||
    mortgage.annualInterestRate > 100
  ) {
    throw new Error('A valid annual interest rate is required')
  }
  if (
    !Number.isInteger(mortgage.termMonths) ||
    mortgage.termMonths <= 0 ||
    mortgage.termMonths > 1_200
  ) {
    throw new Error('A valid mortgage term is required')
  }
  if (!isCanonicalDate(mortgage.startDate)) {
    throw new Error('A valid mortgage start date is required')
  }
  if (mortgage.amortizationType !== 'french' || mortgage.fixedRate !== true) {
    throw new Error('Only fixed-rate French amortization is supported')
  }
  if (!isPlainObject(mortgage.balanceAnchor)) {
    throw new Error('A valid mortgage balance anchor is required')
  }
  assertNonNegativeMoney(
    mortgage.balanceAnchor.amount,
    'A valid mortgage balance anchor is required',
  )
  if (
    !isCanonicalDate(mortgage.balanceAnchor.date) ||
    mortgage.balanceAnchor.date < mortgage.startDate ||
    mortgage.balanceAnchor.amount > mortgage.originalPrincipal
  ) {
    throw new Error('A valid mortgage balance anchor is required')
  }
  if (currentBalance > mortgage.originalPrincipal) {
    throw new Error('The current balance cannot exceed the original principal')
  }
  if (currentBalance > 0) {
    try {
      calculateFrenchMortgagePaymentStep({
        balance: currentBalance,
        annualInterestRate: mortgage.annualInterestRate,
        monthlyPayment: mortgage.monthlyPayment,
      })
    } catch (error) {
      if (
        error instanceof RangeError &&
        error.message === 'The monthly payment does not cover the accrued interest'
      ) {
        throw new Error('The monthly payment must cover the accrued interest', { cause: error })
      }
      throw error
    }
  }
}

/**
 * Validates canonical real estate and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalRealEstate(realEstate, asset) {
  const commonValid =
    isPlainObject(realEstate) &&
    realEstate.schemaVersion === 2 &&
    asset.categoryId === 'real_estate' &&
    typeof realEstate.annualAppreciationRate === 'number' &&
    Number.isFinite(realEstate.annualAppreciationRate) &&
    realEstate.annualAppreciationRate >= -100 &&
    realEstate.annualAppreciationRate <= 100
  if (!commonValid) {
    throw new Error('A canonical real estate model is required')
  }
  assertNonNegativeMoney(realEstate.purchasePrice, 'A valid purchase price is required')
  if (!isCanonicalDate(realEstate.purchaseDate)) {
    throw new Error('A valid purchase date is required')
  }
  calculateRealEstateValuation(realEstate, dateInFinancialTimeZone())
}

/** Validates the optional prospective return model attached to a Cash asset. */
function assertCanonicalCash(cash, asset) {
  if (
    !isPlainObject(cash) ||
    cash.schemaVersion !== 1 ||
    asset.categoryId !== 'cash' ||
    typeof cash.annualReturnPercent !== 'number' ||
    normalizeAnnualReturnPercent(cash.annualReturnPercent) == null
  ) {
    throw new Error('A canonical Cash model is required')
  }
}

/**
 * Returns canonical expense derived from the supplied input.
 */
function canonicalExpense(item, category) {
  const subcategory = getExpenseSubcategory(item.subcategoryId)
  if (!subcategory || subcategory.categoryId !== category) throw new Error('A valid expense subcategory is required')
  assertCanonicalText(item.categoryId, 'A valid expense category is required')
  assertCanonicalText(item.subcategoryId, 'A valid expense subcategory is required')
  assertCanonicalText(item.itemName, 'An item name is required')
  assertCanonicalTextField(item.notes, 'Canonical expense notes are required')
  assertNonNegativeMoney(item.estimate?.amount, 'A valid expense estimate is required')
  const frequency = item.estimate?.frequency
  if (!EXPENSE_FREQUENCIES.includes(frequency)) {
    throw new Error('A valid expense estimate is required')
  }
  if (
    item.estimate?.startMonth != null &&
    (!EXPENSE_START_MONTH_FREQUENCIES.includes(frequency) || !CALENDAR_MONTH_IDS.includes(item.estimate.startMonth))
  ) {
    throw new Error('A valid expense payment month is required')
  }
  if (!EXPENSE_VARIABILITIES.includes(item.variability)) {
    throw new Error('Valid expense behavior is required')
  }
  if (!EXPENSE_RECURRENCES.includes(item.recurrence)) {
    throw new Error('Valid expense behavior is required')
  }
  if (item.necessity != null && !EXPENSE_NECESSITIES.includes(item.necessity)) {
    throw new Error('A valid expense necessity is required')
  }
  if (item.archived != null && item.archived !== true) {
    throw new Error('A valid expense archive state is required')
  }
  if (item.isUnclassified != null && item.isUnclassified !== true) {
    throw new Error('A valid unclassified state is required')
  }
  if (item.archived === true) {
    if (item.estimate.amount !== 0 || Object.values(item.monthlyAmounts || {}).some(Number)) {
      throw new Error('An archived expense must have a zero estimate')
    }
  }
  const structureViolation = expenseStructureViolation({ ...item, categoryId: category })
  if (structureViolation) throw new Error(`Invalid expense structure: ${structureViolation}`)
  if (item.liabilityId != null) {
    assertCanonicalText(item.liabilityId, 'A valid linked mortgage is required')
    if (!isLoanPaymentExpense({ categoryId: category, subcategoryId: item.subcategoryId })) {
      throw new Error('Only a loan payment expense can link a loan')
    }
  }
  // A link always carries its sync decision; one that was never chosen is a manual link.
  if (item.liabilityId != null) item.mortgagePaymentSync ??= false
  if (item.mortgagePaymentSync != null) {
    if (typeof item.mortgagePaymentSync !== 'boolean' || (item.mortgagePaymentSync && !item.liabilityId)) {
      throw new Error('A valid mortgage payment sync setting is required')
    }
  }
  assertCanonicalMonthlyAmounts(item.monthlyAmounts)
  const normalized = { ...item, categoryId: category }
  return cleanItem(normalized)
}

/**
 * Validates canonical income calculation and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalIncomeCalculation(calculation) {
  if (calculation?.mode === 'annual_salary') {
    assertNonNegativeMoney(calculation.annualAmount, 'A valid income calculation is required')
    if (!Number.isInteger(calculation.paymentsPerYear) || calculation.paymentsPerYear <= 0) {
      throw new Error('A valid income calculation is required')
    }
    return
  }
  if (calculation?.mode === 'monthly_schedule') {
    assertNonNegativeMoney(calculation.monthlyAmount, 'A valid income calculation is required')
    if (!isPlainObject(calculation.extrasByMonth)) {
      throw new Error('A valid income calculation is required')
    }
    for (const [month, value] of Object.entries(calculation.extrasByMonth)) {
      if (!CALENDAR_MONTH_IDS.includes(month)) throw new Error('A valid income calculation is required')
      assertNonNegativeMoney(value, 'A valid income calculation is required')
    }
    return
  }
  assertNonNegativeMoney(calculation?.amount, 'A valid income calculation is required')
  if (calculation.mode === 'one_time') {
    if (!CALENDAR_MONTH_IDS.includes(calculation.month)) throw new Error('A valid income calculation is required')
    return
  }
  if (
    calculation.mode !== 'recurring' ||
    !['monthly', 'quarterly', 'yearly'].includes(calculation.frequency)
  ) {
    throw new Error('A valid income calculation is required')
  }
  if (calculation.distribution != null) {
    if (!normalizeIncomeCalculationModel(calculation)) {
      throw new Error('A valid income distribution is required')
    }
  }
}

/**
 * Removes non-persistable fields from item.
 */
/**
 * New and edited planning expenses always carry a valid classification: the user's choice, the
 * previous valid one when none is sent, or the taxonomy default.
 */
function plannedExpense(expense, previous = null) {
  const classified = classifiedExpense(
    !EXPENSE_NECESSITIES.includes(expense.necessity) &&
      EXPENSE_NECESSITIES.includes(previous?.necessity) ?
      { ...expense, necessity: previous.necessity } :
      expense,
  )
  if (!EXPENSE_NECESSITIES.includes(classified.necessity)) {
    throw new Error('An expense classification is required')
  }
  return classified
}

/**
 * Final state of one category after a mutation. Zero residuals count: being hidden is a display
 * matter, not a structural one. Archived items never decide the active structure.
 */
function assertExpenseCategoryFinalState(items, categoryId, message = null) {
  const active = items.filter((item) => item.categoryId === categoryId && !item.archived)
  const [violation] = expenseCategoryViolations(active)
  if (!violation) return
  if (message) throw new Error(message)
  throw new Error(
    violation.startsWith('a simple') ?
      'A simple category cannot contain detailed expenses' :
      `Invalid expense structure: ${violation}`,
  )
}

function cleanItem(item) {
  const clean = { ...item }
  delete clean.id
  delete clean.createdAt
  delete clean.createdBy
  delete clean.updatedAt
  delete clean.updatedBy
  return clean
}

/**
 * Validates canonical ownership and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalOwnership(ownership) {
  const shares = ownership?.shares || []
  const uniqueMembers = new Set(shares.map((share) => share.memberId))
  const total = shares.reduce((sum, share) => sum + share.percentage, 0)
  if (
    !shares.length ||
    uniqueMembers.size !== shares.length ||
    shares.some(
      (share) =>
        typeof share.memberId !== 'string' ||
        !share.memberId ||
        share.memberId !== share.memberId.trim() ||
        !Number.isFinite(share.percentage) ||
        share.percentage < 0 ||
        share.percentage > 100,
    ) ||
    Math.abs(total - 100) >= 0.001
  ) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
  const expectedMode = shares.length > 1 ? 'shared' : 'single'
  if (ownership.mode !== expectedMode) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}

/**
 * Validates ownership members and throws a descriptive error when its contract is not satisfied.
 */
function assertOwnershipMembers(ownership, memberIds = []) {
  const allowed = new Set(memberIds)
  if (ownership.shares.some((share) => !allowed.has(share.memberId))) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
}

/**
 * Validates canonical monthly amounts and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalMonthlyAmounts(amounts) {
  if (!isPlainObject(amounts)) throw new Error('Canonical monthly expense amounts are required')
  for (const month of CALENDAR_MONTH_IDS) {
    assertNonNegativeMoney(amounts[month], 'Canonical monthly expense amounts are required')
  }
}

/**
 * Validates non negative money and throws a descriptive error when its contract is not satisfied.
 */
function assertNonNegativeMoney(value, message) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    roundMoneyOrZero(value) !== value
  ) {
    throw new Error(message)
  }
}

/**
 * Validates percentage and throws a descriptive error when its contract is not satisfied.
 */
function assertPercentage(value, message) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(message)
  }
}

/**
 * Validates canonical text and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalText(value, message) {
  assertText(value, message)
  if (typeof value !== 'string' || value !== value.trim()) throw new Error(message)
}

/**
 * Validates canonical text field and throws a descriptive error when its contract is not satisfied.
 */
function assertCanonicalTextField(value, message) {
  if (typeof value !== 'string' || value !== value.trim()) throw new Error(message)
}

/**
 * Reports whether a relationship ID is absent or canonical.
 */
function isOptionalCanonicalId(value) {
  return (
    value == null ||
    (typeof value === 'string' && Boolean(value.trim()) && value === value.trim())
  )
}

export { assertExpenseCategoryFinalState, assertOwnershipMembers, cleanItem, isOptionalCanonicalId, plannedExpense, validatedCanonicalItem }
