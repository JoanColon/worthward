import {
  normalizeNonNegativeMoneyOrNull,
  roundMoneyOrZero,
} from '../core/money.js'

export function emptyExpenseTrackingMonth() {
  return { schemaVersion: 2, entries: [], reconciliation: {} }
}

export function addTrackedItem(month, item) {
  return markItemPending({ ...month, entries: [...(month?.entries || []), item] }, item.itemId)
}

export function updateTrackedItem(month, entryId, changes) {
  const entries = month?.entries || []
  const previous = entries.find(({ id }) => id === entryId)
  if (!previous) throw new Error('Tracked expense not found')
  const itemId = previous.itemId
  if (changes.itemId != null && changes.itemId !== itemId) {
    throw new Error('A tracked expense cannot change its item')
  }
  return markItemPending(
    {
      ...month,
      entries: entries.map((entry) =>
        entry.id === entryId ? { ...entry, ...changes, id: entry.id, itemId } : entry,
      ),
    },
    itemId,
  )
}

export function deleteTrackedItem(month, entryId) {
  const entries = month?.entries || []
  const previous = entries.find(({ id }) => id === entryId)
  if (!previous) throw new Error('Tracked expense not found')
  return markItemPending(
    { ...month, entries: entries.filter(({ id }) => id !== entryId) },
    previous.itemId,
  )
}

export function normalizeTrackingMonth(month) {
  if (month?.schemaVersion !== 2) {
    throw new Error('Unsupported expense tracking schema')
  }
  if (!Array.isArray(month.entries) || month.entries.some((entry) => !entry || typeof entry !== 'object' || !entry.id || !entry.itemId || typeof entry.amount !== 'number' || entry.amount <= 0 || normalizeNonNegativeMoneyOrNull(entry.amount) !== entry.amount)) {
    throw new Error('Invalid expense tracking entries')
  }
  if (!month.reconciliation || typeof month.reconciliation !== 'object' || Array.isArray(month.reconciliation)) {
    throw new Error('Invalid expense tracking reconciliation')
  }
  if (new Set(month.entries.map(({ id }) => id)).size !== month.entries.length) {
    throw new Error('Duplicate expense tracking entry ID')
  }
  return {
    schemaVersion: 2,
    entries: month.entries,
    reconciliation: normalizeReconciliation(month?.reconciliation),
    ...(month?.updatedAt != null ? { updatedAt: month.updatedAt } : {}),
    ...(month?.updatedBy != null ? { updatedBy: month.updatedBy } : {}),
  }
}

export function setItemTrackingDecision(month, itemId, decision, audit = {}) {
  if (!['model', 'tracked', 'combined'].includes(decision)) {
    throw new Error('A valid tracking decision is required')
  }
  return {
    ...month,
    reconciliation: {
      ...(month?.reconciliation || {}),
      [itemId]: {
        decision,
        status: 'reviewed',
        ...(audit.reviewedAt != null ? { reviewedAt: audit.reviewedAt } : {}),
        ...(audit.reviewedBy != null ? { reviewedBy: audit.reviewedBy } : {}),
      },
    },
  }
}

export function trackingTotal(entries = []) {
  return roundMoneyOrZero(
    entries.reduce((sum, entry) => sum + (normalizeNonNegativeMoneyOrNull(entry.amount) || 0), 0),
  )
}

function markItemPending(month, itemId) {
  const previous = month?.reconciliation?.[itemId]
  if (!previous) return month
  return {
    ...month,
    reconciliation: {
      ...month.reconciliation,
      [itemId]: { ...previous, status: 'pending' },
    },
  }
}

function normalizeReconciliation(value) {
  return Object.fromEntries(
    Object.entries(value || {}).map(([itemId, state]) => {
      if (!itemId || !['model', 'tracked', 'combined'].includes(state?.decision)) {
        throw new Error('Invalid expense tracking reconciliation')
      }
      if (!['reviewed', 'pending'].includes(state.status)) {
        throw new Error('Invalid expense tracking review status')
      }
      return [
        itemId,
        {
          decision: state.decision,
          status: state.status,
          ...(state.reviewedAt != null ? { reviewedAt: state.reviewedAt } : {}),
          ...(state.reviewedBy != null ? { reviewedBy: state.reviewedBy } : {}),
        },
      ]
    }),
  )
}

