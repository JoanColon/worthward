/**
 * Conversion of a saved Your Strategy scenario from version 2 to version 3 of its contract
 * (`docs/plans/completed/dynamic-strategy-contract.md`, section 8), for the migration of the saved
 * documents. The app never uses it: a document of another version is an error there.
 *
 * Version 2 stores a Total Return for every class. A total equal to the class estimate was never a
 * decision of the user, so it is left out and keeps following the model. Any other total is kept: the
 * capital appreciation is what remains after the income linked to the class.
 */
import { buildDynamicStrategy } from '../../../src/domain/financial/strategy-opening.js'
import {
  DEFAULT_DIVIDEND_TAX_PERCENT,
  investmentTypeDefinitions,
  strategyClassPaysIncome,
} from '../../shared/plan/what-if.js'

const REMOVED_FIELDS = [
  // Already ignored by the version 2 app.
  'selectedLiabilityId',
  'investmentYields',
  // Replaced by `assumptions` and `realEstateValuation`.
  'investmentReturns',
  'returnSources',
  'dividendTaxPercent',
  'cashAnnualReturnPercent',
  'cashTaxPercent',
]
const present = (value) => value !== '' && value != null && Number.isFinite(Number(value))
const rounded = (value) => Math.round(value * 1e6) / 1e6

/** The gross yield version 2 worked out from the net one: every income of a class had the same tax. */
function savedGrossYield({ netYieldPercent, taxPercent } = {}, ownTax) {
  if (netYieldPercent == null) return 0
  return netYieldPercent / (1 - (ownTax ?? taxPercent ?? DEFAULT_DIVIDEND_TAX_PERCENT) / 100)
}

function upgradeClass({ id, returnPercent }, scenario, linked) {
  const own = {}
  const tax = scenario.dividendTaxPercent?.[id]
  // The tax only had an effect while the class followed the income of the Financial Model.
  const taxApplied = present(tax) && scenario.returnSources?.[id] === 'model'
  if (taxApplied) own.incomeTaxPercent = Number(tax)
  const total = Number(scenario.investmentReturns?.[id] ?? returnPercent)
  const grossYield = strategyClassPaysIncome(id) ?
    savedGrossYield(linked[id], own.incomeTaxPercent) :
    linked[id]?.rentYieldPercent || 0
  if (total !== returnPercent) own.appreciationPercent = rounded(total - grossYield)
  return {
    own,
    report: {
      type: id,
      totalReturnPercent: total,
      grossYieldPercent: rounded(grossYield),
      appreciationPercent: own.appreciationPercent ?? null,
      // What a person has to look at before the migration is applied.
      negativeAppreciation: own.appreciationPercent < 0,
      flooredEstimate: total === returnPercent && grossYield > returnPercent,
      removedTaxPercent: present(tax) && !taxApplied ? Number(tax) : null,
    },
  }
}

function upgradeCash({ cashAnnualReturnPercent: rate, cashTaxPercent: tax }) {
  return {
    ...(present(rate) &&
      (Number(rate) < 0 ?
        { appreciationPercent: Number(rate), grossYieldPercent: 0 } :
        { grossYieldPercent: Number(rate) })),
    ...(present(tax) && { incomeTaxPercent: Number(tax) }),
  }
}

/**
 * @param scenario a version 2 scenario.
 * @param linked what the Financial Model says of each class (`linked` of `buildDynamicStrategy`).
 * @returns `{ scenario, classes }`: the version 3 scenario and, by class, what changed.
 */
export function upgradeStrategyScenario(scenario, linked = {}) {
  const kept = Object.fromEntries(
    Object.entries(scenario).filter(([key]) => !REMOVED_FIELDS.includes(key)),
  )
  const classes = investmentTypeDefinitions.map((definition) =>
    upgradeClass(definition, scenario, linked),
  )
  const assumptions = Object.fromEntries(
    [...classes.map(({ own, report }) => [report.type, own]), ['cash', upgradeCash(scenario)]].filter(
      ([, own]) => Object.keys(own).length > 0,
    ),
  )
  return {
    scenario: {
      ...kept,
      ...(scenario.returnSources?.realEstate === 'scenario' && { realEstateValuation: 'scenario' }),
      ...(Object.keys(assumptions).length > 0 && { assumptions }),
    },
    classes: classes.map(({ report }) => report),
  }
}

/**
 * The upgrade of a scenario with the income of a Financial Model (the options of
 * `buildDynamicStrategy`). It reads the whole workspace, like the saved document, so the result is the
 * same for every member.
 */
export function upgradeSavedScenario({ scenario, ...options }) {
  const { linked } = buildDynamicStrategy({
    ...options,
    memberId: 'all',
    scenario: {
      horizonYears: 1,
      ...(scenario.returnSources?.realEstate === 'scenario' && { realEstateValuation: 'scenario' }),
    },
  })
  return upgradeStrategyScenario(scenario, linked)
}
