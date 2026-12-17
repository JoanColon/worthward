import {
  financialYearMonthCategoryValue,
  financialYearMonthItemValue,
  financialYearMonthSubcategoryValue,
  financialYearMonthValue,
} from '../../../functions/shared/positions/annual-projection.js'
import { isReconciledExpense } from '../../../functions/shared/positions/history-correction.js'

/**
 * Read model of the History explorer. It only reads recorded `financialYears` months (closed
 * months and the open month); it never completes missing or future months from the Financial
 * Model, and every figure comes from the canonical annual-projection readers. Presentation code
 * resolves labels and icons; nothing here formats or calculates financial rules of its own.
 */

export const HISTORY_SECTIONS = Object.freeze(['assets', 'liabilities', 'income', 'expenses'])
const MONTH_KEYS = Object.freeze([
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
])
/** Maximum depth: category → subcategory → item. */
const MAX_DEPTH = 3
const LEVELS = ['category', 'subcategory', 'item']

const isFlowSection = (section) => section === 'income' || section === 'expenses'

const yearOf = (document) => Number(document?.year || document?.id)

function documentOf(documents, year) {
  return (documents || []).find((document) => yearOf(document) === Number(year)) || null
}

/**
 * State of one calendar month of a year:
 * `closed` and `open` hold a record; `missing` is a past month without record (legacy, estimate or
 * model fallback never observed); `future` is after the current period.
 */
export function monthState(document, monthKey, currentPeriod) {
  const period = `${yearOf(document)}-${monthKey}`
  if (period > currentPeriod) return 'future'
  const month = document?.months?.[monthKey]
  if (!month || month.positionSource === 'model') return 'missing'
  if (month.positionStatus === 'closed') return 'closed'
  if (month.positionStatus === 'current') return 'open'
  return 'missing'
}

const isSelectable = (state) => state === 'closed' || state === 'open'

/** Years with at least one recorded month, newest first. */
export function historyYears(documents = [], currentPeriod) {
  return documents
    .filter((document) =>
      MONTH_KEYS.some((month) => isSelectable(monthState(document, month, currentPeriod))),
    )
    .map(yearOf)
    .filter(Number.isInteger)
    .sort((first, second) => second - first)
}

/** Last closed month of a year, else the open month, else null. */
export function defaultMonth(document, currentPeriod) {
  const states = MONTH_KEYS.map((key) => [key, monthState(document, key, currentPeriod)])
  return (
    states.filter(([, state]) => state === 'closed').at(-1)?.[0] ||
    states.filter(([, state]) => state === 'open').at(-1)?.[0] ||
    null
  )
}

/** Keeps the requested month when it can be consulted in this year; otherwise the default. */
export function resolveMonth(document, requested, currentPeriod) {
  return requested && isSelectable(monthState(document, requested, currentPeriod))
    ? requested
    : defaultMonth(document, currentPeriod)
}

function nodeOf(month, section, path) {
  let node = month?.[section]
  if (path.length > 0) node = node?.categories?.[path[0]]
  // An item is followed by its ID: each month may record it under a different subcategory.
  if (path.length > 2) {
    return Object.values(node?.subcategories || {}).find(
      (subcategory) => subcategory?.items?.[path[2]],
    )?.items[path[2]]
  }
  if (path.length > 1) node = node?.subcategories?.[path[1]]
  return node
}

function nodeValue(document, monthKey, section, path, memberId) {
  if (!path.length) return financialYearMonthValue(document, monthKey, section, memberId)
  if (path.length === 1) {
    return financialYearMonthCategoryValue(document, monthKey, section, path[0], memberId)
  }
  if (path.length === 2) {
    return financialYearMonthSubcategoryValue(
      document,
      monthKey,
      section,
      path[0],
      path[1],
      memberId,
    )
  }
  return financialYearMonthItemValue(document, monthKey, section, path[2], memberId)
}

function childEntries(month, section, path) {
  const node = nodeOf(month, section, path)
  if (path.length === 0) return Object.keys(node?.categories || {}).map((id) => ({ id }))
  if (path.length === 1) {
    // A simple-value category stores one item-less subcategory: there is no deeper record to open.
    return Object.entries(node?.subcategories || {})
      .filter(([, subcategory]) => subcategory?.items)
      .map(([id]) => ({ id }))
  }
  if (path.length === 2) {
    return Object.entries(node?.items || {}).map(([id, item]) => ({ id, name: item?.itemName }))
  }
  return []
}

const roundCents = (value) => Math.round((Number(value) || 0) * 100) / 100

