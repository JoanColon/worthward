/**
 * Deterministic real-estate valuation rules based on completed months since purchase and an annual appreciation percentage.
 */
import { completedCalendarMonths, requireCanonicalDate } from '../core/dates.js'
import { roundMoneyOrZero } from '../core/money.js'

/**
 * Calculates a property valuation compounding the annual appreciation month by month: the value
 * changes at each completed month since the purchase, so `(1 + rate) ^ (months / 12)` and a
 * projection that grows monthly at the same rate give the same figure.
 */
export function calculateRealEstateValuation(model, asOfDate) {
  const purchasePrice = requireNonNegativeNumber(model?.purchasePrice, 'purchase price')
  const annualAppreciationPercent = requireFiniteNumber(
    model?.annualAppreciationRate,
    'annual appreciation rate',
  )
  const purchaseDate = requireCanonicalDate(model?.purchaseDate, 'purchase date')
  const valuationDate = requireCanonicalDate(asOfDate, 'valuation date')
  if (purchaseDate > valuationDate) throw new RangeError('The purchase date cannot be in the future')
  if (annualAppreciationPercent < -100 || annualAppreciationPercent > 100) {
    throw new RangeError('A valid annual appreciation rate is required')
  }

  const completedMonths = completedCalendarMonths(purchaseDate, valuationDate)
  return roundMoneyOrZero(
    purchasePrice * Math.pow(1 + annualAppreciationPercent / 100, completedMonths / 12),
  )
}

/**
 * Returns validated finite number or throws when the supplied value is invalid.
 */
function requireFiniteNumber(value, label) {
  const number = Number(value)
  if (!Number.isFinite(number)) throw new RangeError(`A valid ${label} is required`)
  return number
}

/**
 * Returns validated non negative number or throws when the supplied value is invalid.
 */
function requireNonNegativeNumber(value, label) {
  const number = requireFiniteNumber(value, label)
  if (number < 0) throw new RangeError(`A valid ${label} is required`)
  return number
}
