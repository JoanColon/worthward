/**
 * Calculated, in-memory annual plan of the Financial Model. It composes the shared month builders and position calculations into a document with the same shape as a materialized financial year, so every existing selector reads it unchanged. It never persists, reconciles tracking, or applies historical corrections.
 */
import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import {
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
} from './month-builders.js'
import { calculatePositionsAt } from './position-calculations.js'

/**
 * Builds the twelve-month plan of a year from the current model documents.
 * Positions are the effective position at `asOfDate` repeated in every month, mirroring the
 * materialized year; flows are the model's own monthly amounts (estimated equals effective).
 */
export function buildAnnualPlan({
  year,
  asOfDate,
  config = {},
  assets = [],
  liabilities = [],
  income = [],
  expenses = [],
  workspaceEntitlement,
} = {}) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) {
    throw new Error('A valid financial year is required')
  }
  const positions = calculatePositionsAt({
    assets,
    liabilities,
    asOfDate,
    workspaceEntitlement,
  })
  const months = Object.fromEntries(
    CALENDAR_MONTH_IDS.map((monthName, monthIndex) => [
      String(monthIndex + 1).padStart(2, '0'),
      {
        assets: buildPositionMonth(config.assets?.categories || {}, positions.assets, 'currentValue', {
          asOfDate,
        }),
        liabilities: buildPositionMonth(
          config.liabilities?.categories || {},
          positions.liabilities,
          'balance',
          { asOfDate },
        ),
        income: buildIncomeMonth(config.income?.categories || {}, income, monthIndex),
        expenses: buildExpenseMonth(
          config.expenses?.categories || {},
          expenses,
          undefined,
          monthName,
          liabilities,
          year,
          monthIndex,
          workspaceEntitlement,
        ),
      },
    ]),
  )
  return { schemaVersion: 2, year, months }
}

/**
 * Composes the current year for Progress: months recorded by the backend (`closed`, or the open
 * month's `current`) up to and including the open month come from the materialized financial
 * year, and the remaining months come from the model plan as `projected` estimates. A month
 * without a recorded status was never observed and is not invented; only the open month falls
 * back to the plan (flagged `positionSource: 'model'`: an estimate, not a record). It never annualizes, rolls a window, or recalculates recorded months.
 */
export function composeCurrentYear({ recorded, plan, month } = {}) {
  if (!plan?.months) return recorded || null
  const openMonth = Number(month)
  const recordedMonths = recorded?.months || {}
  const months = {}
  for (const id of Object.keys(plan.months).sort()) {
    const index = Number(id)
    const status = recordedMonths[id]?.positionStatus
    if (index > openMonth) months[id] = { ...plan.months[id], positionStatus: 'projected' }
    else if (index <= openMonth && ['closed', 'current'].includes(status)) {
      months[id] = recordedMonths[id]
    } else if (index === openMonth) months[id] = { ...plan.months[id], positionStatus: 'current', positionSource: 'model' }
  }
  // `flowBasis` keeps the model's complete annual plan available for the annual figures of a
  // year that is not fully recorded; it is never persisted.
  return { ...plan, ...(recorded ? { id: recorded.id } : {}), months, flowBasis: plan.months }
}
