/** Explicit correction of one economic value of a closed historical month, in one transaction. */
import { FieldValue } from 'firebase-admin/firestore'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import {
  HistoryCorrectionError,
  correctHistoricalItem,
} from '../../shared/positions/history-correction.js'

function historyCorrectionInput(data = {}, userId) {
  return {
    workspaceId: String(data.workspaceId || '').trim(),
    userId,
    period: String(data.period || '').trim(),
    section: data.section,
    itemId: String(data.itemId || '').trim(),
    value: data.value,
  }
}

/**
 * Corrects the value of one existing item of a closed month before the calendar month. Nothing
 * else changes: the Financial Model, other items, other months and the closed status are kept, and
 * the month is never rebuilt from the current model. The read set (workspace, year, and the
 * month's Tracker document) makes a concurrent reconciliation or close conflict and retry.
 */
async function correctFinancialHistory(firestore, input, { now = new Date() } = {}) {
  const { workspaceId, userId, period, section, itemId, value } = input
  assertText(workspaceId, 'A workspace is required')
  assertMutableWorkspaceId(workspaceId)
  assertText(userId, 'Authentication is required')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('A valid period is required')
  assertText(itemId, 'An item is required')
  if (period >= dateInFinancialTimeZone(now).slice(0, 7)) {
    throw new HistoryCorrectionError(
      'period-not-historical',
      'Only months before the current month can be corrected',
    )
  }

  const year = period.slice(0, 4)
  const monthKey = period.slice(5, 7)
  const workspaceRef = firestore.collection('workspaces').doc(workspaceId)
  const yearRef = workspaceRef.collection('financialYears').doc(year)
  const trackingRef = workspaceRef.collection('expenseTracking').doc(period)

  return firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, yearSnapshot, trackingSnapshot] = await Promise.all([
      transaction.get(workspaceRef),
      transaction.get(yearRef),
      section === 'expenses' ? transaction.get(trackingRef) : null,
    ])
    const workspace = workspaceSnapshot.data()
    if (
      !workspaceSnapshot.exists ||
      workspace?.deletionPendingAt ||
      !workspace?.memberIds?.includes(userId)
    ) {
      throw new Error('Workspace membership is required')
    }
    const month = yearSnapshot.exists ? yearSnapshot.data()?.months?.[monthKey] : null
    if (!month) {
      throw new HistoryCorrectionError('month-not-found', 'The month does not exist')
    }
    if (month.positionStatus !== 'closed') {
      throw new HistoryCorrectionError('month-not-closed', 'Only closed months can be corrected')
    }
    if (section === 'expenses' && trackingSnapshot?.exists) {
      const tracking = trackingSnapshot.data() || {}
      const reconciled =
        (tracking.entries || []).some((entry) => entry.itemId === itemId) ||
        ['tracked', 'combined'].includes(tracking.reconciliation?.[itemId]?.decision)
      if (reconciled) {
        throw new HistoryCorrectionError(
          'reconciled-expense',
          'Reconciled expenses are corrected through the Tracker',
        )
      }
    }
    const corrected = correctHistoricalItem(month, { section, itemId, value })
    transaction.update(yearRef, {
      [`months.${monthKey}.${section}`]: corrected[section],
      updatedAt: FieldValue.serverTimestamp(),
    })
    return { workspaceId, period, section, itemId, value: Number(value) }
  })
}

function assertText(value, message) {
  if (!String(value || '').trim()) throw new Error(message)
}

export { correctFinancialHistory, historyCorrectionInput }
