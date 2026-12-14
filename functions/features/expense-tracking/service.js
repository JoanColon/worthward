/** Server-owned expense tracking mutations and atomic financial-year reconciliation. */
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import {
  isExpenseTrackingEligible,
  isFutureTrackingPeriod,
} from '../../shared/expenses/tracker-ux.js'
import { expenseReviewItems, expenseReviewState } from '../../shared/expenses/review.js'
import { samePreviewState } from '../../shared/core/breakdown.js'
import { applyModelToOpenMonth, applyTrackingMonth } from '../financial-years/projection.js'
import { readOpenMonthSources } from '../financial-years/service.js'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { isValidOwnershipAllocation, cloneOwnershipAllocation } from '../../shared/core/ownership.js'
import { normalizeNonNegativeMoneyOrNull } from '../../shared/core/money.js'
import {
  addTrackedItem,
  deleteTrackedItem,
  emptyExpenseTrackingMonth,
  normalizeTrackingMonth,
  setItemTrackingDecision,
  TRACKING_DECISIONS,
  updateTrackedItem,
} from '../../shared/expenses/tracking.js'
import { assertText } from '../../shared/core/validation.js'

const OPERATIONS = new Set(['createEntry', 'updateEntry', 'deleteEntry', 'setReconciliation'])

function expenseTrackingMutationInput(data = {}, userId) {
  return {
    workspaceId: String(data.workspaceId || '').trim(),
    userId,
    period: String(data.period || '').trim(),
    operation: data.operation,
    entryId: data.entryId == null ? null : String(data.entryId),
    entry: data.entry,
    decisions: data.decisions,
    expected: data.expected,
    confirmedZeroItemIds: data.confirmedZeroItemIds,
  }
}

/**
 * Applies one explicit Tracker correction. Only the affected items of the month's FinancialYear
 * snapshot are recalculated; Planning, positions, income and other items stay untouched.
 */
async function mutateExpenseTracking(firestore, input, { now = new Date() } = {}) {
  const { workspaceId, userId, period, operation } = input
  assertText(workspaceId, 'A workspace is required')
  assertMutableWorkspaceId(workspaceId)
  assertText(userId, 'Authentication is required')
  assertPeriod(period)
  if (!OPERATIONS.has(operation)) throw new Error('A valid tracking operation is required')
  if (isFutureTrackingPeriod(period, now)) {
    throw new Error('Future months cannot be tracked')
  }

  const year = period.slice(0, 4)
  const monthKey = period.slice(5, 7)
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const monthRef = workspaceRef.collection('expenseTracking').doc(period)
  const financialYearRef = workspaceRef.collection('financialYears').doc(year)
  const expensesConfigRef = workspaceRef.collection('modelConfig').doc('expenses')
  const trackingConfigRef = workspaceRef.collection('modelConfig').doc('expenseTracking')
  const expensesRef = workspaceRef.collection('modelExpenses')
  // Model items are only needed to validate a new record (one item) or to review a month (all of
  // them); editing and deleting work on the month's snapshot.
  const creating = operation === 'createEntry'
  const reconciling = operation === 'setReconciliation'
  const requestedItemId = String(input.entry?.itemId || '')
  const readsItem = creating && requestedItemId && !requestedItemId.includes('/')
  const generatedEntryId = creating ? expensesRef.doc().id : null

  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, monthSnapshot, financialYearSnapshot, expensesConfigSnapshot, trackingConfigSnapshot, itemSnapshot, expensesSnapshot] =
      await Promise.all([
        transaction.get(workspaceRef),
        transaction.get(monthRef),
        transaction.get(financialYearRef),
        transaction.get(expensesConfigRef),
        creating || reconciling ? transaction.get(trackingConfigRef) : null,
        readsItem ? transaction.get(expensesRef.doc(requestedItemId)) : null,
        reconciling ? transaction.get(expensesRef) : null,
      ])

    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)
    // The open month is created from the current model when it does not exist yet; a past month
    // that was never recorded is absent data and cannot be tracked.
    const today = dateInFinancialTimeZone(now)
    let financialYearData = financialYearSnapshot.exists ? financialYearSnapshot.data() : null
    if (!financialYearData?.months?.[monthKey]) {
      if (period !== today.slice(0, 7)) {
        throw new Error('The financial year month must exist before tracking expenses')
      }
      const sections = ['assets', 'liabilities', 'income', 'expenses']
      financialYearData = applyModelToOpenMonth(financialYearData, {
        year: Number(year),
        month: monthKey,
        today,
        sections,
        ...(await readOpenMonthSources(transaction, workspaceRef, {
          sections,
          period,
          today,
          workspaceEntitlement: workspace.entitlement,
        })),
      }).financialYear
    }
    const financialMonth = financialYearData.months[monthKey]
    if (expensesConfigSnapshot.data()?.setupCompleted !== true) {
      throw new Error('Complete expense onboarding before using Tracker')
    }

    // Historical references resolve against the month's snapshot, never the editable model.
    const snapshotIds = new Set(expenseReviewItems(financialMonth).map(({ id }) => id))
    const affectedItemIds = new Set()
    let month = monthSnapshot.exists ? normalizeTrackingMonth(monthSnapshot.data()) : emptyExpenseTrackingMonth()

    if (operation === 'createEntry') {
      const item = assertModelItem(itemSnapshot, requestedItemId)
      assertSnapshotItem(snapshotIds, item.id)
      const enabled = trackingConfigSnapshot.data()?.enabledSubcategories || []
      if (
        !isExpenseTrackingEligible(item, expensesConfigSnapshot.data()) ||
        !enabled.includes(item.subcategoryId)
      ) {
        throw new Error('This expense item is not eligible for new tracking entries')
      }
      const entry = canonicalEntry(
        { ...input.entry, id: generatedEntryId, itemId: item.id },
        workspace.memberIds,
        period,
      )
      month = addTrackedItem(month, entry)
      affectedItemIds.add(item.id)
    }

    if (operation === 'updateEntry') {
      const previous = month.entries.find(({ id }) => id === input.entryId)
      if (!previous) throw new Error('Tracked expense not found')
      assertSnapshotItem(snapshotIds, previous.itemId)
      if (input.entry?.itemId != null && input.entry.itemId !== previous.itemId) {
        throw new Error('A historical tracking entry cannot change its item')
      }
      const entry = canonicalEntry(
        { ...input.entry, id: previous.id, itemId: previous.itemId },
        workspace.memberIds,
        period,
      )
      month = updateTrackedItem(month, previous.id, entry)
      affectedItemIds.add(previous.itemId)
    }

    if (operation === 'deleteEntry') {
      const previous = month.entries.find(({ id }) => id === input.entryId)
      if (!previous) throw new Error('Tracked expense not found')
      assertSnapshotItem(snapshotIds, previous.itemId)
      month = deleteTrackedItem(month, previous.id)
      affectedItemIds.add(previous.itemId)
    }

    if (operation === 'setReconciliation') {
      const modelItems = documents(expensesSnapshot)
      const decisions = canonicalDecisions(input.decisions)
      for (const id of Object.keys(decisions)) assertSnapshotItem(snapshotIds, id)
      const state = expenseReviewState({ financialMonth, trackingMonth: month, modelItems, config: expensesConfigSnapshot.data(), enabledSubcategories: trackingConfigSnapshot.data()?.enabledSubcategories || [] })
      if (!input.expected || !samePreviewState(input.expected, state)) throw new Error('stale-review-preview')
      const zeroIds = input.confirmedZeroItemIds ?? []
      if (!Array.isArray(zeroIds) || zeroIds.some((id) => typeof id !== 'string')) throw new Error('Valid zero confirmations are required')
      for (const [id, decision] of Object.entries(decisions)) {
        if (decision === 'tracked' && !month.entries.some((entry) => entry.itemId === id) && !zeroIds.includes(id)) throw new Error('Confirm no expenses before applying zero')
      }
      for (const [itemId, decision] of Object.entries(decisions)) {
        month = setItemTrackingDecision(month, itemId, decision)
        affectedItemIds.add(itemId)
      }
    }

    const persistedMonth = {
      ...month,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    }
    const financialYear = applyTrackingMonth(
      financialYearData,
      monthKey,
      month,
      affectedItemIds,
    )
    transaction.set(monthRef, persistedMonth)
    transaction.set(financialYearRef, {
      ...financialYear,
      status: financialYearData.status || 'active',
      ...(financialYearData.generatedAt ? {} : { generatedAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
    })
    return { month, financialYear: { year: Number(year), month: monthKey } }
  })
}

