/** Reading and persisting the open month of the financial year inside a model transaction. */
import { FieldValue } from 'firebase-admin/firestore'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { readOpenMonthSources } from '../financial-years/service.js'
import { domainError, FINANCIAL_YEAR_SIZE_MESSAGE } from '../callable-errors.js'
import { financialYearGrowthExceedsLimit } from '../../shared/positions/year-size.js'

const ALL_SECTIONS = ['assets', 'liabilities', 'income', 'expenses']

/**
 * Returns the financial year that already contains the open month, creating the month in memory
 * from the current model when it is missing. It only reads, so callers can still write afterwards.
 */
async function openFinancialMonth(
  transaction,
  workspaceReference,
  { financialYear, year, month, today, workspaceEntitlement },
) {
  if (financialYear?.months?.[month]) return financialYear
  const source = await readOpenMonthSources(transaction, workspaceReference, {
    sections: ALL_SECTIONS,
    period: `${year}-${month}`,
    today,
    workspaceEntitlement,
  })
  return applyModelToOpenMonth(financialYear, {
    year,
    month,
    today,
    sections: ALL_SECTIONS,
    ...source,
  }).financialYear
}

/** Persists the financial year produced by `applyModelToOpenMonth`. */
function writeOpenMonth(transaction, reference, open, previous, month) {
  // The one place where a model mutation persists the year: it refuses growth beyond the size budget.
  if (financialYearGrowthExceedsLimit(previous, open.financialYear, month)) {
    throw domainError('resource-exhausted', FINANCIAL_YEAR_SIZE_MESSAGE)
  }
  transaction.set(reference, {
    ...open.financialYear,
    status: 'active',
    ...(previous?.generatedAt ? {} : { generatedAt: FieldValue.serverTimestamp() }),
    updatedAt: FieldValue.serverTimestamp(),
  })
}

export { openFinancialMonth, writeOpenMonth }