/**
 * Builds everything the two cards show for one navigation state.
 *
 * `path` holds stable historical IDs (`[categoryId, subcategoryId, itemId]`). In Full year the
 * amounts are the sum of the closed months only; positions are never added up across months.
 */
export function buildHistoryView(
  documents,
  { year, section, path = [], month = null, mode = 'month', memberId = 'all', currentPeriod },
) {
  const document = documentOf(documents, year)
  const states = MONTH_KEYS.map((key) => monthState(document, key, currentPeriod))
  const selectedMonth = resolveMonth(document, month, currentPeriod)
  const closedKeys = MONTH_KEYS.filter((_, index) => states[index] === 'closed')
  const annual = isFlowSection(section) && mode === 'year' && closedKeys.length > 0
  const includedKeys = annual ? closedKeys : selectedMonth ? [selectedMonth] : []

  const months = MONTH_KEYS.map((key, index) => {
    const selectable = isSelectable(states[index])
    return {
      key,
      state: states[index],
      selectable,
      value: selectable ? nodeValue(document, key, section, path, memberId) : null,
      included: includedKeys.includes(key),
    }
  })

  const total = (nodePath) =>
    roundCents(
      includedKeys.reduce(
        (sum, key) => sum + nodeValue(document, key, section, nodePath, memberId),
        0,
      ),
    )
  const value = total(path)

  // Children are the union of stable IDs over the months in the period; the latest name wins.
  const children = new Map()
  for (const key of includedKeys) {
    for (const entry of childEntries(document?.months?.[key], section, path)) {
      children.set(entry.id, { ...children.get(entry.id), ...entry })
    }
  }
  const hasGrandchildren = (id) =>
    path.length + 1 < MAX_DEPTH &&
    includedKeys.some(
      (key) => childEntries(document?.months?.[key], section, [...path, id]).length > 0,
    )
  const rows = [...children.values()]
    .map(({ id, name }) => {
      const amount = total([...path, id])
      return {
        id,
        level: LEVELS[path.length],
        name: name || null,
        value: amount,
        share: value > 0 ? Math.min(100, (amount / value) * 100) : 0,
        hasChildren: hasGrandchildren(id),
        // Items carry what is needed to read and correct their monthly record.
        ...(path.length === MAX_DEPTH - 1
          ? {
              record: buildRecord(document, {
                section,
                path: [...path, id],
                selectedMonth,
                annual,
                state: selectedMonth ? states[MONTH_KEYS.indexOf(selectedMonth)] : null,
                currentPeriod,
                value: amount,
              }),
            }
          : {}),
      }
    })
    .filter((row) => memberId === 'all' || row.value !== 0)
    .sort((first, second) => second.value - first.value || first.id.localeCompare(second.id))

  const state = selectedMonth ? states[MONTH_KEYS.indexOf(selectedMonth)] : null
  return {
    year: Number(year),
    section,
    path,
    empty: states.every((value) => !isSelectable(value)),
    months,
    selectedMonth,
    mode: annual ? 'year' : 'month',
    canAggregate: isFlowSection(section) && closedKeys.length > 0,
    kpi: {
      value,
      state,
      coverage: annual
        ? {
            closedMonths: closedKeys.length,
            from: closedKeys[0],
            to: closedKeys.at(-1),
            incomplete: closedKeys.length < MONTH_KEYS.length,
          }
        : null,
    },
    rows,
    record:
      path.length === MAX_DEPTH
        ? buildRecord(document, {
            section,
            path,
            selectedMonth,
            annual,
            state,
            currentPeriod,
            value,
          })
        : null,
  }
}

function buildRecord(
  document,
  { section, path, selectedMonth, annual, state, currentPeriod, value },
) {
  const item =
    !annual && selectedMonth ? nodeOf(document?.months?.[selectedMonth], section, path) : null
  const latestName = MONTH_KEYS.map(
    (key) => nodeOf(document?.months?.[key], section, path)?.itemName,
  )
    .filter(Boolean)
    .at(-1)
  const expense = section === 'expenses' && !!item
  const reconciled = expense && isReconciledExpense(item)
  const period = !annual && selectedMonth ? `${yearOf(document)}-${selectedMonth}` : null
  return {
    itemId: path[2],
    name: item?.itemName || latestName || path[2],
    value,
    estimated: expense ? Number(item.estimated) || 0 : null,
    actual: expense && item.actual != null ? Number(item.actual) : null,
    reconciled,
    // Only a closed month before the calendar month; never an annual figure.
    correctable: !!item && !reconciled && state === 'closed' && period < currentPeriod,
    editValue: !item ? 0 : expense ? Number(item.estimated) || 0 : Number(item.total) || 0,
    period,
  }
}
