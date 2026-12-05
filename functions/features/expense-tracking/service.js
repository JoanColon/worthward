/** Server-owned expense tracking mutations and atomic financial-year reconciliation. */
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { isExpenseTrackingEligible } from '../../shared/expenses/tracker-ux.js'
import { expenseReviewState } from '../../shared/expenses/review.js'
import { sameExpensePreview } from '../../shared/expenses/planning.js'
import { applyTrackingMonth } from '../financial-years/projection.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { isValidOwnershipAllocation, cloneOwnershipAllocation } from '../../shared/core/ownership.js'
import { normalizeNonNegativeMoneyOrNull } from '../../shared/core/money.js'
import {
  addTrackedItem,
  deleteTrackedItem,
  emptyExpenseTrackingMonth,
  normalizeTrackingMonth,
  setItemTrackingDecision,
  updateTrackedItem,
} from '../../shared/expenses/tracking.js'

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

async function mutateExpenseTracking(firestore, input) {
  const { workspaceId, userId, period, operation } = input
  assertText(workspaceId, 'A workspace is required')
  assertMutableWorkspaceId(workspaceId)
  assertText(userId, 'Authentication is required')
  assertPeriod(period)
  if (!OPERATIONS.has(operation)) throw new Error('A valid tracking operation is required')

  const year = period.slice(0, 4)
  const monthKey = period.slice(5, 7)
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const monthRef = workspaceRef.collection('expenseTracking').doc(period)
  const financialYearRef = workspaceRef.collection('financialYears').doc(year)
  const expensesConfigRef = workspaceRef.collection('modelConfig').doc('expenses')
  const trackingConfigRef = workspaceRef.collection('modelConfig').doc('expenseTracking')
  const expensesRef = workspaceRef.collection('modelExpenses')
  const generatedEntryId = operation === 'createEntry' ? expensesRef.doc().id : null

  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, monthSnapshot, financialYearSnapshot, expensesConfigSnapshot, trackingConfigSnapshot, expensesSnapshot] =
      await Promise.all([
        transaction.get(workspaceRef),
        transaction.get(monthRef),
        transaction.get(financialYearRef),
        transaction.get(expensesConfigRef),
        transaction.get(trackingConfigRef),
        transaction.get(expensesRef),
      ])

    const workspace = assertWorkspaceAccess(workspaceSnapshot, userId)
    if (!financialYearSnapshot.exists || !financialYearSnapshot.data()?.months?.[monthKey]) {
      throw new Error('The financial year month must exist before tracking expenses')
    }
    if (expensesConfigSnapshot.data()?.setupCompleted !== true) {
      throw new Error('Complete expense onboarding before using Tracker')
    }

    const modelItems = documents(expensesSnapshot)
    const modelById = new Map(modelItems.map((item) => [item.id, item]))
    let month = monthSnapshot.exists ? normalizeTrackingMonth(monthSnapshot.data()) : emptyExpenseTrackingMonth()

    if (operation === 'createEntry') {
      const item = assertModelItem(modelById, input.entry?.itemId)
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
    }

    if (operation === 'updateEntry') {
      const previous = month.entries.find(({ id }) => id === input.entryId)
      if (!previous) throw new Error('Tracked expense not found')
      assertModelItem(modelById, previous.itemId)
      if (input.entry?.itemId != null && input.entry.itemId !== previous.itemId) {
        throw new Error('A historical tracking entry cannot change its item')
      }
      const entry = canonicalEntry(
        { ...input.entry, id: previous.id, itemId: previous.itemId },
        workspace.memberIds,
        period,
      )
      month = updateTrackedItem(month, previous.id, entry)
    }

    if (operation === 'deleteEntry') {
      const previous = month.entries.find(({ id }) => id === input.entryId)
      if (!previous) throw new Error('Tracked expense not found')
      assertModelItem(modelById, previous.itemId)
      month = deleteTrackedItem(month, previous.id)
    }

    if (operation === 'setReconciliation') {
      const decisions = canonicalDecisions(input.decisions)
      for (const id of Object.keys(decisions)) assertModelItem(modelById, id)
      const state = expenseReviewState({ financialMonth: financialYearSnapshot.data().months[monthKey], trackingMonth: month, modelItems, config: expensesConfigSnapshot.data(), enabledSubcategories: trackingConfigSnapshot.data()?.enabledSubcategories || [] })
      if (!input.expected || !sameExpensePreview(input.expected, state)) throw new Error('stale-review-preview')
      const zeroIds = input.confirmedZeroItemIds ?? []
      if (!Array.isArray(zeroIds) || zeroIds.some((id) => typeof id !== 'string')) throw new Error('Valid zero confirmations are required')
      for (const [id, decision] of Object.entries(decisions)) {
        if (decision === 'tracked' && !month.entries.some((entry) => entry.itemId === id) && !zeroIds.includes(id)) throw new Error('Confirm no expenses before applying zero')
      }
      const reviewedAt = Timestamp.now()
      for (const [itemId, decision] of Object.entries(decisions)) {
        assertModelItem(modelById, itemId)
        month = setItemTrackingDecision(month, itemId, decision, { reviewedAt, reviewedBy: userId })
      }
    }

    for (const itemId of [...month.entries.map((entry) => entry.itemId), ...Object.keys(month.reconciliation)]) {
      assertModelItem(modelById, itemId)
    }
    const persistedMonth = {
      ...month,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: userId,
    }
    const financialYear = applyTrackingMonth(financialYearSnapshot.data(), monthKey, month)
    transaction.set(monthRef, persistedMonth)
    transaction.set(financialYearRef, {
      ...financialYear,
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
    if (!['model', 'tracked', 'combined'].includes(decision)) {
      throw new Error('A valid tracking decision is required')
    }
  }
  return value
}

function assertModelItem(modelById, itemId) {
  const item = modelById.get(String(itemId || ''))
  if (!item) throw new Error('The referenced expense item does not exist')
  return item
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

function assertText(value, message) {
  if (!String(value || '').trim()) throw new Error(message)
}

export { expenseTrackingMutationInput, mutateExpenseTracking }
