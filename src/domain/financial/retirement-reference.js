/**
 * The income of the Financial Model that goes on after retirement, read without changing it. Work,
 * business and other income stop. Investment income linked to an asset is not listed here: it is the
 * yield of its class or of Cash, so it follows what is still held (see `strategy-opening.js`).
 */
import { listIncomeItems, listRentalIncome } from './dividend-income.js'

/**
 * @param investmentIncome every investment income item and `unlinkedIncome` the ones without an asset
 *   (`investmentIncome` and `notices.unlinkedIncome.items` of `buildDynamicStrategy`).
 * @param unlinkedDebtIds debts whose installment no expense records.
 */
export function buildRetirementReference({
  financialYear,
  memberId = 'all',
  investmentIncome = [],
  unlinkedIncome = [],
  unlinkedDebtIds = [],
}) {
  return {
    rentalSources: listRentalIncome(financialYear, memberId),
    pensionSources: listIncomeItems(financialYear, memberId, {
      categoryId: 'pensions_benefits',
      subcategoryId: 'pension',
    }),
    // They remain income, but no sale reduces them.
    unlinkedIncome,
    investmentIncome,
    unlinkedDebtIds,
  }
}
