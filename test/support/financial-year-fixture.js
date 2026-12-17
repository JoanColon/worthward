/**
 * Test-only builder of a twelve-month financial year document from model documents. Production
 * never materializes a whole year: it writes the open month with `applyModelToOpenMonth`.
 */
import { CALENDAR_MONTH_IDS } from '../../functions/shared/core/calendar-months.js'
import {
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
} from '../../functions/shared/positions/month-builders.js'

export function buildFinancialYearFixture(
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
    workspaceEntitlement,
    asOfDate = null,
  },
) {
  const affected = new Set(sections)
  const months = Object.fromEntries(
    CALENDAR_MONTH_IDS.map((monthName, monthIndex) => {
      const monthKey = String(monthIndex + 1).padStart(2, '0')
      const previous = financialYear?.months?.[monthKey] || {}
      const closed = previous.positionStatus === 'closed'
      const keep = (section) => previous[section] || { categories: {} }
      return [
        monthKey,
        {
          ...Object.fromEntries(
            ['positionStatus', 'positionAsOf', 'positionCalculatedAt']
              .filter((field) => previous[field] != null)
              .map((field) => [field, previous[field]]),
          ),
          assets:
            affected.has('assets') && !closed
              ? buildPositionMonth(config.assets?.categories || {}, assets, 'currentValue', {
                  asOfDate,
                })
              : keep('assets'),
          liabilities:
            affected.has('liabilities') && !closed
              ? buildPositionMonth(config.liabilities?.categories || {}, liabilities, 'balance', {
                  asOfDate,
                })
              : keep('liabilities'),
          income:
            affected.has('income') && !closed
              ? buildIncomeMonth(config.income?.categories || {}, income, monthIndex)
              : keep('income'),
          expenses:
            affected.has('expenses') && !closed
              ? buildExpenseMonth(
                  config.expenses?.categories || {},
                  expenses,
                  trackingMonths[`${year}-${monthKey}`],
                  monthName,
                  liabilities,
                  year,
                  monthIndex,
                  workspaceEntitlement,
                )
              : keep('expenses'),
        },
      ]
    }),
  )
  return {
    ...Object.fromEntries(
      ['status', 'generatedAt', 'updatedAt']
        .filter((field) => financialYear?.[field] != null)
        .map((field) => [field, financialYear[field]]),
    ),
    schemaVersion: 2,
    year,
    months,
  }
}
