import {
  financialYearAvailableIncomeValue,
  financialYearFlowValue,
  financialYearMonthAvailableIncomeValue,
  financialYearMonthCategoryValue,
  financialYearMonthValue,
  financialYearValue,
  currentFinancialYear,
} from '../../../functions/shared/positions/annual-projection.js'
import {
  calculateFundedYears,
  calculateSavingsCapacity,
} from '../../../functions/shared/positions/metrics.js'
import { investableWealthAt } from './investable-wealth'

const OBSERVED_STATUSES = new Set(['closed', 'current'])
const FLOW_STATUSES = new Set(['closed', 'current', 'projected'])

/** Months of a year that count as flows: recorded months, the open month and model estimates. */
export function flowMonthsOf(financialYear) {
  return Object.entries(financialYear?.months || {}).filter(([, month]) =>
    FLOW_STATUSES.has(month?.positionStatus),
  )
}

/**
 * Months actually recorded by the backend. The open month taken from the model while no record
 * exists (`positionSource: 'model'`) and the projected estimates are not records.
 */
export function recordedMonthsOf(financialYear) {
  return Object.values(financialYear?.months || {}).filter(
    (month) => OBSERVED_STATUSES.has(month?.positionStatus) && month?.positionSource !== 'model',
  ).length
}

/** A year is incomplete when some of its twelve months are neither recorded nor estimated. */
export function isIncompleteYear(financialYear) {
  return flowMonthsOf(financialYear).length < 12
}

/**
 * Annual flow basis of a year. A complete year uses its own recorded months and estimates; the
 * current incomplete year uses the model's complete annual plan (`flowBasis`, an estimate); any
 * other incomplete year has no valid annual basis, so its partial totals are never presented as
 * annual figures.
 */
function annualFlowDocument(financialYear) {
  if (!financialYear) return null
  if (!isIncompleteYear(financialYear)) {
    return { ...financialYear, months: Object.fromEntries(flowMonthsOf(financialYear)) }
  }
  if (!financialYear.flowBasis) return null
  return {
    ...financialYear,
    months: Object.fromEntries(
      Object.entries(financialYear.flowBasis).map(([id, month]) => [
        id,
        { ...month, positionStatus: 'projected' },
      ]),
    ),
  }
}

/** Years (up to `throughYear`) whose annual totals cannot be presented as complete. */
export function incompleteYearsOf(
  financialYears = [],
  { throughYear = currentFinancialYear() } = {},
) {
  return financialYears
    .filter((document) => {
      const year = Number(document?.year || document?.id)
      return Number.isInteger(year) && year <= Number(throughYear) && isIncompleteYear(document)
    })
    .map((document) => Number(document.year || document.id))
    .sort((first, second) => first - second)
}

/**
 * Replaces the positions of the current month with the live ones from the Financial Model while
 * keeping everything else the history knows about that month (flows, reconciliations, metadata)
 * and the rest of the year (closed snapshots, `flowBasis`). The current month is then `current`.
 */
export function withCurrentPosition(historyDocuments, financialYear, month) {
  if (!financialYear || !/^\d{2}$/.test(String(month || '')))
    return historyDocuments.filter(Boolean)
  const year = Number(financialYear.year || financialYear.id)
  const existing = historyDocuments.find(
    (document) => Number(document?.year || document?.id) === year,
  )
  const current = financialYear.months?.[month]
  return [
    ...historyDocuments.filter((document) => Number(document?.year || document?.id) !== year),
    {
      ...existing,
      id: String(year),
      year,
      months: {
        ...(existing?.months || {}),
        ...(current
          ? {
              [month]: {
                ...(existing?.months?.[month] || {}),
                assets: current.assets,
                liabilities: current.liabilities,
                positionStatus: 'current',
              },
            }
          : {}),
      },
    },
  ]
}

export function buildNetWorthSeries(
  historyDocuments = [],
  { throughPeriod = null, memberId = 'all' } = {},
) {
  return positionPeriods(historyDocuments, throughPeriod).map(({ history, month, period }) => ({
    period,
    value: financialYearMonthValue(history, month, 'netWorth', memberId),
  }))
}

