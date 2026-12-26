// Pure edits applied to a Your Strategy scenario draft. They only compute the next allocation or
// investment mix; persistence and normalisation stay with the scenario draft and the what-if store.
import {
  DEFAULT_DIVIDEND_TAX_PERCENT,
  STRATEGY_ASSUMPTION_RANGES,
} from '../../../functions/shared/plan/what-if.js'

function clampPercent(value) {
  return Math.min(100, Math.max(0, Number(value) || 0))
}

/** Moves the monthly split so that `key` changes by `delta` points and the total stays at 100. */
export function adjustAllocation(allocation, key, delta) {
  const next = { ...allocation }
  if (key === 'invest') {
    if (delta > 0) {
      let remaining = Math.min(delta, next.cash + next.debt)
      const cashChange = Math.min(next.cash, remaining)
      next.cash -= cashChange
      remaining -= cashChange
      next.debt -= Math.min(next.debt, remaining)
      next.invest = 100 - next.cash - next.debt
    } else {
      const change = Math.min(-delta, next.invest)
      next.invest -= change
      next.cash += change
    }
  } else {
    const change = delta > 0 ? Math.min(delta, next.invest) : -Math.min(-delta, next[key])
    next[key] += change
    next.invest -= change
  }
  return next
}

export function setAllocation(allocation, key, value) {
  return adjustAllocation(allocation, key, clampPercent(value) - allocation[key])
}

function cloneMix(mix) {
  return Object.fromEntries(Object.entries(mix).map(([id, value]) => [id, { ...value }]))
}

/** Returns the next investment mix, or null when the change is not possible. */
function adjustInvestmentMix(currentMix, id, delta) {
  const mix = cloneMix(currentMix)
  if (!mix[id]) return null
  const otherIds = Object.keys(mix).filter((key) => key !== id)
  if (!otherIds.length) return null

  if (delta > 0) {
    const donor = otherIds.sort((left, right) => mix[right].allocation - mix[left].allocation)[0]
    const change = Math.min(delta, mix[donor].allocation)
    mix[donor].allocation -= change
    mix[id].allocation += change
  } else {
    const receiver =
      id !== 'stockMarket' && mix.stockMarket
        ? 'stockMarket'
        : otherIds.sort((left, right) => mix[right].allocation - mix[left].allocation)[0]
    const change = Math.min(-delta, mix[id].allocation)
    mix[id].allocation -= change
    mix[receiver].allocation += change
  }
  return mix
}

export function setInvestmentMixAllocation(currentMix, id, value) {
  const current = currentMix[id]?.allocation
  if (current == null) return null
  return adjustInvestmentMix(currentMix, id, clampPercent(value) - current)
}

/** Adds an asset type funded with up to 10 points from the largest holding. */
export function addInvestmentType(currentMix, type) {
  const mix = cloneMix(currentMix)
  const donor = Object.keys(mix).sort(
    (left, right) => mix[right].allocation - mix[left].allocation,
  )[0]
  const allocationToAdd = Math.min(10, mix[donor]?.allocation || 0)
  if (!type || !allocationToAdd) return null
  mix[donor].allocation -= allocationToAdd
  mix[type] = { allocation: allocationToAdd }
  return mix
}

export function removeInvestmentType(currentMix, id) {
  const mix = cloneMix(currentMix)
  const recipient = Object.keys(mix)
    .filter((key) => key !== id)
    .sort((left, right) => mix[right].allocation - mix[left].allocation)[0]
  if (!mix[id] || !recipient) return null
  mix[recipient].allocation += mix[id].allocation || 0
  delete mix[id]
  return mix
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
