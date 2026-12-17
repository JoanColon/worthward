/**
 * Pure builders for the materialized financial-year document. They apply the model to the open month and Tracker corrections to a month snapshot, preserving every other month and the position metadata.
 */
import { CALENDAR_MONTH_IDS } from '../../shared/core/calendar-months.js'
import { financialModuleSetupStatus } from '../../shared/core/module-status.js'
import { roundMoneyOrZero as moneyOrZero } from '../../shared/core/money.js'
import { reconcileExpenseItems } from '../../shared/expenses/reconciliation.js'
import {
  addMaps,
  assertTrackingReferences,
  buildExpenseMonth,
  buildIncomeMonth,
  buildPositionMonth,
} from '../../shared/positions/month-builders.js'

const SECTIONS = ['assets', 'liabilities', 'income', 'expenses']

/**
 * Applies the current model to the open month of a financial year and nothing else.
 *
 * The open month is the calendar month of `today`; other months are returned by reference and are
 * never rebuilt, so history, Tracker records and future months are untouched. A missing month is
 * created from all four sections; an existing one only refreshes the requested `sections`, keeping
 * its position metadata, and expenses are recalculated from the month's own tracking document so
 * decisions survive. A month already closed by the calendar close is never written
 * (`status: 'closed'`), even if the clock still reports it as current.
 *
 * `patches` (`{ [section]: { [itemId]: fields } }`) updates recorded fields of items in sections that
 * are not rebuilt, for a mutation that changes only a link or provenance stored on another
 * section's document; a field set to `undefined` is removed. `moduleStatus` records the
 * availability of each module and follows the sections that are rebuilt.
 *
 * `assets` and `liabilities` must already be effective positions at `today`.
 */
function applyModelToOpenMonth(
  financialYear,
  {
    year,
    month,
    today,
    sections = SECTIONS,
    config = {},
    assets = [],
    liabilities = [],
    income = [],
    expenses = [],
    trackingMonth,
    workspaceEntitlement,
    patches = {},
  },
) {
  assertYear(year)
  assertMonth(month)
  if (String(today || '').slice(0, 7) !== `${year}-${month}`) {
    throw new Error('Only the open month of the financial calendar can be updated')
  }
  const previous = financialYear?.months?.[month]
  if (previous?.positionStatus === 'closed') {
    return { financialYear, status: 'closed' }
  }
  const affected = new Set(previous ? sections : SECTIONS)
  const monthIndex = Number(month) - 1
  const monthName = CALENDAR_MONTH_IDS[monthIndex]
  const next = {
    ...positionMetadata(previous),
    positionStatus: 'current',
    // The position date only moves when positions are rebuilt; a flow-only update must not claim
    // that recorded balances were observed today.
    ...(affected.has('assets') || affected.has('liabilities') ?
      { positionAsOf: today } :
      previous?.positionAsOf ? { positionAsOf: previous.positionAsOf } : {}),
    assets: affected.has('assets') ?
      buildPositionMonth(config.assets?.categories || {}, assets, 'currentValue', {
          asOfDate: today,
        }) :
      canonicalSection(previous?.assets),
    liabilities: affected.has('liabilities') ?
      buildPositionMonth(config.liabilities?.categories || {}, liabilities, 'balance', {
          asOfDate: today,
        }) :
      canonicalSection(previous?.liabilities),
    income: affected.has('income') ?
      buildIncomeMonth(config.income?.categories || {}, income, monthIndex) :
      canonicalSection(previous?.income),
    expenses: affected.has('expenses') ?
      buildExpenseMonth(
          config.expenses?.categories || {},
          expenses,
          trackingMonth,
          monthName,
          liabilities,
          year,
          monthIndex,
          workspaceEntitlement,
        ) :
      canonicalSection(previous?.expenses),
  }
  next.moduleStatus = { ...previous?.moduleStatus }
  for (const section of affected) {
    next.moduleStatus[section] = sectionStatus(config[section], next[section])
  }
  for (const [section, items] of Object.entries(patches)) {
    if (!affected.has(section)) next[section] = patchedSection(next[section], items)
  }

  return {
    status: previous ? 'refreshed' : 'created',
    financialYear: {
      ...financialYearMetadata(financialYear),
      schemaVersion: 2,
      year,
      months: { ...(financialYear?.months || {}), [month]: next },
    },
  }
}

/**
 * Applies an explicit Tracker correction to the affected items of one materialized month.
 * Planned amounts come from the month's own snapshot; unaffected items, positions, income,
 * position metadata and other months are preserved, and only the aggregates are recomputed.
 */