function canonicalEntry(input, memberIds, period) {
  assertText(input.id, 'A tracked expense ID is required')
  assertText(input.itemId, 'A tracked expense item is required')
  const amount = normalizeNonNegativeMoneyOrNull(input.amount)
  if (amount == null || amount <= 0) throw new Error('A positive amount is required')
  if (!isValidOwnershipAllocation(input.ownership, memberIds)) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
  const dateText = input.date
  if (typeof dateText !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    throw new Error('A valid date is required')
  }
  const dateValue = new Date(`${dateText}T12:00:00.000Z`)
  if (!Number.isFinite(dateValue.getTime()) || dateValue.toISOString().slice(0, 10) !== dateText || dateText.slice(0, 7) !== period) {
    throw new Error('A valid date inside the selected month is required')
  }
  const date = Timestamp.fromDate(dateValue)
  return {
    id: String(input.id),
    itemId: String(input.itemId),
    amount,
    date,
    notes: String(input.notes || '').trim(),
    ownership: cloneOwnershipAllocation(input.ownership),
  }
}

function canonicalDecisions(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length) {
    throw new Error('At least one tracking decision is required')
  }
  for (const [itemId, decision] of Object.entries(value)) {
    assertText(itemId, 'A tracked expense item is required')
    if (!TRACKING_DECISIONS.includes(decision)) {
      throw new Error('A valid tracking decision is required')
    }
  }
  return value
}

function assertModelItem(snapshot, itemId) {
  if (!snapshot?.exists) throw new Error('The referenced expense item does not exist')
  return { ...snapshot.data(), id: itemId }
}

function assertSnapshotItem(snapshotIds, itemId) {
  if (!snapshotIds.has(String(itemId || ''))) {
    throw new Error('The referenced expense item does not exist in this month')
  }
}

function assertWorkspaceAccess(snapshot, userId) {
  const workspace = snapshot.data()
  if (!snapshot.exists || workspace?.deletionPendingAt || !workspace?.memberIds?.includes(userId)) {
    throw new Error('Workspace membership is required')
  }
  return workspace
}

function documents(snapshot) {
  return (snapshot?.docs || []).map((document) => ({ id: document.id, ...document.data() }))
}

function assertPeriod(value) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Error('A valid period is required')
}

export { expenseTrackingMutationInput, mutateExpenseTracking }
