/**
 * Persistence layer for the materialized financial months. It reads the model sources, applies them to the open month, and rolls the calendar month over (closing finished months and opening the current one).
 */
import { FieldValue } from 'firebase-admin/firestore'
import { assertMutableWorkspaceId } from '../../shared/workspaces/demo.js'
import { applyModelToOpenMonth } from './projection.js'
import { dateInFinancialTimeZone } from '../../shared/core/dates.js'
import { calculatePositionsAt } from '../../shared/positions/position-calculations.js'
import { applyClosingValuations } from '../../shared/positions/close-valuation.js'

const PROJECTION_SECTIONS = ['assets', 'liabilities', 'income', 'expenses']
/**
 * Applies the current model to the open month of the calendar year, in one transaction.
 *
 * It is the only ordinary writer of materialized months: it creates the month (all sections) when
 * it does not exist, otherwise refreshes only `sections`, never touching another month, Tracker
 * records or reconciliation decisions. A month already closed is never rewritten; if the calendar
 * moved on while the write was prepared, the new month is opened instead.
 */
async function syncOpenMonth(
  firestore,
  workspaceId,
  { sections = PROJECTION_SECTIONS, createOnly = false, today = null } = {},
) {
  assertWorkspaceId(workspaceId)
  assertMutableWorkspaceId(workspaceId)
  const requested = normalizeSections(sections)
  let reference = today || madridToday()
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await syncOpenMonthAt(firestore, workspaceId, reference, { requested, createOnly })
    const latest = madridToday()
    if (result.status === 'closed' && !today && latest !== reference) {
      reference = latest
      continue
    }
    return result
  }
  throw new Error('The open financial month could not be determined')
}

