/** Expenses planning operations: setup, categories, configuration, breakdown and lifecycle. */
import { FieldValue } from 'firebase-admin/firestore'
import {
  asResidual,
  UNCLASSIFIED_NAME,
  breakdownBlockReason,
  categoryPreviewState,
  samePreviewState,
} from '../../shared/core/breakdown.js'
import { BREAKDOWN_GATE, expenseBreakdownGateForSources } from '../../shared/expenses/breakdown-gate.js'
import { isExpenseTrackingEligible } from '../../shared/expenses/tracker-ux.js'
import {
  defaultExpenseNecessity,
  getExpenseCategory,
  getExpenseSubcategory,
  unclassifiedSubcategoryId,
} from '../../shared/expenses/categories.js'
import {
  buildMonthlyExpenseSchedule,
  EXPENSE_NECESSITIES,
} from '../../shared/expenses/calculations.js'
import { createEqualMemberOwnership } from '../../shared/core/ownership.js'
import { itemsAwaitValues } from '../../shared/core/module-status.js'
import { calculateExpenseBreakdown, isEmptyUnclassified } from '../../shared/expenses/planning.js'
import { applyModelToOpenMonth } from '../financial-years/projection.js'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { CALENDAR_MONTH_IDS } from '../../shared/core/calendar-months.js'
import {
  assertExpenseCategoryFinalState,
  assertOwnershipMembers,
  cleanItem,
  plannedExpense,
  validatedCanonicalItem,
} from './canonical.js'
import {
  applyDefaultSyncOnLink,
  assertLinkedMortgage,
  synchronizeExpenseCandidate,
} from './relations.js'
import { clientItem, documents, withAuditFields } from './documents.js'
import {
  assertCategoryEnabled,
  assertModelItemLimit,
  assertWorkspaceAccess,
  countOtherModelItems,
} from './access.js'
import { openFinancialMonth, writeOpenMonth } from './open-month.js'

/**
 * Turns Tracker recording on or off for a subcategory. It only writes the preference: Planning and
 * the open month are untouched.
 */
async function configureExpenseTracking(firestore, { workspaceId, userId, planning }) {
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const configRef = workspaceRef.collection('modelConfig').doc('expenses')
  const itemsRef = workspaceRef.collection('modelExpenses')
  const trackingConfigRef = workspaceRef.collection('modelConfig').doc('expenseTracking')
  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, configSnapshot, trackingConfigSnapshot] = await Promise.all([
      transaction.get(workspaceRef), transaction.get(configRef), transaction.get(trackingConfigRef),
    ])
    assertWorkspaceAccess(workspaceSnapshot, userId)
    const config = configSnapshot.data() || {}
    if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
    const subcategory = getExpenseSubcategory(planning?.subcategoryId)
    if (!subcategory || typeof planning?.enabled !== 'boolean') throw new Error('A valid tracking selection is required')
    // Tracker only switches preferences; it never creates, enables or reshapes Planning.
    if (planning.enabled) {
      const items = documents(await transaction.get(itemsRef.where('subcategoryId', '==', subcategory.id)))
      if (!items.some((candidate) => candidate.subcategoryId === subcategory.id && isExpenseTrackingEligible(candidate, config))) {
        throw new Error('There is no eligible expense in Planning to track')
      }
    }
    const others = (trackingConfigSnapshot.data()?.enabledSubcategories || []).filter((id) => id !== subcategory.id)
    const enabledSubcategories = planning.enabled ? [...others, subcategory.id] : others
    transaction.set(trackingConfigRef, { schemaVersion: 2, enabledSubcategories, updatedAt: FieldValue.serverTimestamp(), updatedBy: userId })
    return { enabledSubcategories }
  })
}

