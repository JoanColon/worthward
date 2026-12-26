/**
 * What a person should review before relying on Your Strategy or Retirement, from what the
 * simulations report. It decides nothing about the figures. An `error` stops the projection at the point
 * where it no longer makes sense; a `warning` only says it can be inaccurate.
 *
 * Issue: `{ id, level, params, note, items, sections, action }`. `id` names its texts
 * (`simulationIssues.issues`), `items` the financial items to open (`{ section, categoryId, id, name }`),
 * `sections` whole pages (`income`, `expenses`) and `action` something the page itself opens.
 */
const issue = (id, level, extra = {}) => ({
  id,
  level,
  params: {},
  note: null,
  items: [],
  sections: [],
  action: null,
  ...extra,
})
const warning = (id, extra) => issue(id, 'warning', extra)
const error = (id, extra) => issue(id, 'error', extra)
const sum = (items, value) => items.reduce((total, item) => total + value(item), 0)

const incomeItem =
  (categoryId) =>
  ({ id, name }) => ({ section: 'income', categoryId, id, name })
const debtItem = ({ id, categoryId, name }) => ({ section: 'liabilities', categoryId, id, name })

/** Investment income that follows no balance: without an asset, or with one that cannot carry it. */
function investmentIncomeIssues(items) {
  const loose = items.filter(({ portfolioAssetId }) => !portfolioAssetId)
  const withoutBalance = items.filter(({ portfolioAssetId }) => portfolioAssetId)
  const report = (id, found) => {
    const reinvested = sum(
      found,
      ({ annualAmount, disposablePercent }) => (annualAmount * (100 - disposablePercent)) / 100,
    )
    return warning(id, {
      items: found.map(incomeItem('investments')),
      // It has no asset to go to, so it is in no total.
      note: reinvested > 0 ? { id: 'reinvestedNotCounted', params: { amount: reinvested } } : null,
    })
  }
  const onlyDividends = loose.every(({ subcategoryId }) => subcategoryId === 'dividends')
  return [
    ...(loose.length
      ? [report(onlyDividends ? 'unlinkedDividends' : 'unlinkedIncome', loose)]
      : []),
    ...(withoutBalance.length ? [report('incomeWithoutBalance', withoutBalance)] : []),
  ]
}

/** The issues of the Financial Model, the same for both simulations. */
function modelIssues({ notices, debts, opening }) {
  const unlinkedDebts = debts.filter(({ id }) => notices.unlinkedDebtIds.includes(id))
  const onlyMortgages = unlinkedDebts.every(({ categoryId }) => categoryId === 'mortgage')
  return [
    ...(unlinkedDebts.length
      ? [
          warning(onlyMortgages ? 'unlinkedMortgage' : 'unlinkedDebt', {
            items: unlinkedDebts.map(debtItem),
          }),
        ]
      : []),
    ...(notices.unmodeledDebts.length
      ? [warning('unmodeledDebt', { items: notices.unmodeledDebts.map(debtItem) })]
      : []),
    ...investmentIncomeIssues(notices.unlinkedIncome.items),
    ...(notices.unlinkedRents.length
      ? [warning('unlinkedRent', { items: notices.unlinkedRents.map(incomeItem('rental')) })]
      : []),
    ...(notices.models.length
      ? [
          warning('propertyModel', {
            items: notices.models.map(({ id, name }) => ({
              section: 'assets',
              categoryId: 'real_estate',
              id,
              name,
            })),
          }),
        ]
      : []),
    ...(opening.costOfLife > 0 ? [] : [warning('costOfLifeZero', { sections: ['expenses'] })]),
  ]
}

/**
 * @param strategy the result of `buildDynamicStrategy` and `projection` its `projectStrategy`.
 * @param deficitDate the date of the first month without savings, when there is one.
 */
export function strategyIssues({ strategy, projection, deficitDate = null }) {
  const { firstDeficitMonth, deficit } = projection.viability
  return [
    ...(firstDeficitMonth == null
      ? []
      : [
          error(firstDeficitMonth === 1 ? 'deficitNow' : 'deficitLater', {
            params: { amount: deficit, date: deficitDate },
            sections: ['income', 'expenses'],
            action: 'assumptions',
          }),
        ]),
    ...modelIssues(strategy),
  ]
}

/**
 * @param plan the result of `buildRetirementPlan`, ready or not.
 * @param strategy `null` when the Your Strategy scenario it uses was deleted.
 */
export function retirementIssues({ strategy, plan }) {
  const own = {
    strategyScenarioDeleted: () => error('strategyScenarioDeleted'),
    notViable: () =>
      error('retirementDeficit', {
        params: { amount: plan.accumulation.deficit, year: plan.accumulation.deficitYear },
        sections: ['income', 'expenses'],
      }),
    costBelowDebtPayments: () =>
      error('costBelowDebtPayments', { params: { amount: plan.minimumAnnualCost } }),
  }[plan?.status === 'unavailable' ? plan.reason : null]
  const active = plan?.status === 'ready' ? plan.warnings : {}
  // A Cost of Life set for the retirement replaces the one of the Financial Model.
  const ownCost = plan?.status === 'ready' && !plan.linked.annualCost
  return [
    ...(own ? [own()] : []),
    ...(active.accumulationNotViable ? [warning('ownStartingValues')] : []),
    ...(active.zeroWealth ? [warning('noWealth')] : []),
    ...(active.yieldAboveReturn ? [warning('yieldAboveReturn')] : []),
    ...(strategy ? modelIssues(strategy) : []).filter(
      ({ id }) => !(ownCost && id === 'costOfLifeZero'),
    ),
  ]
}