export function positionHistoryDocuments(historyDocuments = [], { throughPeriod = null } = {}) {
  return historyDocuments
    .map((history) => {
      const year = Number(history?.year || history?.id)
      if (!Number.isInteger(year)) return null
      const months = Object.fromEntries(
        Object.entries(history.months || {}).filter(([month, projection]) =>
          isHistoricalPositionMonth(history, month, projection, throughPeriod),
        ),
      )
      return { ...history, id: history.id || String(year), year, months }
    })
    .filter(Boolean)
}

export function buildNetWorthBreakdownSeries(
  historyDocuments = [],
  { throughPeriod = null, memberId = 'all' } = {},
) {
  return positionPeriods(historyDocuments, throughPeriod).map(
    ({ history, month, period, projection }) => ({
      period,
      assets: categoryValues(history, month, projection, 'assets', memberId),
      liabilities: categoryValues(history, month, projection, 'liabilities', memberId, -1),
    }),
  )
}

export function buildProgressSeries(
  historyDocuments = [],
  { throughPeriod = null, memberId = 'all', excludedLiabilityIds = new Set() } = {},
) {
  return positionPeriods(historyDocuments, throughPeriod).map(({ history, month, period }) => {
    const year = Number(history.year || history.id)
    const annualFinancialYear = annualFlowDocument(
      historyDocuments.find((document) => Number(document?.year || document?.id) === year) ||
        history,
    )
    // Cost-based indicators only exist over a valid annual basis; they are never mixed with
    // the partial totals of an incomplete year.
    const costOfLife = annualFinancialYear
      ? financialYearFlowValue(annualFinancialYear, 'expenses', memberId)
      : null
    const income = annualFinancialYear
      ? financialYearAvailableIncomeValue(annualFinancialYear, memberId)
      : null
    const investableWealth = investableWealthAt(history, month, {
      memberId,
      excludedLiabilityIds,
    })

    return {
      period,
      netWorth: financialYearMonthValue(history, month, 'netWorth', memberId),
      assets: financialYearMonthValue(history, month, 'assets', memberId),
      liabilities: financialYearMonthValue(history, month, 'liabilities', memberId),
      investmentAssets: financialYearMonthCategoryValue(
        history,
        month,
        'assets',
        'investment',
        memberId,
      ),
      mortgageBalance: financialYearMonthCategoryValue(
        history,
        month,
        'liabilities',
        'mortgage',
        memberId,
      ),
      costOfLife,
      income,
      savingsCapacity: annualFinancialYear ? calculateSavingsCapacity(income, costOfLife) : null,
      investableWealth,
      yearsFunded: annualFinancialYear ? calculateFundedYears(investableWealth, costOfLife) : null,
    }
  })
}

export function buildMonthlyFlowSeries(
  historyDocuments = [],
  { throughPeriod = null, memberId = 'all' } = {},
) {
  return positionPeriods(historyDocuments, throughPeriod).map(({ history, month, period }) => {
    const income = financialYearMonthAvailableIncomeValue(history, month, memberId)
    const costOfLife = financialYearMonthValue(history, month, 'expenses', memberId)
    return {
      period,
      income,
      costOfLife,
      savingsCapacity: calculateSavingsCapacity(income, costOfLife),
      coverage: expenseCoverage(history?.months?.[month]?.expenses),
    }
  })
}

export function buildAnnualFlowSeries(
  financialYears = [],
  { memberId = 'all', throughYear = currentFinancialYear() } = {},
) {
  const lastYear = Number(throughYear)

  return financialYears
    .map((document) => {
      const year = Number(document?.year || document?.id)
      const financialYear = annualFlowDocument(document)
      if (
        !Number.isInteger(year) ||
        year > lastYear ||
        !financialYear ||
        !hasFlowData(financialYear)
      )
        return null

      const income = financialYearAvailableIncomeValue(financialYear, memberId)
      const costOfLife = financialYearFlowValue(financialYear, 'expenses', memberId)
      return {
        period: String(year),
        year,
        income,
        costOfLife,
        savingsCapacity: financialYearValue(financialYear, 'savings', memberId),
        coverage: annualExpenseCoverage(financialYear),
        projected: year === lastYear,
        incomplete: isIncompleteYear(document),
        estimatedFromModel: isIncompleteYear(document),
        recordedMonths: recordedMonthsOf(document),
      }
    })
    .filter(Boolean)
    .sort((first, second) => first.year - second.year)
}

