// Pure edits applied to a Your Strategy scenario draft. They only compute the next allocation or
// investment mix; persistence and normalisation stay with the scenario draft and the what-if store.
import {
  DEFAULT_DIVIDEND_TAX_PERCENT,
  STRATEGY_ASSUMPTION_RANGES,
} from '../../../functions/shared/plan/what-if.js'

// Two decimals, the precision the scenario stores: a total that is valid here stays valid when saved.
function clampPercent(value) {
  return Math.round(Math.min(100, Math.max(0, Number(value) || 0)) * 100) / 100
}

function sumPercent(values) {
  return Number(values.reduce((sum, value) => sum + value, 0).toFixed(2))
}

/** Total of the monthly split. It may differ from 100 while editing, but only 100 can be saved. */
export function allocationTotal(allocation) {
  return sumPercent(Object.values(allocation))
}

/** Total of the investment mix, under the same rule as `allocationTotal`. */
export function investmentMixTotal(mix) {
  return sumPercent(Object.values(mix).map(({ allocation }) => allocation))
}

/** Sets one share of the monthly split and leaves the others as they are. */
export function setAllocation(allocation, key, value) {
  return { ...allocation, [key]: clampPercent(value) }
}

/** Sets one share of the investment mix and leaves the others as they are. */
export function setInvestmentMixAllocation(mix, id, value) {
  return { ...mix, [id]: { ...mix[id], allocation: clampPercent(value) } }
}

/** Adds an asset type without a share yet: the others keep theirs. */
export function addInvestmentType(mix, type) {
  return { ...mix, [type]: { allocation: 0 } }
}

/** Removes an asset type; its share is left to assign. */
export function removeInvestmentType(mix, id) {
  return Object.fromEntries(Object.entries(mix).filter(([key]) => key !== id))
}

/**
 * The net total return of a type as the single value of the Basic view. It is never stored: editing it
 * sets one component and keeps the other. The return of Cash is its interest, so it sets the gross yield
 * that leaves that net after tax; every other type sets the appreciation.
 *
 * @param assumptions the resolved ones of the type (`resolveStrategyAssumptions`).
 */
export function netTotalField(type, assumptions) {
  const { appreciation, grossYield, incomeTax, netYieldPercent, netTotalPercent } = assumptions
  const isCash = type === 'cash'
  const [field, own, kept, keep] = isCash
    ? ['grossYieldPercent', grossYield, appreciation.value, 1 - incomeTax.value / 100]
    : ['appreciationPercent', appreciation, netYieldPercent, 1]
  const [min, max] = STRATEGY_ASSUMPTION_RANGES[field]
  // A suggested appreciation of zero means that the income alone sets the total.
  const setByIncome = !isCash && own.source === 'estimate' && !own.value && netYieldPercent > 0
  return {
    field,
    value: netTotalPercent,
    source: setByIncome ? grossYield.source : own.source,
    range: [Math.ceil(min * keep + kept), Math.min(100, Math.floor(max * keep + kept))],
    // Without the noise of the subtraction (8 - 2.9 = 5.1, not 5.1000000000000005).
    changes: (total) => ({ [field]: Number(((total - kept) / keep).toFixed(10)) }),
  }
}

/**
 * Starting values to simulate the tax of an income whose gross is unknown: the gross yield and tax that
 * leave the net yield it has now, so nothing changes until the user edits them.
 */
export function initialGrossYield({ netYieldPercent, incomeTax }) {
  const tax = incomeTax.source === 'user' ? incomeTax.value : DEFAULT_DIVIDEND_TAX_PERCENT
  return {
    grossYieldPercent: Number((netYieldPercent / (1 - tax / 100)).toFixed(10)),
    incomeTaxPercent: tax,
  }
}

export const INFLATION_RANGE = Object.freeze([0, 100])

/**
 * Parser of a percent field: the number, or `null` when it is not one or is out of its range. An
 * assumption out of range is rejected while editing, never replaced by the nearest valid one.
 */
export function percentInRange([min, max]) {
  return (raw) => {
    const value = Number(raw)
    return raw === '' || raw == null || !(value >= min && value <= max) ? null : value
  }
}

/** The user's assumptions after changing some fields of a type; a `null` field is removed. */
export function setAssumptions(assumptions = {}, type, changes) {
  const own = Object.fromEntries(
    Object.entries({ ...assumptions[type], ...changes }).filter(([, value]) => value != null),
  )
  const next = { ...assumptions, [type]: own }
  if (!Object.keys(own).length) delete next[type]
  return next
}
