import {
  calculateBreakdownVectors,
  monthlySchedule,
  monthlyVector,
} from '../core/breakdown.js'
import { CALENDAR_MONTH_IDS } from '../core/calendar-months.js'
import {
  DISTRIBUTION_IRREGULAR,
  DISTRIBUTION_SPREAD,
  spreadAnnualAmount,
} from '../core/payment-schedule.js'
import {
  calculateIncomeMonthlySchedule,
  normalizeIncomeCalculationModel,
} from './calculations.js'

/**
 * Income adapter of the canonical breakdown rule. Income stores a calculation, not a calendar, so
 * every calculation is read as its exact twelve-month schedule and the residual is stored as the
 * simplest valid calculation that reproduces its calendar.
 */
export function calculateIncomeBreakdown(source, items) {
  const calculations = [source, ...items].map(({ calculation }) =>
    normalizeIncomeCalculationModel(calculation),
  )
  if (!items.length || calculations.some((calculation) => !calculation)) {
    throw new Error('A complete income calculation is required')
  }
  const [original, ...allocated] = calculations.map((calculation) =>
    monthlyVector(calculateIncomeMonthlySchedule(calculation)),
  )
  const result = calculateBreakdownVectors(original, allocated)
  const { remaining } = result
  return {
    original: monthlySchedule(original),
    allocated: monthlySchedule(result.allocated),
    remaining: monthlySchedule(remaining),
    total: monthlySchedule(result.total),
    delta: monthlySchedule(result.delta),
    annual: result.annual,
    remainingCalculation:
      result.annual.allocated === 0 ?
        calculations[0] :
        residualCalculation(monthlySchedule(remaining), result.annual.remaining),
  }
}

/**
 * A yearly recurring income: spread evenly when the residual is uniform, otherwise an irregular
 * distribution carrying the exact monthly amounts. It is valid in every income category and keeps
 * the calendar of what remains, never an annual approximation.
 */
function residualCalculation(schedule, amount) {
  const spread = spreadAnnualAmount(amount)
  const uniform = CALENDAR_MONTH_IDS.every((month) => schedule[month] === spread[month])
  return uniform ?
      { mode: 'recurring', amount, frequency: 'yearly', distribution: DISTRIBUTION_SPREAD } :
      {
        mode: 'recurring',
        amount,
        frequency: 'yearly',
        distribution: DISTRIBUTION_IRREGULAR,
        monthlyWeights: schedule,
      }
}
