import { isReconciledExpense } from '../../../functions/shared/positions/history-correction.js'

/**
 * Closed months before the calendar month that a user may correct, newest first. Only months the
 * backend recorded as `closed` qualify; old months without a status are never offered.
 */
export function correctableMonths(documents = [], currentPeriod) {
  return documents
    .flatMap((document) => {
      const year = Number(document?.year || document?.id)
      return Object.entries(document?.months || {})
        .filter(([, month]) => month?.positionStatus === 'closed')
        .map(([key]) => `${year}-${key}`)
    })
    .filter((period) => /^\d{4}-\d{2}$/.test(period) && period < currentPeriod)
    .sort((first, second) => second.localeCompare(first))
}

/** Items of one section of a recorded month with the value shown and whether the Tracker owns it. */
export function historyItems(documents = [], period, section) {
  const document = documents.find(
    (candidate) => Number(candidate?.year || candidate?.id) === Number(period.slice(0, 4)),
  )
  const month = document?.months?.[period.slice(5, 7)]
  const items = []
  for (const [categoryId, category] of Object.entries(month?.[section]?.categories || {})) {
    for (const [subcategoryId, subcategory] of Object.entries(category?.subcategories || {})) {
      for (const [id, item] of Object.entries(subcategory?.items || {})) {
        const reconciled = section === 'expenses' && isReconciledExpense(item)
        items.push({
          id,
          categoryId,
          subcategoryId,
          name: item.itemName || id,
          value: section === 'expenses' ? Number(item.effective) || 0 : Number(item.total) || 0,
          editValue: section === 'expenses' ? Number(item.estimated) || 0 : Number(item.total) || 0,
          reconciled,
        })
      }
    }
  }
  return items
}
