import { describe, expect, it } from 'vitest'
import {
  classifiedExpense,
  defaultExpenseNecessity,
  expenseCategories,
} from '../../../functions/shared/expenses/categories.js'
import { EXPENSE_NECESSITIES } from '../../../functions/shared/expenses/calculations.js'
import {
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
  financialYearUnclassifiedExpenseValue,
} from '../../../functions/shared/positions/annual-projection.js'

describe('expense classification defaults', () => {
  it('gives every category and subcategory a valid default', () => {
    for (const category of expenseCategories) {
      expect(EXPENSE_NECESSITIES, category.id).toContain(category.defaults.necessity)
      for (const subcategory of category.suggestions) {
        expect(EXPENSE_NECESSITIES, subcategory.id).toContain(subcategory.defaults.necessity)
      }
    }
  })

  it('classifies every Other subcategory like its category', () => {
    for (const category of expenseCategories) {
      const other = category.suggestions.find(
        ({ id }) => id === 'other' || id === `${category.id}_unclassified`,
      )
      expect(other.defaults.necessity, category.id).toBe(category.defaults.necessity)
    }
  })

  it('uses the subcategory default, or the category default without a subcategory', () => {
    expect(defaultExpenseNecessity('housing', 'cleaning')).toBe('lifestyle')
    expect(defaultExpenseNecessity('personal', 'personal_care')).toBe('essential')
    expect(defaultExpenseNecessity('personal')).toBe('lifestyle')
    expect(defaultExpenseNecessity('debt', 'credit_card')).toBe('essential')
    expect(defaultExpenseNecessity('unknown')).toBeNull()
  })

  it('keeps a valid choice and only fills a missing one', () => {
    const chosen = { categoryId: 'food', subcategoryId: 'groceries', necessity: 'lifestyle' }
    expect(classifiedExpense(chosen)).toBe(chosen)
    expect(classifiedExpense({ ...chosen, necessity: null }).necessity).toBe('essential')
    expect(classifiedExpense({ categoryId: 'food', subcategoryId: 'groceries' }).necessity).toBe(
      'essential',
    )
  })
})

describe('Essential and Lifestyle against Cost of Life', () => {
  const memberValues = (total) => ({ a: total * 0.6, b: total * 0.4 })
  const entry = (effective, necessity) => ({
    effective,
    necessity,
    memberValues: memberValues(effective),
  })
  const subcategory = (items) => {
    const values = Object.values(items)
    const effective = values.reduce((sum, { effective: value }) => sum + value, 0)
    return { effective, necessity: null, memberValues: memberValues(effective), items }
  }
  const year = (items) => ({
    months: Object.fromEntries(
      ['01', '02', '03'].map((month) => [
        month,
        { expenses: { categories: { housing: { subcategories: { rent: subcategory(items) } } } } },
      ]),
    ),
  })

  it.each(['all', 'a', 'b'])(
    'add up to Cost of Life in a fully classified model (%s)',
    (memberId) => {
      const financialYear = year({
        rent: entry(900, 'essential'),
        cleaning: entry(150, 'lifestyle'),
      })
      const essential = financialYearExpenseNecessityValue(financialYear, 'essential', memberId)
      const lifestyle = financialYearExpenseNecessityValue(financialYear, 'lifestyle', memberId)
      expect(essential + lifestyle).toBeCloseTo(
        financialYearFlowValue(financialYear, 'expenses', memberId),
        2,
      )
      expect(financialYearUnclassifiedExpenseValue(financialYear, memberId)).toBe(0)
    },
  )

  it('still reads historical unclassified expenses outside both classifications', () => {
    const financialYear = year({ rent: entry(900, 'essential'), legacy: entry(100, null) })
    expect(financialYearExpenseNecessityValue(financialYear, 'essential')).toBe(2700)
    expect(financialYearExpenseNecessityValue(financialYear, 'lifestyle')).toBe(0)
    expect(financialYearUnclassifiedExpenseValue(financialYear)).toBe(300)
    expect(financialYearFlowValue(financialYear, 'expenses')).toBe(3000)
  })
})
