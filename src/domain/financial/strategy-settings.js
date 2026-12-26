import {
  MAX_DIVIDEND_TAX_PERCENT,
  investmentTypeDefinitions,
  maxInvestmentVolatilityPercent,
  returnSourceIsOptIn,
} from '../../../functions/shared/plan/what-if.js'

// Pure edits applied to a Your Strategy scenario draft. They only compute the next allocation or
// investment mix; persistence and normalisation stay with the scenario draft and the what-if store.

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

export function clampInflation(value) {
  return clampPercent(value)
}

/** The Total Return is signed: a bond can pay a high yield and still lose value. */
export function clampInvestmentReturn(value) {
  return Math.min(100, Math.max(-100, Number(value) || 0))
}

export function clampDividendTax(value) {
  return Math.min(MAX_DIVIDEND_TAX_PERCENT, Math.max(0, Number(value) || 0))
}

export function clampInvestmentVolatility(value) {
  return Math.min(maxInvestmentVolatilityPercent, Math.max(0, Number(value) || 0))
}

export function clampCashReturn(value) {
  return Math.min(100, Math.max(-100, Number(value) || 0))
}

/**
 * The `returnSources` of a scenario after choosing, for one asset type, between the return of the
 * financial model and the scenario's own. Only the choice that differs from the type's default is
 * stored: the model for real estate is the default, the scenario for stock market and fixed income.
 */
export function setReturnSource(returnSources, type, useModel) {
  const next = { ...returnSources }
  // Real estate follows the model by default; stock market and fixed income follow the scenario.
  const optIn = returnSourceIsOptIn(type)
  if (useModel === !optIn) delete next[type]
  else next[type] = optIn ? 'model' : 'scenario'
  return next
}

/**
 * The scenario changes that bring one investment type back to its defaults: its expected return and
 * volatility, and the financial model as the source of its return when `hasModelReturn`.
 */
export function restoreInvestmentDefaults(scenario, type, { hasModelReturn = false } = {}) {
  const definition = investmentTypeDefinitions.find(({ id }) => id === type)
  const changes = {
    investmentReturns: { ...scenario.investmentReturns, [type]: definition.returnPercent },
    investmentVolatilities: {
      ...scenario.investmentVolatilities,
      [type]: definition.volatilityPercent,
    },
    // And the tax on its income back to none.
    dividendTaxPercent: Object.fromEntries(
      Object.entries(scenario.dividendTaxPercent || {}).filter(([key]) => key !== type),
    ),
  }
  if (hasModelReturn) {
    changes.returnSources = setReturnSource(scenario.returnSources, type, true)
  } else if (returnSourceIsOptIn(type) && scenario.returnSources?.[type]) {
    changes.returnSources = setReturnSource(scenario.returnSources, type, false)
  }
  return changes
}
