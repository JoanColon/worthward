/**
 * The income of the Financial Model that goes on after retirement, read without changing it. Work,
 * business and other income stop. Investment income linked to an asset is not listed here: it is the
 * yield of its class or of Cash, so it follows what is still held (see `strategy-opening.js`).
 */
import { listIncomeItems, listRentalIncome } from './dividend-income.js'

/**
 * @param unlinkedIncome the investment income without an asset (`notices.unlinkedIncome.items` of
 *   `buildDynamicStrategy`).
 */
export function buildRetirementReference({ financialYear, memberId = 'all', unlinkedIncome = [] }) {
  return {
    rentalSources: listRentalIncome(financialYear, memberId),
    pensionSources: listIncomeItems(financialYear, memberId, {
      categoryId: 'pensions_benefits',
      subcategoryId: 'pension',
    }),
    // They remain income, but no sale reduces them.
    unlinkedIncome,
  }
}
