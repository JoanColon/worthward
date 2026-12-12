/**
 * Discretionary (`lifestyle`) expenses that What If can cut. The list is read from the materialized
 * financial year with exactly the iteration used by `financialYearExpenseNecessityValue`, so the sum of
 * every entry equals the Discretionary spending total. Each expense is one item of the model: a simple
 * category total, a subcategory or a detailed item. Items never overlap, so nothing is counted twice.
 * Essential, Unclassified and zero-amount expenses are excluded. This is a simulation input only; it
 * never writes to Expenses, the Tracker or the financial model.
 */
import { roundMoneyOrZero as moneyOrZero } from '../core/money.js'

export const MAX_DISCRETIONARY_EXPENSE_IDS = 200

function memberAmount(node, memberId) {
  if (!node) return 0
  if (memberId && memberId !== 'all') return moneyOrZero(node.memberValues?.[memberId])
  return moneyOrZero(node.effective)
}

/** Returns the discretionary expenses with their annual and monthly-equivalent amounts. */
export function listDiscretionaryExpenses(financialYear, memberId = 'all') {
  const byId = new Map()
  const add = (id, categoryId, subcategoryId, name, amount) => {
    if (!amount) return
    const entry = byId.get(id) || { id, categoryId, subcategoryId, name, rawAnnual: 0 }
    entry.rawAnnual += amount
    entry.name = name || entry.name
    byId.set(id, entry)
  }

  for (const month of Object.values(financialYear?.months || {})) {
    for (const [categoryId, category] of Object.entries(month?.expenses?.categories || {})) {
      for (const [subcategoryId, subcategory] of Object.entries(category?.subcategories || {})) {
        const items = Object.entries(subcategory?.items || {})
        if (items.length) {
          for (const [itemId, item] of items) {
            if (item?.necessity !== 'lifestyle') continue
            add(itemId, categoryId, subcategoryId, item.itemName || '', memberAmount(item, memberId))
          }
        } else if (subcategory?.necessity === 'lifestyle') {
          add(
            `${categoryId}:${subcategoryId}`,
            categoryId,
            subcategoryId,
            '',
            memberAmount(subcategory, memberId),
          )
        }
      }
    }
  }

  return [...byId.values()]
    .map((entry) => {
      const annual = moneyOrZero(entry.rawAnnual)
      return { ...entry, annual, monthly: moneyOrZero(annual / 12) }
    })
    .filter(({ annual }) => annual > 0)
    .sort((left, right) => right.annual - left.annual)
}

/** Resolves saved ids against the current model: removed or reclassified expenses simply drop out. */
export function resolveDiscretionarySelection(entries, selectedIds = []) {
  const wanted = new Set(selectedIds)
  const selected = entries.filter(({ id }) => wanted.has(id))
  const rawAnnual = selected.reduce((sum, entry) => sum + entry.rawAnnual, 0)
  const annual = moneyOrZero(rawAnnual)
  const known = new Set(entries.map(({ id }) => id))
  return {
    selected,
    annual,
    monthly: moneyOrZero(annual / 12),
    missingIds: [...wanted].filter((id) => !known.has(id)),
  }
}

/**
 * Savings inputs of What If. A saved selection of expenses wins and is derived from the current model;
 * without one, the percentage preset or the legacy direct monthly amount apply as before.
 */
export function resolveWhatIfSavingsInputs(config, entries) {
  const ids = config?.discretionaryExpenseIds || []
  if (ids.length) {
    return {
      reductionPercent: 0,
      extraMonthlySavings: resolveDiscretionarySelection(entries, ids).monthly,
      source: 'expenses',
    }
  }
  const extra = Number(config?.extraMonthlySavings) || 0
  return {
    reductionPercent: extra > 0 ? 0 : Number(config?.discretionaryReductionPercent) || 0,
    extraMonthlySavings: extra,
    source: extra > 0 ? 'amount' : 'percentage',
  }
}

export function normalizeDiscretionaryExpenseIds(value) {
  if (!Array.isArray(value)) return []
  return [
    ...new Set(
      value
        .filter((id) => typeof id === 'string')
        .map((id) => id.trim())
        .filter((id) => id && id.length <= 160),
    ),
  ].slice(0, MAX_DISCRETIONARY_EXPENSE_IDS)
}
