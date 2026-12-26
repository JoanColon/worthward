/**
 * Return assumptions of a Your Strategy scenario (contract version 3). Each class has one set:
 * Capital Appreciation, Gross Income Yield, Income Tax and Reinvestment. A value is the user's own
 * (`user`), else the one linked in the Financial Model (`model`), else the class estimate
 * (`estimate`). Rates are percent per year.
 *
 * Linked income is recorded net of tax, so the net yield is the anchor and the tax only derives the
 * gross one. A gross yield set by the user is the anchor instead, and the tax lowers the net.
 */
import { effectiveMonthlyReturnRateFromAnnualPercent } from '../core/rates.js'
import {
  DEFAULT_DIVIDEND_TAX_PERCENT,
  defaultInflationAnnualPercent,
  investmentTypeDefinitions,
  strategyClassPaysIncome,
} from './what-if.js'

const picked = (own, linked, estimate) => {
  if (own != null) return { value: Number(own), source: 'user' }
  if (linked != null) return { value: linked, source: 'model' }
  return { value: estimate, source: 'estimate' }
}

function withTotals({ appreciation, grossYield, incomeTax, reinvestment, netYield }) {
  return {
    appreciation,
    grossYield,
    incomeTax,
    reinvestment,
    netYieldPercent: netYield,
    grossTotalPercent: appreciation.value + grossYield.value,
    netTotalPercent: appreciation.value + netYield,
  }
}

/**
 * @param own the user's values: `{ appreciationPercent, grossYieldPercent, incomeTaxPercent,
 *   reinvestmentPercent }`, all optional.
 * @param linked the Financial Model's: `{ netYieldPercent, reinvestmentPercent, taxPercent }`.
 */
function resolveClass({ id, returnPercent }, own = {}, linked = {}) {
  if (!strategyClassPaysIncome(id)) {
    const none = { value: 0, source: 'estimate' }
    // The rent of a property is ordinary income, so it is taken out of the suggested appreciation.
    const suggested = Math.max(0, returnPercent - (linked.rentYieldPercent || 0))
    return withTotals({
      appreciation: picked(own.appreciationPercent, null, suggested),
      grossYield: none,
      incomeTax: none,
      reinvestment: { value: 100, source: 'estimate' },
      netYield: 0,
    })
  }
  const isLinked = linked.netYieldPercent != null
  const incomeTax = picked(
    own.incomeTaxPercent,
    linked.taxPercent,
    isLinked ? DEFAULT_DIVIDEND_TAX_PERCENT : 0,
  )
  const keep = 1 - incomeTax.value / 100
  const grossYield = picked(
    own.grossYieldPercent,
    isLinked ? linked.netYieldPercent / keep : null,
    0,
  )
  return withTotals({
    appreciation: picked(
      own.appreciationPercent,
      null,
      Math.max(0, returnPercent - grossYield.value),
    ),
    grossYield,
    incomeTax,
    reinvestment: picked(own.reinvestmentPercent, linked.reinvestmentPercent, 100),
    netYield: grossYield.source === 'model' ? linked.netYieldPercent : grossYield.value * keep,
  })
}

/**
 * Cash pays the interest linked to its accounts (`linkedNetYieldPercent`, net) and the return of the
 * accounts without it (`modelYieldPercent`, before tax). A negative return is a loss, not income.
 *
 * The return of an account is an effective annual rate: 2% is exactly 2% after a year. Linked interest
 * is an annual amount that Income spreads over twelve months. `monthlyRates` keeps the two apart.
 */
function resolveCash(own = {}, linked = {}) {
  const incomeTax = picked(own.incomeTaxPercent, null, 0)
  const keep = 1 - incomeTax.value / 100
  const usesLinked = own.grossYieldPercent == null
  const linkedNet = usesLinked ? (linked.linkedNetYieldPercent ?? 0) : 0
  const effective = usesLinked ? (linked.modelYieldPercent ?? 0) : Number(own.grossYieldPercent)
  const known = linked.linkedNetYieldPercent != null || linked.modelYieldPercent != null
  const netYield = linkedNet + effective * keep
  // The return of an account is not in Income, so only linked interest can be available.
  const modelNet = linked.linkedNetYieldPercent ?? 0
  const linkedAvailable = modelNet * (1 - (linked.linkedReinvestmentPercent ?? 100) / 100)
  const reinvestment = picked(
    own.reinvestmentPercent,
    modelNet > 0 ?
      (1 - linkedAvailable / (modelNet + (linked.modelYieldPercent ?? 0) * keep)) * 100 :
      null,
    100,
  )
  const netRate = linkedNet / 1200 + effectiveMonthlyReturnRateFromAnnualPercent(effective * keep)
  const grossRate =
    linkedNet / keep / 1200 + effectiveMonthlyReturnRateFromAnnualPercent(effective)
  return {
    ...withTotals({
      appreciation: picked(own.appreciationPercent, linked.lossPercent || null, 0),
      grossYield: picked(own.grossYieldPercent, known ? linkedNet / keep + effective : null, 0),
      incomeTax,
      reinvestment,
      netYield,
    }),
    monthlyRates: {
      netYield: netRate,
      tax: grossRate - netRate,
      reinvested:
        reinvestment.source === 'model' && usesLinked ?
          1 - linkedAvailable / 1200 / netRate :
          reinvestment.value / 100,
    },
  }
}

/**
 * @param scenario `assumptions` by class and `cash`, `inflationAnnualPercent` and
 *   `ordinaryIncomeGrowthPercent` (absent follows inflation).
 * @param linked by class and `cash`, what the Financial Model says (see `strategy-opening.js`).
 */
export function resolveStrategyAssumptions({ scenario = {}, linked = {} } = {}) {
  const own = scenario.assumptions || {}
  const inflationPercent = Number(scenario.inflationAnnualPercent ?? defaultInflationAnnualPercent)
  return {
    inflationPercent,
    ordinaryIncomeGrowth: picked(scenario.ordinaryIncomeGrowthPercent, null, inflationPercent),
    cash: resolveCash(own.cash, linked.cash),
    classes: Object.fromEntries(
      investmentTypeDefinitions.map((definition) => [
        definition.id,
        resolveClass(definition, own[definition.id], linked[definition.id]),
      ]),
    ),
  }
}