export function filterAnnualFlowSeries(points = [], period = 'all') {
  if (period === 'all') return points
  const years = Number(period)
  return Number.isInteger(years) && years > 0 ? points.slice(-years) : points
}

export function buildNetWorthBridge(startPoint, endPoint) {
  if (!startPoint || !endPoint) return []
  return [
    ...sectionBridge(startPoint.assets, endPoint.assets, 'assets'),
    ...sectionBridge(startPoint.liabilities, endPoint.liabilities, 'liabilities'),
  ]
    .filter(({ value }) => Math.abs(value) >= 0.01)
    .sort((first, second) => Math.abs(second.value) - Math.abs(first.value))
}

function positionPeriods(historyDocuments, throughPeriod) {
  return positionHistoryDocuments(historyDocuments, { throughPeriod })
    .flatMap((history) => {
      const year = Number(history.year || history.id)
      if (!Number.isInteger(year)) return []

      return Object.entries(history.months || {}).map(([month, projection]) => ({
        history,
        month,
        period: `${year}-${month}`,
        projection,
      }))
    })
    .filter(
      ({ period, projection }) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(period) &&
        projection?.assets &&
        projection?.liabilities &&
        (!throughPeriod || period <= throughPeriod),
    )
    .sort((first, second) => first.period.localeCompare(second.period))
}

function isHistoricalPositionMonth(history, month, projection, throughPeriod) {
  const year = Number(history?.year || history?.id)
  const period = `${year}-${month}`
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return false
  if (!projection?.assets || !projection?.liabilities) return false
  if (throughPeriod && period > throughPeriod) return false
  // Only months the backend recorded (closed, or the open month) are history; a month without
  // status was never observed and an estimate is never a record.
  return OBSERVED_STATUSES.has(projection.positionStatus)
}

function categoryValues(history, month, projection, section, memberId, multiplier = 1) {
  return Object.fromEntries(
    Object.keys(projection?.[section]?.categories || {}).map((categoryId) => [
      categoryId,
      financialYearMonthCategoryValue(history, month, section, categoryId, memberId) * multiplier,
    ]),
  )
}

function expenseCoverage(expenses) {
  return coverageFromSources(
    Object.values(expenses?.categories || {}).flatMap((category) =>
      Object.values(category?.subcategories || {}).flatMap((subcategory) =>
        Object.values(subcategory?.items || {}).map(({ source }) => source || 'model'),
      ),
    ),
  )
}

function annualExpenseCoverage(financialYear) {
  return coverageFromSources(
    Object.values(financialYear?.months || {}).flatMap((month) =>
      Object.values(month?.expenses?.categories || {}).flatMap((category) =>
        Object.values(category?.subcategories || {}).flatMap((subcategory) =>
          Object.values(subcategory?.items || {}).map(({ source }) => source || 'model'),
        ),
      ),
    ),
  )
}

function coverageFromSources(values) {
  const sources = new Set(values)
  if (!sources.size || (sources.size === 1 && sources.has('model'))) return 'model'
  if (sources.size === 1 && sources.has('tracked')) return 'tracked'
  return 'mixed'
}

function hasFlowData(financialYear) {
  return Object.values(financialYear?.months || {}).some((month) =>
    ['income', 'expenses'].some(
      (section) => Object.keys(month?.[section]?.categories || {}).length > 0,
    ),
  )
}

function sectionBridge(start = {}, end = {}, section) {
  const categoryIds = new Set([...Object.keys(start || {}), ...Object.keys(end || {})])
  return [...categoryIds].map((categoryId) => ({
    key: `${section}:${categoryId}`,
    section,
    categoryId,
    value: Number(end?.[categoryId] || 0) - Number(start?.[categoryId] || 0),
  }))
}
