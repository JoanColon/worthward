import { calculateBreakdownVectors } from '../core/breakdown.js'
import { roundMoneyOrZero } from '../core/money.js'
import { positionValueField } from './simple-estimate.js'

/**
 * Assets and Liabilities adapter of the canonical breakdown rule. A position is a single value
 * (`currentValue` or `balance`), so every amount is a one-entry vector. The residual keeps what the
 * known items do not explain and never goes below zero; a larger allocation raises the total.
 */
export function calculatePositionBreakdown(section, source, items) {
  const field = positionValueField(section)
  if (!field) throw new Error('A valid position section is required')
  if (!items.length) throw new Error('Add at least one known item')
  const value = (item) => [roundMoneyOrZero(item[field])]
  const result = calculateBreakdownVectors(value(source), items.map(value))
  return {
    original: result.annual.original,
    allocated: result.annual.allocated,
    remaining: result.annual.remaining,
    total: result.annual.total,
    delta: result.annual.delta,
    valueField: field,
  }
}
