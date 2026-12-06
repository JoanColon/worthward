/**
 * Pure builder for the materialized financial-year document. It projects positions and flows by month, applies ownership and tracking decisions, and preserves closed-month metadata.
 */
import { allocateMoneyByOwnership } from '../../shared/core/ownership.js'
import { roundMoneyOrZero as moneyOrZero } from '../../shared/core/money.js'
import { calculateExpenseAmountForMonth } from '../../shared/expenses/calculations.js'
import { reconcileExpenseItems } from '../../shared/expenses/reconciliation.js'
import { calculateIncomeAmountForMonth } from '../../shared/income/calculations.js'
import { isLiabilityPaymentDueInMonth } from './position-calculations.js'

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

/**
 * Rebuilds requested year sections while preserving closed months and unaffected data.
 */
function updateFinancialYearProjection(
  financialYear,
  {
    year,
    config = {},
    assets = [],
    liabilities = [],
    expenses = [],
    income = [],
    trackingMonths = {},
    sections = [],
    positionFromMonths = {},
    expenseFromMonth = '01',
    incomeFromMonth = '01',
    positionObservedMonth = '01',
    workspaceEntitlement,
  },
) {
  assertYear(year)
  assertMonth(positionObservedMonth)
  const assetStartMonth = positionFromMonths.assets || '01'
  const liabilityStartMonth = positionFromMonths.liabilities || '01'
  assertMonth(assetStartMonth)
  assertMonth(liabilityStartMonth)
  assertExpenseBoundary(expenseFromMonth)
  assertExpenseBoundary(incomeFromMonth)
  const affected = new Set(sections)
  const months = Object.fromEntries(
    MONTHS.map((monthName, monthIndex) => {
      const monthKey = String(monthIndex + 1).padStart(2, '0')
      const previous = financialYear?.months?.[monthKey] || {}
      const closed = previous.positionStatus === 'closed'
      const assetsValue =
        affected.has('assets') && monthKey >= assetStartMonth && !closed ?
          buildPositionMonth(config.assets?.categories || {}, assets, 'currentValue') :
          canonicalSection(previous.assets)
      const liabilitiesValue =
        affected.has('liabilities') && monthKey >= liabilityStartMonth && !closed ?
          buildPositionMonth(config.liabilities?.categories || {}, liabilities, 'balance') :
          canonicalSection(previous.liabilities)
      const expensesValue = affected.has('expenses') && monthKey >= expenseFromMonth && !closed ?
        buildExpenseMonth(
            config.expenses?.categories || {},
            expenses,
            trackingMonths[`${year}-${monthKey}`],
            monthName,
            liabilities,
            year,
            monthIndex,
            workspaceEntitlement,
          ) :
        canonicalSection(previous.expenses)
      const incomeValue = affected.has('income') && monthKey >= incomeFromMonth && !closed ?
        buildIncomeMonth(config.income?.categories || {}, income, monthIndex) :
        canonicalSection(previous.income)
      return [
        monthKey,
        {
          ...positionMetadata(previous),
          assets: assetsValue,
          liabilities: liabilitiesValue,
          income: incomeValue,
          expenses: expensesValue,
        },
      ]
    }),
  )

  const projectionState = { ...(financialYear?.projectionState || {}) }
  if (
    affected.has('assets') &&
    !projectionState.assetsInitializedMonth &&
    hasPositionValue(config.assets, assets)
  ) {
    projectionState.assetsInitializedMonth = positionObservedMonth
  }
  if (
    affected.has('liabilities') &&
    !projectionState.liabilitiesInitializedMonth &&
    hasPositionValue(config.liabilities, liabilities)
  ) {
    projectionState.liabilitiesInitializedMonth = positionObservedMonth
  }

  const result = {
    ...financialYearMetadata(financialYear),
    schemaVersion: 2,
    year,
    projectionState,
    months,
  }
  return result
}

/**
 * Reports whether position value is present or meaningful.
 */
function hasPositionValue(config, items) {
  if (items.some((item) => config?.categories?.[item.categoryId]?.enabled)) return true
  return Object.values(config?.categories || {}).some(
    (category) => category?.enabled && Number(category.manualValue) > 0,
  )
}

/**
 * Builds one position month grouped by category, subcategory, item, and ownership.
 */
