import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  endAt,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAt,
  Timestamp,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '@/firebase/firebase'
import { expenseTrackingCategoryIds } from '@/config/expense-tracking-categories'
import {
  emptyExpenseTrackingMonth,
  normalizeTrackingMonth,
} from '@/domain/financial/expense-tracking'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import {
  cloneOwnershipAllocation,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { currentUserId } from '@/services/firebase/current-user'
import { getModelConfig, modelConfigRef } from '@/services/firebase/model-config.service'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

const mutateExpenseTracking = httpsCallable(functions, 'mutateExpenseTracking')

function trackingRef(workspaceId, period) {
  return doc(db, 'workspaces', workspaceId, 'expenseTracking', period)
}

export async function getExpenseTrackingMonth(workspaceId, period) {
  assertPeriod(period)
  const snapshot = await getDoc(trackingRef(workspaceId, period))
  return snapshot.exists() ? normalizeTrackingMonth(snapshot.data()) : emptyExpenseTrackingMonth()
}

export async function getExpenseTrackingYear(workspaceId, year) {
  const normalizedYear = Number(year)
  if (!Number.isInteger(normalizedYear) || normalizedYear < 2000 || normalizedYear > 2100) {
    throw new Error('A valid year is required')
  }
  const periods = Array.from(
    { length: 12 },
    (_, index) => `${normalizedYear}-${String(index + 1).padStart(2, '0')}`,
  )
  const snapshot = await getDocs(
    query(
      collection(db, 'workspaces', workspaceId, 'expenseTracking'),
      orderBy(documentId()),
      startAt(`${normalizedYear}-01`),
      endAt(`${normalizedYear}-12`),
    ),
  )
  const savedMonths = new Map(
    snapshot.docs.map((document) => [document.id, normalizeTrackingMonth(document.data())]),
  )
  return Object.fromEntries(
    periods.map((period) => [
      period.slice(5),
      savedMonths.get(period) || emptyExpenseTrackingMonth(),
    ]),
  )
}

export async function getExpenseTrackingPreferences(workspaceId) {
  const config = await getModelConfig(workspaceId, 'expenseTracking')
  const saved = config?.enabledSubcategories
  return {
    enabledSubcategories: normalizeEnabledCategories(Array.isArray(saved) ? saved : []),
  }
}

export async function saveExpenseTrackingPreferences(workspaceId, categoryIds) {
  assertMutableWorkspaceId(workspaceId)
  const enabledSubcategories = normalizeEnabledCategories(categoryIds)
  const userId = currentUserId()
  await setDoc(
    modelConfigRef(workspaceId, 'expenseTracking'),
    {
      schemaVersion: 2,
      enabledSubcategories,
      updatedAt: serverTimestamp(),
      updatedBy: userId,
    },
    { merge: true },
  )
  return enabledSubcategories
}

export async function createTrackedExpense(
  workspaceId,
  period,
  subcategoryId,
  input,
  memberIds,
  expenseItems = [],
) {
  assertSubcategory(subcategoryId)
  const item = normalizeItem(input, memberIds, period, subcategoryId, expenseItems)
  return callMutation({ workspaceId, period, operation: 'createEntry', entry: item })
}

export async function updateTrackedExpense(
  workspaceId,
  period,
  subcategoryId,
  itemId,
  input,
  memberIds,
  expenseItems = [],
) {
  assertSubcategory(subcategoryId)
  const changes = normalizeItem(input, memberIds, period, subcategoryId, expenseItems)
  return callMutation({
    workspaceId,
    period,
    operation: 'updateEntry',
    entryId: itemId,
    entry: changes,
  })
}

export async function removeTrackedExpense(workspaceId, period, subcategoryId, itemId) {
  assertSubcategory(subcategoryId)
  return callMutation({ workspaceId, period, operation: 'deleteEntry', entryId: itemId })
}

export async function saveTrackingReconciliation(workspaceId, period, itemId, decision) {
  return callMutation({
    workspaceId,
    period,
    operation: 'setReconciliation',
    decisions: { [itemId]: decision },
  })
}

export async function saveTrackingReconciliations(workspaceId, period, decisions) {
  return callMutation({ workspaceId, period, operation: 'setReconciliation', decisions })
}

async function callMutation(payload) {
  const { workspaceId, period } = payload
  assertMutableWorkspaceId(workspaceId)
  assertPeriod(period)
  await mutateExpenseTracking(payload)
  return getExpenseTrackingMonth(workspaceId, period)
}

function normalizeItem(input, memberIds, period, subcategoryId, expenseItems) {
  const amount = normalizeNonNegativeMoneyOrNull(input.amount)
  if (amount === null || amount <= 0) throw new Error('A positive amount is required')
  if (!isValidOwnershipAllocation(input.ownership, memberIds)) {
    throw new Error('Ownership must reference workspace members and add up to 100%')
  }
  const subcategoryItems = expenseItems.filter((item) => item.subcategoryId === subcategoryId)
  const itemId = String(input.itemId || '')
  if (!subcategoryItems.some((item) => item.id === itemId)) {
    throw new Error('A valid item from the selected subcategory is required')
  }
  return {
    itemId,
    amount,
    date: calendarDate(input.date, period),
    notes: String(input.notes || '').trim(),
    ownership: cloneOwnershipAllocation(input.ownership),
  }
}

function calendarDate(value, period) {
  const text =
    value instanceof Timestamp ? value.toDate().toISOString().slice(0, 10) : String(value || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error('A valid date is required')
  const date = new Date(`${text}T12:00:00.000Z`)
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text ||
    text.slice(0, 7) !== period
  ) {
    throw new Error('A valid date inside the selected month is required')
  }
  return text
}

function normalizeEnabledCategories(categoryIds) {
  const selected = new Set(categoryIds)
  return expenseTrackingCategoryIds.filter((id) => selected.has(id))
}

function assertSubcategory(subcategoryId) {
  if (!expenseTrackingCategoryIds.includes(subcategoryId)) {
    throw new Error('A valid tracking subcategory is required')
  }
}

function assertPeriod(period) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('A valid period is required')
}
