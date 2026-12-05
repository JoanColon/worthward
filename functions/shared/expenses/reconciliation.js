/** Canonical expense reconciliation shared by full builds and Tracker mutations. */
import { normalizeNonNegativeMoneyOrNull, roundMoneyOrZero } from '../core/money.js'
import { allocateMoneyByOwnership } from '../core/ownership.js'

export function reconcileModeledAndTrackedExpense(modelValue, actualValue, decision) {
  const model = normalizeNonNegativeMoneyOrNull(modelValue) || 0
  const actual = actualValue == null ? null : normalizeNonNegativeMoneyOrNull(actualValue)
  const usesTracked = decision === 'tracked' && actual !== null
  const usesCombined = decision === 'combined' && actual !== null
  const source = usesTracked ? 'tracked' : usesCombined ? 'combined' : 'model'
  const effective = usesTracked ?
    actual :
    usesCombined ?
      roundMoneyOrZero(model + actual) :
      model
  return { model, actual, effective, source }
}

export function reconcileExpenseMemberValues(estimated = {}, actual = {}, decision = 'model') {
  if (decision === 'tracked') return actual
  if (decision !== 'combined') return estimated
  return addMemberValues(estimated, actual)
}

export function reconcileExpenseItems({ modelItems = [], entries = [], reconciliation = {} }) {
  const modelIds = new Set(modelItems.map(({ id }) => id))
  if (entries.some((entry) => !modelIds.has(entry.itemId))) {
    throw new Error('Tracked expense references an unknown item')
  }
  if (Object.keys(reconciliation).some((itemId) => !modelIds.has(itemId))) {
    throw new Error('Expense reconciliation references an unknown item')
  }

  const items = Object.fromEntries(
    modelItems.map((modelItem) => {
      const { id, ...modelFields } = modelItem
      const itemEntries = entries.filter(({ itemId }) => itemId === id)
      const state = reconciliation[id]
      const explicitZero = state?.decision === 'tracked'
      const actual = itemEntries.length || explicitZero ? sumEntries(itemEntries) : null
      const actualMemberValues = itemEntries.reduce(
        (sum, entry) => addMemberValues(sum, allocateMoneyByOwnership(entry.amount, entry.ownership)),
        {},
      )
      const result = reconcileModeledAndTrackedExpense(
        modelItem.estimated,
        actual,
        state?.decision,
      )
      return [
        id,
        {
          ...modelFields,
          actual: result.actual,
          effective: result.effective,
          source: result.source,
          actualMemberValues,
          memberValues: reconcileExpenseMemberValues(
            modelItem.estimatedMemberValues,
            actualMemberValues,
            result.source,
          ),
        },
      ]
    }),
  )

  const values = Object.values(items)
  const hasActual = values.some(({ actual }) => actual !== null)
  return {
    items,
    estimated: sumValues(values, 'estimated'),
    actual: hasActual ? sumValues(values, 'actual') : null,
    effective: sumValues(values, 'effective'),
    estimatedMemberValues: sumMaps(values, 'estimatedMemberValues'),
    actualMemberValues: hasActual ? sumMaps(values, 'actualMemberValues') : {},
    memberValues: sumMaps(values, 'memberValues'),
  }
}

function sumEntries(entries) {
  return roundMoneyOrZero(entries.reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0))
}

function sumValues(items, field) {
  return roundMoneyOrZero(items.reduce((sum, item) => sum + (Number(item[field]) || 0), 0))
}

function sumMaps(items, field) {
  return items.reduce((sum, item) => addMemberValues(sum, item[field]), {})
}

function addMemberValues(first = {}, second = {}) {
  const keys = new Set([...Object.keys(first || {}), ...Object.keys(second || {})])
  return Object.fromEntries(
    [...keys].map((key) => [
      key,
      roundMoneyOrZero((Number(first?.[key]) || 0) + (Number(second?.[key]) || 0)),
    ]),
  )
}