async function syncOpenMonthAt(firestore, workspaceId, today, { requested, createOnly }) {
  assertDate(today)
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const workspace = firestore.collection('workspaces').doc(workspaceId)
  const target = workspace.collection('financialYears').doc(String(year))
  let status = 'skipped'
  await firestore.runTransaction(async (transaction) => {
    const [workspaceSnapshot, targetSnapshot] = await Promise.all([
      transaction.get(workspace),
      transaction.get(target),
    ])
    if (!workspaceSnapshot.exists || workspaceSnapshot.data()?.deletionPendingAt) {
      status = 'skipped'
      return
    }
    const latest = targetSnapshot.exists ? targetSnapshot.data() : null
    if (createOnly && latest?.months?.[month]) {
      status = 'existing'
      return
    }
    const sections = latest?.months?.[month] ? requested : PROJECTION_SECTIONS
    const source = await readOpenMonthSources(transaction, workspace, {
      sections,
      period: `${year}-${month}`,
      today,
      workspaceEntitlement: workspaceSnapshot.data()?.entitlement,
    })
    const result = applyModelToOpenMonth(latest, { year, month, today, sections, ...source })
    status = result.status
    if (result.status === 'closed') return
    transaction.set(target, {
      ...result.financialYear,
      status: 'active',
      ...(latest?.generatedAt ? { generatedAt: latest.generatedAt } : {}),
      ...(latest?.generatedAt ? {} : { generatedAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
    })
  })
  return { status, workspaceId, year, month }
}

/**
 * Reads, inside a transaction and before any write, the model documents the open month needs.
 * Positions are returned as effective positions at `today`. `overrides` patch documents that the
 * caller is writing in the same transaction (`{ assets: { [id]: patch }, income: { [id]: patch } }`).
 */
async function readOpenMonthSources(
  transaction,
  workspace,
  { sections, period, today, workspaceEntitlement, overrides = {} },
) {
  const affected = normalizeSections(sections)
  const config = await loadConfig(workspace, affected, transaction)
  const [assetsSnapshot, liabilitiesSnapshot, incomeSnapshot, expenseSnapshot, trackingSnapshot] =
    await Promise.all([
      affected.includes('assets') ? transaction.get(workspace.collection('modelAssets')) : null,
      affected.includes('liabilities') || affected.includes('expenses') ?
        transaction.get(workspace.collection('modelLiabilities')) :
        null,
      affected.includes('income') ? transaction.get(workspace.collection('modelIncome')) : null,
      affected.includes('expenses') ? transaction.get(workspace.collection('modelExpenses')) : null,
      affected.includes('expenses') ?
        transaction.get(workspace.collection('expenseTracking').doc(period)) :
        null,
    ])
  const positions = calculatePositionsAt({
    assets: withOverrides(documents(assetsSnapshot), overrides.assets),
    liabilities: documents(liabilitiesSnapshot),
    asOfDate: today,
    workspaceEntitlement,
  })
  return {
    config,
    assets: positions.assets,
    liabilities: positions.liabilities,
    income: withOverrides(documents(incomeSnapshot), overrides.income),
    expenses: documents(expenseSnapshot),
    trackingMonth: trackingSnapshot?.exists ? trackingSnapshot.data() : undefined,
    workspaceEntitlement,
  }
}

/**
 * Closes the finished months of the calendar and opens the current one, idempotently and in one
 * transaction.
 *
 * Closing marks existing observed months (`positionStatus: 'current'`) as `closed`; their
 * persisted values and Tracker reconciliations are preserved exactly. An ordinary close also moves
 * the deterministic valuations of active mortgages and real-estate models to the last day of the
 * month (`applyClosingValuations`), and only when the recorded value is provably theirs. A closed month is never
 * recalculated from the current model, an absent month is never fabricated, and months that were
 * never observed (no status) are left as they are. A month closed on the first day of the next
 * one is an ordinary close (`scheduled`); anything older is a late recovery (`recovery`).
 * The current month is created from the model only when missing, so an open month initialized
 * before the scheduler is kept. No future month is generated.
 */
async function rolloverFinancialMonth(firestore, workspaceId, today = madridToday()) {
  assertWorkspaceId(workspaceId)
  assertMutableWorkspaceId(workspaceId)
  assertDate(today)
  const year = Number(today.slice(0, 4))
  const month = today.slice(5, 7)
  const currentPeriod = `${year}-${month}`
  const ordinaryClosePeriod = today.endsWith('-01') ? previousPeriod(currentPeriod) : null
  const workspace = firestore.collection('workspaces').doc(workspaceId)
  const financialYears = workspace.collection('financialYears')
  const result = { status: 'skipped', workspaceId, period: currentPeriod, closed: [], opened: false }
  await firestore.runTransaction(async (transaction) => {
    result.status = 'skipped'
    result.closed = []
    result.opened = false
    const [workspaceSnapshot, activeSnapshot, currentSnapshot] = await Promise.all([
      transaction.get(workspace),
      transaction.get(financialYears.where('status', '==', 'active')),
      transaction.get(financialYears.doc(String(year))),
    ])
    if (!workspaceSnapshot.exists || workspaceSnapshot.data()?.deletionPendingAt) return
    const entitlement = workspaceSnapshot.data()?.entitlement

    const years = new Map()
    for (const snapshot of activeSnapshot.docs || []) years.set(snapshot.id, snapshot.data())
    if (currentSnapshot.exists) years.set(String(year), currentSnapshot.data())
    const writes = new Map()
    let closingSources = null
    for (const [id, financialYear] of years) {
      if (Number(id) > year) continue
      const months = { ...(financialYear.months || {}) }
      let changed = false
      for (const [key, value] of Object.entries(months)) {
        const period = `${id}-${key}`
        if (period >= currentPeriod || value?.positionStatus !== 'current') continue
        let closing = value
        if (period === ordinaryClosePeriod) {
          // Only an ordinary close moves deterministic valuations to month end; a recovery close
          // keeps what was recorded because the model may have changed since the month ended.
          closingSources ||= await readClosingSources(transaction, workspace)
          closing = applyClosingValuations(value, {
            period,
            ...closingSources,
            workspaceEntitlement: entitlement,
          }).month
        }
        months[key] = {
          ...closing,
          positionStatus: 'closed',
          positionClosure: period === ordinaryClosePeriod ? 'scheduled' : 'recovery',
          positionClosedAt: FieldValue.serverTimestamp(),
        }
        result.closed.push(period)
        changed = true
      }
      if (!changed) continue
      const stillOpen = Object.values(months).some((value) => value?.positionStatus === 'current')
      writes.set(id, {
        ...financialYear,
        months,
        ...(Number(id) < year && !stillOpen ? { status: 'closed' } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      })
    }

    const base = writes.get(String(year)) || years.get(String(year)) || null
    if (!base?.months?.[month]) {
      const source = await readOpenMonthSources(transaction, workspace, {
        sections: PROJECTION_SECTIONS,
        period: currentPeriod,
        today,
        workspaceEntitlement: entitlement,
      })
      const opened = applyModelToOpenMonth(base, {
        year,
        month,
        today,
        sections: PROJECTION_SECTIONS,
        ...source,
      })
      writes.set(String(year), {
        ...opened.financialYear,
        status: 'active',
        ...(base?.generatedAt ? { generatedAt: base.generatedAt } : {
          generatedAt: FieldValue.serverTimestamp(),
        }),
        updatedAt: FieldValue.serverTimestamp(),
      })
      result.opened = true
    }
    for (const [id, data] of writes) transaction.set(financialYears.doc(id), data)
    result.status = writes.size ? 'rolled' : 'existing'
  })
  return { ...result, closed: [...result.closed].sort() }
}

/**
 * Reads, inside the closing transaction and before any write, the position sources whose
 * deterministic valuations an ordinary close may move to the last day of the month.
 */
async function readClosingSources(transaction, workspace) {
  const [assetsSnapshot, liabilitiesSnapshot] = await Promise.all([
    transaction.get(workspace.collection('modelAssets')),
    transaction.get(workspace.collection('modelLiabilities')),
  ])
  return { assets: documents(assetsSnapshot), liabilities: documents(liabilitiesSnapshot) }
}

/**
 * Loads config required by the surrounding operation.
 */
async function loadConfig(workspace, sections, transaction) {
  const configs = await Promise.all(
    PROJECTION_SECTIONS.map((section) =>
      sections.includes(section) ?
        transaction.get(workspace.collection('modelConfig').doc(section)) :
        null,
    ),
  )
  return Object.fromEntries(
    PROJECTION_SECTIONS.map((section, index) => [section, configs[index]?.data() || {}]),
  )
}

/**
 * Validates and converts sections into its canonical representation.
 */
function normalizeSections(sections) {
  const normalized = [...new Set(sections)].filter((section) =>
    PROJECTION_SECTIONS.includes(section),
  )
  if (!normalized.length) {
    throw new Error('At least one financial year section is required')
  }
  return normalized
}

function withOverrides(items, patches = {}) {
  return items.map((item) => (patches[item.id] ? { ...item, ...patches[item.id] } : item))
}

/**
 * Converts a Firestore snapshot into plain documents that include their IDs.
 */
function documents(snapshot) {
  return (snapshot?.docs || []).map((document) => ({ id: document.id, ...document.data() }))
}

/**
 * Returns the calendar period immediately preceding period.
 */
function previousPeriod(period) {
  const [year, month] = period.split('-').map(Number)
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7)
}

/**
 * Returns today’s canonical date in the Europe/Madrid time zone.
 */
function madridToday() {
  return dateInFinancialTimeZone()
}

/**
 * Validates workspace id and throws a descriptive error when its contract is not satisfied.
 */
function assertWorkspaceId(value) {
  if (!String(value || '').trim()) throw new Error('A workspace ID is required')
}

/**
 * Validates date and throws a descriptive error when its contract is not satisfied.
 */
function assertDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) throw new Error('A valid financial position date is required')
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() !== Number(match[2]) - 1 ||
    date.getUTCDate() !== Number(match[3])
  ) {
    throw new Error('A valid financial position date is required')
  }
}

export {
  madridToday,
  readOpenMonthSources,
  rolloverFinancialMonth,
  syncOpenMonth,
}
