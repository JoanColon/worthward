import { describe, expect, it } from 'vitest'
import { buildSimplePositionItem } from '../../../functions/shared/positions/simple-estimate.js'
import { buildSimpleIncomeItem } from '../../../functions/shared/income/simple-estimate.js'
import { assetCategories } from '../../../functions/shared/assets/categories.js'
import { liabilityCategories } from '../../../functions/shared/liabilities/categories.js'
import { incomeCategories } from '../../../functions/shared/income/categories.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const classification = ({ categoryId, subcategoryId, itemName }) => [
  categoryId,
  subcategoryId,
  itemName,
]

// Persisted classification of every Simple total; changing it changes stored data.
describe('Assets, Liabilities and Income taxonomy', () => {
  it('derives the Simple total of each asset category from its taxonomy', () => {
    expect(
      assetCategories.map(({ id }) =>
        classification(buildSimplePositionItem('assets', id, { value: 1, ownership })),
      ),
    ).toEqual([
      ['real_estate', 'real_estate_other', 'Real estate'],
      ['investment', 'investment_other', 'Investments'],
      ['cash', 'cash_other', 'Cash & savings'],
      ['business', 'business_other', 'Business'],
      ['vehicle_valuable', 'vehicle_valuable_other', 'Vehicles & valuables'],
      ['other', 'other', 'Other'],
    ])
  })

  it('derives the Simple total of each liability category from its taxonomy', () => {
    expect(
      liabilityCategories.map(({ id }) =>
        classification(buildSimplePositionItem('liabilities', id, { value: 1, ownership })),
      ),
    ).toEqual([
      ['mortgage', 'mortgage', 'Mortgage'],
      ['car_loan', 'car_loan', 'Car loan'],
      ['student_loan', 'student_loan', 'Student loan'],
      ['personal_loan', 'personal_loan', 'Personal loan'],
      ['credit_card_debt', 'credit_card_debt', 'Credit card debt'],
      ['other_debt', 'other_debt', 'Other debt'],
    ])
  })

  it('derives the Simple total and calculation mode of each income category from its taxonomy', () => {
    expect(
      incomeCategories.map(({ id }) => {
        const item = buildSimpleIncomeItem(id, { annualValue: 1200, ownership })
        return [...classification(item), item.calculation.mode]
      }),
    ).toEqual([
      ['employment', 'other_employment', 'Employment', 'annual_salary'],
      ['business', 'other_business', 'Business', 'recurring'],
      ['rental', 'other_rental', 'Rental', 'recurring'],
      ['investments', 'other_investment', 'Investments', 'recurring'],
      ['pensions_benefits', 'other_pension_benefit', 'Pensions & benefits', 'annual_salary'],
      ['other', 'other', 'Other', 'recurring'],
    ])
  })

  it('returns null for an unknown category', () => {
    expect(buildSimplePositionItem('assets', 'nope', { value: 1, ownership })).toBeNull()
    expect(buildSimpleIncomeItem('nope', { annualValue: 1, ownership })).toBeNull()
  })
})
