/**
 * Stages the Quick start model inside the transaction that creates the workspace, with the same
 * validators, configuration contract and open-month projection as ordinary model mutations.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { createEqualMemberOwnership } from '../../shared/core/ownership.js'
import { buildQuickStartModel } from '../../shared/workspaces/quick-start.js'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { validatedCanonicalItem } from '../financial-model/canonical.js'
import { withAuditFields } from '../financial-model/documents.js'
import { writeOpenMonth } from '../financial-model/open-month.js'
import { writeCategoryConfiguration } from '../financial-model/service.js'

const COLLECTIONS = {
  assets: 'modelAssets',
  liabilities: 'modelLiabilities',
  income: 'modelIncome',
  expenses: 'modelExpenses',
}

/** Writes only: the workspace is new, so there is nothing to read. */
function stageQuickStartModel(transaction, workspaceReference, { userId, workspace }) {
  const { items, trackedSubcategories } = buildQuickStartModel({
    ownership: createEqualMemberOwnership(workspace.memberIds),
  })
  const config = {}
  const sources = {}
  for (const [section, collection] of Object.entries(COLLECTIONS)) {
    sources[section] = items[section].map((item) => {
      const data = withAuditFields(validatedCanonicalItem(section, item), userId, true)
      const reference = workspaceReference.collection(collection).doc()
      transaction.create(reference, data)
      return { id: reference.id, ...data }
    })
    const categories = Object.fromEntries(
      items[section].map(({ categoryId }) => [categoryId, { enabled: true }]),
    )
    config[section] = { setupCompleted: true, categories }
    writeCategoryConfiguration(
      transaction,
      workspaceReference.collection('modelConfig').doc(section),
      { exists: false },
      categories,
      userId,
    )
  }
  transaction.create(workspaceReference.collection('modelConfig').doc('expenseTracking'), {
    schemaVersion: 2,
    enabledSubcategories: trackedSubcategories,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: userId,
  })

  const today = dateInFinancialTimeZone()
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const open = applyModelToOpenMonth(null, {
    year,
    month,
    today,
    config,
    ...sources,
    workspaceEntitlement: workspace.entitlement,
  })
  writeOpenMonth(
    transaction,
    workspaceReference.collection('financialYears').doc(String(year)),
    open,
    null,
    month,
  )
}

export { stageQuickStartModel }
