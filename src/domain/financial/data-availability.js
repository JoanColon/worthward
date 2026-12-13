/**
 * Progressive data availability: which financial indicators can be shown with the modules the user
 * has actually provided. No ALIE module is mandatory; every indicator depends only on the inputs
 * it needs. This module decides availability only and never recomputes a financial formula.
 */

/**
 * A module is "known" when the user declared it: it holds information, or setup was completed with
 * no category (an explicit "none"). Untouched modules and selected-but-empty ones stay unknown,
 * because the persisted model cannot tell a default zero from a typed zero (see
 * `docs/plans/active/progressive-financial-setup.md`).
 */
export function isModuleKnown(status) {
  return status === 'ready' || status === 'not-applicable'
}

/**
 * Builds the KPI availability map from the status of each ALIE module
 * (`financialModuleSetupStatus` values).
 */
export function buildDataAvailability({ assets, liabilities, income, expenses } = {}) {
  const known = {
    assets: isModuleKnown(assets),
    liabilities: isModuleKnown(liabilities),
    income: isModuleKnown(income),
    expenses: isModuleKnown(expenses),
  }
  const position = known.assets || known.liabilities
  return {
    known,
    // Financial Position shows as soon as one side of the balance sheet is known.
    position,
    // Net worth with one side missing is partial: it ignores the unknown side.
    netWorth: { available: position, partial: position && !(known.assets && known.liabilities) },
    // Cost of Life shows as soon as income or expenses are known.
    cashFlow: known.income || known.expenses,
    incomeAmount: known.income,
    costAmount: known.expenses,
    savingsCapacity: known.income && known.expenses,
    // Ratios additionally need a positive denominator; the metric returns null otherwise.
    savingsRate: known.income && known.expenses,
    costRatio: known.income && known.expenses,
    // Safety coverage and funded years need what is funded (assets) and the cost it covers.
    safetyCoverage: known.assets && known.expenses,
    fundedYears: known.assets && known.expenses,
    // Everything is known: the setup guide has nothing left to suggest.
    complete: known.assets && known.liabilities && known.income && known.expenses,
  }
}

/** Returns the value only when the indicator is available and finite; otherwise null ("—"). */
export function availableValue(isAvailable, value) {
  if (!isAvailable || value == null) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