function buildPositionMonth(categoryConfig, items, valueField, { asOfDate = null } = {}) {
  const grouped = groupBy(items, 'categoryId')
  const categories = {}
  for (const [categoryId, category] of Object.entries(categoryConfig)) {
    if (!category?.enabled) continue
    const categoryItems = grouped[categoryId] || []
    const subcategories = {}
    if (categoryItems.length) {
      const subcategoryIds = [...new Set(categoryItems.map((item) => item.subcategoryId))]
      for (const subcategoryId of subcategoryIds) {
        const subcategoryItems = categoryItems.filter(
          (item) => item.subcategoryId === subcategoryId,
        )
        const projectedItems = Object.fromEntries(
          subcategoryItems.map((item) => {
            const total = moneyOrZero(item[valueField])
            const valuation = portfolioValuationMetadata(item, asOfDate)
            return [
              item.id,
              {
                itemName: item.itemName,
                notes: item.notes || '',
                total,
                memberValues: allocate(total, item.ownership),
                ...(valuation ? { valuation } : {}),
              },
            ]
          }),
        )
        subcategories[subcategoryId] = {
          items: projectedItems,
          total: moneyOrZero(
            Object.values(projectedItems).reduce((sum, item) => sum + item.total, 0),
          ),
          memberValues: Object.values(projectedItems).reduce(
            (sum, item) => addMaps(sum, item.memberValues),
            {},
          ),
        }
      }
    } else {
      const total = moneyOrZero(category.manualValue)
      subcategories[categoryId] = {
        total,
        memberValues: allocate(total, category.ownership),
      }
    }
    categories[categoryId] = { subcategories }
  }
  return { categories }
}

function portfolioValuationMetadata(item, asOfDate) {
  const portfolio = item?.detail?.portfolio
  if (!portfolio?.spreadsheetId) return null
  const observedAt = Number(
    portfolio.cache?.valuationObservedAt ?? portfolio.cache?.lastCheckedAt,
  )
  const observedDate = Number.isFinite(observedAt) ? madridDate(observedAt) : null
  return {
    source: portfolio.source || 'google_sheets',
    observedAt: Number.isFinite(observedAt) ? observedAt : null,
    status: !observedDate || !asOfDate ? 'unknown' : observedDate >= asOfDate ? 'current' : 'stale',
  }
}