function applyTrackingMonth(financialYear, monthKey, trackingMonth, affectedItemIds) {
  const previous = financialYear?.months?.[monthKey]
  if (!previous) throw new Error('The financial year month must exist before tracking expenses')
  if (!affectedItemIds || typeof affectedItemIds[Symbol.iterator] !== 'function') {
    throw new Error('Affected expense item IDs are required')
  }
  const affected = new Set(affectedItemIds)
  if (!affected.size) throw new Error('At least one affected expense item ID is required')
  const entries = Array.isArray(trackingMonth?.entries) ? trackingMonth.entries : []
  const reconciliation = trackingMonth?.reconciliation || {}
  const existingIds = new Set(
    Object.values(previous.expenses?.categories || {}).flatMap((category) =>
      Object.values(category.subcategories || {}).flatMap((subcategory) =>
        Object.keys(subcategory.items || {}),
      ),
    ),
  )
  assertTrackingReferences(entries, reconciliation, existingIds)
  if ([...affected].some((itemId) => !existingIds.has(itemId))) {
    throw new Error('Affected expense references an unknown item')
  }
  const categories = { ...(previous.expenses?.categories || {}) }
  for (const [categoryId, category] of Object.entries(previous.expenses?.categories || {})) {
    const subcategories = { ...(category.subcategories || {}) }
    for (const [id, subcategory] of Object.entries(category.subcategories || {})) {
      const itemIds = Object.keys(subcategory.items || {})
      const affectedIds = itemIds.filter((itemId) => affected.has(itemId))
      if (!affectedIds.length) continue
      const affectedInSubcategory = new Set(affectedIds)
      const result = reconcileExpenseItems({
        modelItems: affectedIds.map((itemId) => ({
          ...subcategory.items[itemId],
          id: itemId,
          estimatedMemberValues:
            subcategory.items[itemId].estimatedMemberValues ||
            subcategory.items[itemId].memberValues ||
            {},
        })),
        entries: entries.filter(({ itemId }) => affectedInSubcategory.has(itemId)),
        reconciliation: Object.fromEntries(
          Object.entries(reconciliation).filter(([itemId]) => affectedInSubcategory.has(itemId)),
        ),
      })
      const items = { ...subcategory.items, ...result.items }
      const values = Object.values(items)
      const hasActual = values.some(({ actual }) => actual !== null)
      subcategories[id] = {
        ...subcategory,
        estimated: sumItemValues(values, 'estimated'),
        actual: hasActual ? sumItemValues(values, 'actual') : null,
        effective: sumItemValues(values, 'effective'),
        memberValues: sumItemMaps(values, 'memberValues'),
        estimatedMemberValues: sumItemMaps(values, 'estimatedMemberValues'),
        actualMemberValues: hasActual ? sumItemMaps(values, 'actualMemberValues') : {},
        items,
      }
    }
    categories[categoryId] = { ...category, subcategories }
  }
  const expenses = { categories }
  const month = { ...previous, expenses }
  const months = { ...financialYear.months, [monthKey]: month }
  return { ...financialYear, months }
}

function sectionStatus(sectionConfig, section) {
  const categories = sectionConfig?.categories || {}
  return financialModuleSetupStatus({
    setupCompleted: sectionConfig?.setupCompleted,
    enabledCategories: Object.keys(categories).filter((id) => categories[id]?.enabled),
    total: 0,
    hasInformation: Object.values(section.categories).some((category) =>
      Object.values(category.subcategories).some(
        (subcategory) => Object.keys(subcategory?.items || {}).length > 0,
      ),
    ),
  })
}

function patchedSection(section, patches) {
  const categories = { ...section.categories }
  for (const [categoryId, category] of Object.entries(section.categories)) {
    for (const [subcategoryId, subcategory] of Object.entries(category.subcategories)) {
      const ids = Object.keys(subcategory?.items || {}).filter((id) => Object.hasOwn(patches, id))
      if (!ids.length) continue
      const items = { ...subcategory.items }
      for (const id of ids) {
        items[id] = Object.fromEntries(
          Object.entries({ ...items[id], ...patches[id] }).filter(([, value]) => value !== undefined),
        )
      }
      categories[categoryId] = {
        ...categories[categoryId],
        subcategories: {
          ...categories[categoryId].subcategories,
          [subcategoryId]: { ...subcategory, items },
        },
      }
    }
  }
  return { categories }
}

function sumItemValues(items, field) {
  return moneyOrZero(items.reduce((sum, item) => sum + (Number(item[field]) || 0), 0))
}

function sumItemMaps(items, field) {
  return items.reduce((sum, item) => addMaps(sum, item[field] || {}), {})
}

/**
 * Retains only persisted position metadata while rebuilding a month.
 */
function positionMetadata(month) {
  return Object.fromEntries(
    ['positionStatus', 'positionAsOf', 'positionCalculatedAt', 'positionClosure', 'positionClosedAt']
      .filter((field) => month?.[field] != null)
      .map((field) => [field, month[field]]),
  )
}

/**
 * Retains non-derived year metadata while rebuilding projections.
 */
function financialYearMetadata(financialYear) {
  return Object.fromEntries(
    ['schemaVersion', 'status', 'generatedAt', 'updatedAt']
      .filter((field) => financialYear?.[field] != null)
      .map((field) => [field, financialYear[field]]),
  )
}

/**
 * Returns canonical section derived from the supplied input.
 */
function canonicalSection(section) {
  return {
    categories: Object.fromEntries(
      Object.entries(section?.categories || {}).map(([categoryId, category]) => [
        categoryId,
        { subcategories: { ...(category?.subcategories || {}) } },
      ]),
    ),
  }
}

/**
 * Validates year and throws a descriptive error when its contract is not satisfied.
 */
function assertYear(year) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) {
    throw new Error('A valid financial year is required')
  }
}

/**
 * Validates month and throws a descriptive error when its contract is not satisfied.
 */
function assertMonth(month) {
  if (!/^(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('A valid projection month is required')
  }
}

export {
  applyModelToOpenMonth,
  applyTrackingMonth,
  buildPositionMonth,
}
