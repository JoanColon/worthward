import { CALENDAR_MONTH_IDS } from '../../functions/shared/core/calendar-months.js'
import { formatCurrency } from '@/utils/formatters'

/**
 * Confirmation copy for archiving or restoring an expense, shared by every page that offers it.
 * Archiving states what the rest of the year loses; restoring brings the item back with no budget.
 */
export function expenseLifecycleMessage(t, operation, item) {
  if (operation !== 'archiveExpense') return t('expenses.planning.restoreCopy')
  const monthIndex =
    Number(
      new Intl.DateTimeFormat('en', { month: '2-digit', timeZone: 'Europe/Madrid' }).format(
        new Date(),
      ),
    ) - 1
  const amount = CALENDAR_MONTH_IDS.slice(monthIndex).reduce(
    (sum, month) => sum + (item?.monthlyAmounts?.[month] || 0),
    0,
  )
  return (
    t('expenses.planning.archiveConfirmation') +
    ' ' +
    t('expenses.planning.currentFutureImpact', { amount: formatCurrency(amount) })
  )
}