/** Planning uses the same canonical model and projection boundary as ordinary edits. */
async function mutateExpensePlanning(firestore, { workspaceId, userId, operation, itemId, planning }) {
  if (operation === 'configureExpenseTracking') {
    return configureExpenseTracking(firestore, { workspaceId, userId, planning })
  }
  const today = dateInFinancialTimeZone()
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const configRef = workspaceRef.collection('modelConfig').doc('expenses')
  const itemsRef = workspaceRef.collection('modelExpenses')
  const yearRef = workspaceRef.collection('financialYears').doc(String(year))
  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, configSnapshot, itemsSnapshot, yearSnapshot, trackingSnapshot, liabilitiesSnapshot] = await Promise.all([
      transaction.get(workspaceRef), transaction.get(configRef), transaction.get(itemsRef), transaction.get(yearRef),
      transaction.get(workspaceRef.collection('expenseTracking').doc(`${year}-${month}`)),
      transaction.get(workspaceRef.collection('modelLiabilities')),
    ])
    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)
    const config = { ...(configSnapshot.data() || {}), categories: { ...(configSnapshot.data()?.categories || {}) } }
    const otherModelItems = [
      'setupExpenses',
      'addExpenseCategory',
      'saveExpenseCategoryConfiguration',
      'breakdownExpense',
    ].includes(operation) ?
      await countOtherModelItems(transaction, workspaceRef, workspace, 'modelExpenses') :
      null
    const items = documents(itemsSnapshot)
    const liabilities = documents(liabilitiesSnapshot)
    const openMonthBase = await openFinancialMonth(transaction, workspaceRef, {
      financialYear: yearSnapshot.exists ? yearSnapshot.data() : null,
      year,
      month,
      today,
      workspaceEntitlement: workspace.entitlement,
    })
    // Checked against the open month read in this transaction, so a concurrent Tracker change retries it.
    const assertBreakdownAllowed = (sourceIds) => {
      if (expenseBreakdownGateForSources(sourceIds, trackingSnapshot.data()) === BREAKDOWN_GATE.block) {
        throw new Error('breakdown-blocked-by-tracking')
      }
    }
    let nextItems = [...items]
    const writes = []
    let preview = null
    let configChanged = false
    if (['setupExpenses', 'addExpenseCategory'].includes(operation)) {
      if (operation === 'setupExpenses' && (config.setupCompleted || items.length)) throw new Error('Expenses have already been configured')
      if (operation === 'addExpenseCategory' && !config.setupCompleted) throw new Error('Complete expense onboarding first')
      const categoryIds = planning?.categoryIds
      if (!Array.isArray(categoryIds) || !categoryIds.length || categoryIds.length > 11 || new Set(categoryIds).size !== categoryIds.length) {
        throw new Error('Select at least one expense category')
      }
      for (const categoryId of categoryIds) {
        const category = getExpenseCategory(categoryId)
        if (!category) throw new Error('A valid expense category is required')
        const activeItems = items.filter(
          (candidate) =>
            candidate.categoryId === category.id &&
            !candidate.archived &&
            !isEmptyUnclassified(candidate),
        )
        if (activeItems.length) throw new Error('This category already exists')
        // A residual hidden at zero is still the category's structure: show it again, create nothing.
        const hiddenResiduals = items.filter(
          (candidate) =>
            candidate.categoryId === category.id && !candidate.archived && candidate.isUnclassified === true,
        )
        if (hiddenResiduals.length) {
          for (const residual of hiddenResiduals) {
            const { id, ...current } = residual
            const data = { ...current, ...withAuditFields({ ...cleanItem(residual), plannedAtZero: true }, userId, false) }
            writes.push({ ref: itemsRef.doc(id), data })
            nextItems = nextItems.map((candidate) => candidate.id === id ? { id, ...data } : candidate)
          }
          config.categories[category.id] = { enabled: true }
          continue
        }
        const estimate = { amount: 0, frequency: 'monthly' }
        const expense = validatedCanonicalItem('expenses', {
          categoryId: category.id, subcategoryId: unclassifiedSubcategoryId(category.id),
          itemName: category.nameKey, notes: '', estimate, monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
          variability: 'variable', recurrence: 'recurring', necessity: defaultExpenseNecessity(category.id),
          ownership: createEqualMemberOwnership(workspace.memberIds), entryMode: 'simple', liabilityId: null,
        })
        const ref = itemsRef.doc()
        const data = withAuditFields(expense, userId, true)
        // While the whole section is still a template, a new empty category is one too.
        if (itemsAwaitValues(items)) data.valuePending = true
        nextItems.push({ id: ref.id, ...data })
        writes.push({ ref, data })
        config.categories[category.id] = { enabled: true }
      }
      config.setupCompleted = true
      config.schemaVersion = 1
      configChanged = true
    } else if (operation === 'saveExpenseCategoryConfiguration') {
      if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
      const category = getExpenseCategory(planning?.categoryId)
      if (!category) throw new Error('A valid expense category is required')
      assertCategoryEnabled(config, category.id, 'expenses')
      const categoryItems = items.filter((candidate) => candidate.categoryId === category.id)
      const state = categoryPreviewState(categoryItems, config)
      if (!samePreviewState(planning?.expected, state)) throw new Error('stale-preview')
      if (!Array.isArray(planning?.items) || !planning.items.length || planning.items.length > 100) {
        throw new Error('A configured category requires at least one expense')
      }

      const existingById = new Map(categoryItems.map((candidate) => [candidate.id, candidate]))
      const incomingExistingIds = planning.items.filter(({ id }) => id).map(({ id }) => id).sort()
      const expectedExistingIds = categoryItems.map(({ id }) => id).sort()
      if (JSON.stringify(incomingExistingIds) !== JSON.stringify(expectedExistingIds)) {
        throw new Error('Persisted expenses cannot be removed from the configuration draft')
      }
      const clientIds = planning.items.filter(({ clientId }) => clientId).map(({ clientId }) => clientId)
      if (new Set(clientIds).size !== clientIds.length) throw new Error('Draft expense IDs must be unique')

      const structuralSourceIds = new Set([
        ...(planning.categoryBreakdownSourceId ? [planning.categoryBreakdownSourceId] : []),
        ...(planning.subcategoryBreakdowns || []).map(({ sourceId }) => sourceId),
      ])
      assertBreakdownAllowed([...structuralSourceIds])
      const draftEntries = planning.items.map((entry) => {
        const existing = entry.id ? existingById.get(entry.id) : null
        if (entry.id && !existing) throw new Error('Expense not found')
        if (!entry.id && !entry.clientId) throw new Error('A draft expense ID is required')
        const supplied = Object.fromEntries(
          Object.entries(entry).filter(
            ([key]) =>
              !['id', 'clientId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'].includes(key),
          ),
        )
        const merged = {
          ...(existing ? cleanItem(existing) : {}),
          ...supplied,
          categoryId: category.id,
        }
        // The draft keeps the flag only on placeholders the user did not review.
        if (!existing || supplied.valuePending !== true) delete merged.valuePending
        applyDefaultSyncOnLink('expenses', merged, existing, supplied)
        let expense = validatedCanonicalItem('expenses', merged)
        // New and edited expenses are classified; breakdown sources keep the original
        // classification and untouched history is not backfilled.
        if (!existing) expense = plannedExpense(expense)
        else if (
          !structuralSourceIds.has(entry.id) &&
          !EXPENSE_NECESSITIES.includes(expense.necessity) &&
          !samePreviewState(
            validatedCanonicalItem('expenses', { ...cleanItem(existing), categoryId: category.id }),
            expense,
          )
        ) {
          expense = plannedExpense(expense, existing)
        }
        assertOwnershipMembers(expense.ownership, workspace.memberIds)
        assertLinkedMortgage('expenses', items, expense, entry.id, liabilities)
        synchronizeExpenseCandidate('expenses', expense, liabilities, existing, workspace)
        return { id: entry.id || null, clientId: entry.clientId || null, existing, expense }
      })
      const draftLiabilityIds = draftEntries.map(({ expense }) => expense.liabilityId).filter(Boolean)
      if (new Set(draftLiabilityIds).size !== draftLiabilityIds.length) {
        throw new Error('This mortgage is already linked to another expense')
      }
      const unclassifiedId = unclassifiedSubcategoryId(category.id)
      if (draftEntries.some(({ existing, expense }) => !existing && expense.subcategoryId === unclassifiedId) &&
        categoryItems.some((candidate) => candidate.subcategoryId === unclassifiedId)) {
        throw new Error('Unclassified already exists; assign its budget instead of creating another item')
      }
      const byId = new Map(draftEntries.filter(({ id }) => id).map((entry) => [entry.id, entry]))
      const byClientId = new Map(
        draftEntries.filter(({ clientId }) => clientId).map((entry) => [entry.clientId, entry]),
      )

      if (planning.categoryBreakdownSourceId) {
        const source = byId.get(planning.categoryBreakdownSourceId)
        if (!source || source.existing?.entryMode !== 'simple' || breakdownBlockReason(source.existing)) {
          throw new Error('Breakdown requires an editable simple estimate')
        }
        const allocated = draftEntries
          .filter(
            (entry) =>
              entry !== source &&
              !entry.expense.archived &&
              entry.expense.unclassifiedLevel !== 'category' &&
              entry.expense.entryMode === 'detailed',
          )
          .map(({ expense }) => expense)
        if (!allocated.length) throw new Error('Add at least one subcategory')
        // Generated items keep the distribution between members of the estimate they come from.
        for (const expense of allocated) expense.ownership = source.expense.ownership
        const result = calculateExpenseBreakdown(source.expense, allocated)
        source.expense = validatedCanonicalItem('expenses', asResidual({
          ...source.expense,
          subcategoryId: unclassifiedSubcategoryId(category.id),
          estimate: result.unclassifiedEstimate,
          monthlyAmounts: result.remaining,
        }, 'category'))
      }

      for (const breakdown of planning.subcategoryBreakdowns || []) {
        const source = byId.get(breakdown?.sourceId)
        // Only the Unclassified of a subcategory is consumed here; the one of the category
        // must stay in its own subcategory.
        if (
          source?.existing?.unclassifiedLevel !== 'subcategory' ||
          breakdownBlockReason(source.existing)
        ) {
          throw new Error('Subcategory breakdown requires an editable Unclassified expense')
        }
        const allocatedEntries = (breakdown.clientIds || []).map((clientId) => byClientId.get(clientId))
        if (!allocatedEntries.length || allocatedEntries.some((entry) => !entry)) {
          throw new Error('Add at least one item to the subcategory breakdown')
        }
        if (
          allocatedEntries.some(
            ({ expense }) => expense.subcategoryId !== source.expense.subcategoryId,
          )
        ) {
          throw new Error('Breakdown items must remain in their subcategory')
        }
        for (const { expense } of allocatedEntries) expense.ownership = source.expense.ownership
        const result = calculateExpenseBreakdown(
          source.expense,
          allocatedEntries.map(({ expense }) => expense),
        )
        source.expense = validatedCanonicalItem('expenses', asResidual({
          ...source.expense,
          estimate: result.unclassifiedEstimate,
          monthlyAmounts: result.remaining,
        }, 'subcategory'))
      }

      for (const { id, existing, expense } of draftEntries) {
        if (!existing) continue
        const existingUnclassifiedLevel = existing.isUnclassified ? existing.unclassifiedLevel : null
        if (
          expense.subcategoryId !== existing.subcategoryId &&
          id !== planning.categoryBreakdownSourceId
        ) {
          throw new Error('An existing expense cannot change subcategory')
        }
        if (Boolean(expense.archived) !== Boolean(existing.archived)) {
          throw new Error('Use the explicit archive operation to change expense lifecycle')
        }
        if (
          !structuralSourceIds.has(id) &&
          (expense.entryMode !== existing.entryMode ||
            Boolean(expense.isUnclassified) !== Boolean(existing.isUnclassified) ||
            (expense.unclassifiedLevel || null) !==
              existingUnclassifiedLevel)
        ) {
          throw new Error('Use an explicit breakdown to change expense structure')
        }
      }

      assertExpenseCategoryFinalState(
        draftEntries.map(({ expense }) => ({ ...expense, categoryId: category.id })),
        category.id,
      )

      const committedCategoryItems = []
      for (const entry of draftEntries) {
        if (entry.existing) {
          const data = {
            ...entry.existing,
            ...withAuditFields(entry.expense, userId, false),
          }
          delete data.id
          if (!entry.expense.valuePending) delete data.valuePending
          const ref = itemsRef.doc(entry.id)
          writes.push({ ref, data })
          committedCategoryItems.push({ id: entry.id, ...data })
        } else {
          const ref = itemsRef.doc()
          const data = withAuditFields(entry.expense, userId, true)
          writes.push({ ref, data })
          committedCategoryItems.push({ id: ref.id, ...data })
        }
      }
      nextItems = [
        ...items.filter((candidate) => candidate.categoryId !== category.id),
        ...committedCategoryItems,
      ]
    } else {
      if (!config.setupCompleted) throw new Error('Complete expense onboarding first')
      const source = items.find((candidate) => candidate.id === itemId)
      if (!source) throw new Error('Expense not found')
      if (source.liabilityId) throw new Error('Manage this expense from its linked mortgage')
      let updated = cleanItem(source)
      if (operation === 'breakdownExpense') {
        assertCategoryEnabled(config, source.categoryId, 'expenses')
        if (source.archived || (source.entryMode !== 'simple' && !(source.isUnclassified && source.unclassifiedLevel === 'category'))) {
          throw new Error('Breakdown requires a category estimate or its Unclassified')
        }
        const state = categoryPreviewState(items.filter((candidate) => candidate.categoryId === source.categoryId), config)
        if (!samePreviewState(planning?.expected, state)) throw new Error('stale-preview')
        assertBreakdownAllowed([source.id])
        if (!Array.isArray(planning?.items) || !planning.items.length || planning.items.length > 100) throw new Error('Add at least one known expense')
        const knownItems = planning.items.map((entry) => {
          // A subcategory estimate is that subcategory's own Unclassified, not a named item: it keeps
          // its structure. Every other new item is ordinary and never inherits the source's.
          const isSubcategoryEstimate = entry.isUnclassified === true && entry.unclassifiedLevel === 'subcategory'
          const structure = { isUnclassified: undefined, unclassifiedLevel: undefined }
          if (isSubcategoryEstimate) Object.assign(structure, { itemName: UNCLASSIFIED_NAME, isUnclassified: true, unclassifiedLevel: 'subcategory' })
          // New items take their own classification or their subcategory default, never the source's.
          const validated = validatedCanonicalItem('expenses', { ...cleanItem(source), ...entry,
            categoryId: source.categoryId, entryMode: 'detailed', necessity: entry.necessity,
            ownership: source.ownership,
            archived: undefined, liabilityId: null,
            ...structure,
          })
          delete validated.archived
          if (!isSubcategoryEstimate) {
            delete validated.isUnclassified
            delete validated.unclassifiedLevel
          }
          delete validated.valuePending
          const candidate = plannedExpense(validated)
          assertOwnershipMembers(candidate.ownership, workspace.memberIds)
          return candidate
        })
        if (knownItems.some((expense) => expense.subcategoryId === unclassifiedSubcategoryId(source.categoryId))) {
          throw new Error('Known expenses cannot be created in Unclassified')
        }
        preview = calculateExpenseBreakdown(source, knownItems)
        // Keep the original estimate frequency and exact residual calendar, never redistribute it.
        updated = asResidual({
          ...updated,
          subcategoryId: unclassifiedSubcategoryId(source.categoryId),
          monthlyAmounts: preview.remaining,
          estimate: preview.unclassifiedEstimate,
        }, 'category')
        for (const expense of knownItems) {
          const ref = itemsRef.doc()
          const data = withAuditFields(expense, userId, true)
          nextItems.push({ id: ref.id, ...data })
          writes.push({ ref, data })
        }
      } else {
        if (operation === 'restoreExpense' && !source.archived) throw new Error('This expense is not archived')
        updated.estimate = { ...source.estimate, amount: 0 }
        updated.monthlyAmounts = Object.fromEntries(CALENDAR_MONTH_IDS.map((name) => [name, 0]))
        if (operation === 'archiveExpense') updated.archived = true
        else delete updated.archived
      }
      updated = validatedCanonicalItem('expenses', updated)
      const data = { ...source, ...withAuditFields(updated, userId, false) }
      delete data.id
      if (!updated.archived) delete data.archived
      // Breaking an estimate down is the user providing it.
      if (operation === 'breakdownExpense') delete data.valuePending
      nextItems = nextItems.map((candidate) => candidate.id === itemId ? { id: itemId, ...data } : candidate)
      writes.push({ ref: itemsRef.doc(itemId), data })
      // Same structural contract as the category configuration, over the state the operation leaves.
      if (operation === 'breakdownExpense') assertExpenseCategoryFinalState(nextItems, source.categoryId)
      if (operation === 'restoreExpense') {
        assertExpenseCategoryFinalState(
          nextItems,
          source.categoryId,
          'This expense cannot be restored because the category already contains an active expense structure.',
        )
      }
    }
    assertModelItemLimit(otherModelItems, items.length, nextItems.length)
    const open = applyModelToOpenMonth(openMonthBase, {
      year, month, today, config: { expenses: config }, expenses: nextItems, liabilities,
      sections: ['expenses'],
      trackingMonth: trackingSnapshot.data(),
      workspaceEntitlement: workspace.entitlement,
    })
    writes.forEach(({ ref, data }) => transaction.set(ref, data))
    if (configChanged) transaction.set(configRef, { ...config, updatedAt: FieldValue.serverTimestamp(), updatedBy: userId })
    if (open.status !== 'closed') writeOpenMonth(transaction, yearRef, open, openMonthBase, month)
    return { year, config, expenses: nextItems.map((expense) => clientItem(expense.id, expense)), preview }
  })
}

export { mutateExpensePlanning }
