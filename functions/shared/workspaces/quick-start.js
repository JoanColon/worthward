/**
 * Quick start workspace template: which items a new workspace starts with. It only references the
 * canonical taxonomies; frequencies, behaviour and classification stay defined there. Every amount
 * is zero and flagged `valuePending`, so structure is never read as data the user provided.
 */
import { buildMonthlyExpenseSchedule } from '../expenses/calculations.js'
import { getExpenseSubcategory } from '../expenses/categories.js'
import { simpleIncomeCalculation } from '../income/simple-estimate.js'
import { buildSimplePositionItem } from '../positions/simple-estimate.js'

export const WORKSPACE_INITIALIZATIONS = Object.freeze(['blank', 'quick_start'])

// `[stored name, tracked]` by canonical subcategory ID. Names match the `en-US` taxonomy labels.
const EXPENSES = Object.freeze({
  mortgage_rent: ['Mortgage / rent'],
  home_insurance: ['Home insurance'],
  property_taxes: ['Property taxes'],
  home_repairs: ['Repairs & maintenance'],
  community_fees: ['Community / HOA fees'],
  vehicle_payment: ['Vehicle payment'],
  vehicle_insurance: ['Vehicle insurance'],
  fuel_charging: ['Fuel / charging', true],
  vehicle_maintenance: ['Maintenance & repairs'],
  vehicle_taxes: ['Vehicle taxes'],
  public_transport: ['Public transport', true],
  groceries: ['Groceries', true],
  restaurants_takeaway: ['Restaurants & takeaway', true],
  coffee_snacks: ['Coffee & snacks', true],
  electricity: ['Electricity'],
  water: ['Water'],
  gas_heating: ['Gas / heating'],
  phone: ['Phone'],
  internet: ['Internet'],
  health_insurance: ['Health insurance'],
  medical_care: ['Medical care'],
  medication: ['Medication'],
  clothes_shoes: ['Clothes & shoes', true],
  personal_care: ['Personal care'],
  gym_fitness: ['Gym & fitness'],
  gifts: ['Gifts'],
  streaming: ['Streaming'],
  hobbies: ['Hobbies'],
  entertainment: ['Entertainment', true],
  holidays: ['Holidays'],
})

/** Items by section and the tracked subcategories of a Quick start workspace. */
export function buildQuickStartModel({ ownership }) {
  const pending = (item) => ({ ...item, valuePending: true })
  const expenses = Object.entries(EXPENSES).map(([subcategoryId, [itemName]]) => {
    const { categoryId, defaults } = getExpenseSubcategory(subcategoryId)
    const { frequency, variability, recurrence, necessity } = defaults
    const estimate = { amount: 0, frequency }
    return pending({
      categoryId,
      subcategoryId,
      itemName,
      notes: '',
      estimate,
      monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
      variability,
      recurrence,
      necessity,
      ownership,
      entryMode: 'detailed',
      liabilityId: null,
    })
  })
  return {
    items: {
      assets: [
        pending({
          categoryId: 'real_estate',
          subcategoryId: 'primary_home',
          itemName: 'Primary home',
          notes: '',
          currentValue: 0,
          detail: {},
          valueSource: 'manual',
          entryMode: 'detailed',
          ownership,
        }),
        pending(buildSimplePositionItem('assets', 'cash', { value: 0, ownership })),
      ],
      liabilities: [
        pending(buildSimplePositionItem('liabilities', 'mortgage', { value: 0, ownership })),
      ],
      income: [
        pending({
          categoryId: 'employment',
          subcategoryId: 'salary',
          itemName: 'Salary',
          notes: '',
          calculation: simpleIncomeCalculation('annual_salary', 0),
          disposablePercentage: 100,
          entryMode: 'detailed',
          ownership,
        }),
      ],
      expenses,
    },
    trackedSubcategories: Object.entries(EXPENSES)
      .filter(([, [, tracked]]) => tracked)
      .map(([subcategoryId]) => subcategoryId),
  }
}