function madridDate(milliseconds) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Europe/Madrid',
    })
      .formatToParts(new Date(milliseconds))
      .map(({ type, value }) => [type, value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/**
 * Builds one expense month and reconciles modeled values with tracked values.
 */
function buildExpenseMonth(
  categoryConfig,
  expenses,
  trackingMonth,
  monthName,
  liabilities = [],
  year = null,
  monthIndex = 0,
  workspaceEntitlement,
) {
  const trackingEntries = Array.isArray(trackingMonth?.entries) ? trackingMonth.entries : []
  const reconciliation = trackingMonth?.reconciliation || {}
  const expenseIds = new Set(expenses.map(({ id }) => id))
  assertTrackingReferences(trackingEntries, reconciliation, expenseIds)
  const grouped = groupBy(expenses, 'categoryId')
  const categories = {}
  for (const [categoryId, category] of Object.entries(categoryConfig)) {
    if (!category?.enabled) continue
    const categoryItems = grouped[categoryId] || []
    const subcategories = {}
    const subcategoryIds = [...new Set(categoryItems.map((item) => item.subcategoryId))]
    for (const subcategoryId of subcategoryIds) {
      const sourceItems = categoryItems.filter((item) => item.subcategoryId === subcategoryId)
      const itemIds = new Set(sourceItems.map(({ id }) => id))
      const result = reconcileExpenseItems({
        modelItems: sourceItems.map((expense) => {
          const estimated = effectiveExpenseMonth(
            expense,
            monthName,
            liabilities,
            year,
            monthIndex,
            workspaceEntitlement,
          )
          return {
            id: expense.id,
            itemName: expense.itemName,
            notes: expense.notes || '',
            estimated,
            necessity: expense.necessity ?? null,
            estimatedMemberValues: allocate(estimated, expense.ownership),
          }
        }),
        entries: trackingEntries.filter(({ itemId }) => itemIds.has(itemId)),
        reconciliation: Object.fromEntries(
          Object.entries(reconciliation).filter(([itemId]) => itemIds.has(itemId)),
        ),
      })
      subcategories[subcategoryId] = {
        estimated: result.estimated,
        actual: result.actual,
        effective: result.effective,
        necessity: null,
        memberValues: result.memberValues,
        estimatedMemberValues: result.estimatedMemberValues,
        actualMemberValues: result.actualMemberValues,
        items: result.items,
      }
    }
    categories[categoryId] = { subcategories }
  }
  return { categories }
}

/**
 * Returns effective expense month after model and fallback rules.
 */
function effectiveExpenseMonth(
  expense,
  monthName,
  liabilities,
  year,
  monthIndex,
  workspaceEntitlement,
) {
  const estimated = expenseMonth(expense, monthName)
  if (!expense.liabilityId || !year) return estimated

  const liability = liabilities.find(({ id }) => id === expense.liabilityId)
  if (
    liability?.categoryId !== 'mortgage' ||
    liability?.detail?.mortgage?.schemaVersion !== 2
  ) {
    return estimated
  }

  try {
    const paymentDue = isLiabilityPaymentDueInMonth(
      liability,
      year,
      monthIndex,
      workspaceEntitlement,
    )
    return paymentDue == null || paymentDue ? estimated : 0
  } catch {
    return estimated
  }
}

/**
 * Builds one income month with disposable percentages and ownership allocations.
 */
function buildIncomeMonth(categoryConfig, income, monthIndex) {
  const grouped = groupBy(income, 'categoryId')
  const categories = {}
  for (const [categoryId, category] of Object.entries(categoryConfig)) {
    if (!category?.enabled) continue
    const categoryItems = grouped[categoryId] || []
    const subcategories = {}
    const subcategoryIds = [...new Set(categoryItems.map((item) => item.subcategoryId))]
    for (const subcategoryId of subcategoryIds) {
      const items = Object.fromEntries(
        categoryItems
          .filter((item) => item.subcategoryId === subcategoryId)
          .map((item) => {
            const total = incomeMonth(item.calculation, monthIndex)
            return [
              item.id,
              {
                itemName: item.itemName,
                notes: item.notes || '',
                total,
                disposablePercentage: disposablePercentage(item.disposablePercentage),
                memberValues: allocate(total, item.ownership),
              },
            ]
          }),
      )
      subcategories[subcategoryId] = {
        items,
        total: moneyOrZero(Object.values(items).reduce((sum, item) => sum + item.total, 0)),
        memberValues: Object.values(items).reduce(
          (sum, item) => addMaps(sum, item.memberValues),
          {},
        ),
      }
    }
    categories[categoryId] = { subcategories }
  }
  return { categories }
}

/**
 * Returns a valid disposable-income percentage with the projection fallback.
 */
function disposablePercentage(value) {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : 100
}

/**
 * Returns one expense model’s value for a named month.
 */
function expenseMonth(expense, monthName) {
  return calculateExpenseAmountForMonth(expense, monthName)
}

/**
 * Returns one income model’s value for a month index.
 */
function incomeMonth(calculation, monthIndex) {
  return calculateIncomeAmountForMonth(calculation, monthIndex)
}

/**
 * Applies an explicit Tracker correction to the affected items of one materialized month.
 * Planned amounts come from the month's own snapshot; unaffected items, positions, income,
 * position metadata and other months are preserved, and only the aggregates are recomputed.
 */
function applyTrackingMonth(financialYear, monthKey, trackingMonth, affectedItemIds) {
  const previous = financialYear?.months?.[monthKey]
  if (!previous) throw new Error('The financial year month must exist before tracking expenses')
  if (!affectedItemIds || typeof affectedItemIds[Symbol.iterator] !== 'function') {
    throw new Error('Affected expense item IDs are required')
  }
  const affected = new Set(affectedItemIds)
  if (!affected.size) throw new Error('At least one affected expense item ID is required')
  const entries = Array.isArray(trackingMonth?.entries) ? trackingMonth.entries : []
  const reconciliation = trackingMonth?.reconciliation || {}
  const existingIds = new Set(
    Object.values(previous.expenses?.categories || {}).flatMap((category) =>
      Object.values(category.subcategories || {}).flatMap((subcategory) =>
        Object.keys(subcategory.items || {}),
      ),
    ),
  )
  assertTrackingReferences(entries, reconciliation, existingIds)
  if ([...affected].some((itemId) => !existingIds.has(itemId))) {
    throw new Error('Affected expense references an unknown item')
  }
  const categories = { ...(previous.expenses?.categories || {}) }
  for (const [categoryId, category] of Object.entries(previous.expenses?.categories || {})) {
    const subcategories = { ...(category.subcategories || {}) }
    for (const [id, subcategory] of Object.entries(category.subcategories || {})) {
      const itemIds = Object.keys(subcategory.items || {})
      const affectedIds = itemIds.filter((itemId) => affected.has(itemId))
      if (!affectedIds.length) continue
      const affectedInSubcategory = new Set(affectedIds)
      const result = reconcileExpenseItems({
        modelItems: affectedIds.map((itemId) => ({
          ...subcategory.items[itemId],
          id: itemId,
          estimatedMemberValues:
            subcategory.items[itemId].estimatedMemberValues ||
            subcategory.items[itemId].memberValues ||
            {},
        })),
        entries: entries.filter(({ itemId }) => affectedInSubcategory.has(itemId)),
        reconciliation: Object.fromEntries(
          Object.entries(reconciliation).filter(([itemId]) => affectedInSubcategory.has(itemId)),
        ),
      })
      const items = { ...subcategory.items, ...result.items }
      const values = Object.values(items)
      const hasActual = values.some(({ actual }) => actual !== null)
      subcategories[id] = {
        ...subcategory,
        estimated: sumItemValues(values, 'estimated'),
        actual: hasActual ? sumItemValues(values, 'actual') : null,
        effective: sumItemValues(values, 'effective'),
        memberValues: sumItemMaps(values, 'memberValues'),
        estimatedMemberValues: sumItemMaps(values, 'estimatedMemberValues'),
        actualMemberValues: hasActual ? sumItemMaps(values, 'actualMemberValues') : {},
        items,
      }
    }
    categories[categoryId] = { ...category, subcategories }
  }
  const expenses = { categories }
  const month = { ...previous, expenses }
  const months = { ...financialYear.months, [monthKey]: month }
  return { ...financialYear, months }
}

function sumItemValues(items, field) {
  return moneyOrZero(items.reduce((sum, item) => sum + (Number(item[field]) || 0), 0))
}

function sumItemMaps(items, field) {
  return items.reduce((sum, item) => addMaps(sum, item[field] || {}), {})
}

function assertTrackingReferences(entries, reconciliation, itemIds) {
  if (entries.some((entry) => !itemIds.has(entry.itemId))) {
    throw new Error('Tracked expense references an unknown item')
  }
  if (Object.keys(reconciliation).some((itemId) => !itemIds.has(itemId))) {
    throw new Error('Expense reconciliation references an unknown item')
  }
}

/**
 * Retains only persisted position metadata while rebuilding a month.
 */
function positionMetadata(month) {
  return Object.fromEntries(
    ['positionStatus', 'positionAsOf', 'positionCalculatedAt']
      .filter((field) => month?.[field] != null)
      .map((field) => [field, month[field]]),
  )
}

/**
 * Retains non-derived year metadata while rebuilding projections.
 */
function financialYearMetadata(financialYear) {
  return Object.fromEntries(
    ['schemaVersion', 'status', 'generatedAt', 'updatedAt']
      .filter((field) => financialYear?.[field] != null)
      .map((field) => [field, financialYear[field]]),
  )
}

/**
 * Returns canonical section derived from the supplied input.
 */
function canonicalSection(section) {
  return {
    categories: Object.fromEntries(
      Object.entries(section?.categories || {}).map(([categoryId, category]) => [
        categoryId,
        { subcategories: { ...(category?.subcategories || {}) } },
      ]),
    ),
  }
}

/**
 * Allocates a value with canonical ownership rules, or returns an empty map for invalid ownership.
 */
function allocate(value, ownership) {
  if (!Array.isArray(ownership?.shares)) return {}
  return allocateMoneyByOwnership(value, ownership)
}

/**
 * Groups source items by the requested field.
 */
function groupBy(items, field) {
  return items.reduce((groups, item) => {
    groups[item[field]] = [...(groups[item[field]] || []), item]
    return groups
  }, {})
}

/**
 * Adds two member-value maps key by key at money precision.
 */
function addMaps(first = {}, second = {}) {
  const keys = new Set([...Object.keys(first), ...Object.keys(second)])
  return Object.fromEntries(
    [...keys].map((key) => [
      key,
      moneyOrZero((Number(first[key]) || 0) + (Number(second[key]) || 0)),
    ]),
  )
}

/**
 * Validates year and throws a descriptive error when its contract is not satisfied.
 */
function assertYear(year) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) {
    throw new Error('A valid financial year is required')
  }
}

/**
 * Validates month and throws a descriptive error when its contract is not satisfied.
 */
function assertMonth(month) {
  if (!/^(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('A valid projection month is required')
  }
}

function assertExpenseBoundary(month) {
  if (!/^(0[1-9]|1[0-3])$/.test(month)) {
    throw new Error('A valid flow projection boundary is required')
  }
}

export {
  applyTrackingMonth,
  buildPositionMonth,
  updateFinancialYearProjection,
}
