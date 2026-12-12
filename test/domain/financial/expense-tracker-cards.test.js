import { describe, expect, it } from 'vitest'
import {
  groupTrackingCards,
  scopeTrackingEntries,
  trackingCardSummaries,
  trackerMonthOverview,
  trackingProgress,
  trackingSubcategoryLabel,
} from '../../../src/domain/financial/expense-tracker-cards.js'

const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'a', percentage: 60 },
    { memberId: 'b', percentage: 40 },
  ],
}
const solo = { mode: 'single', shares: [{ memberId: 'b', percentage: 100 }] }
const items = [
  {
    id: 'fuel',
    categoryId: 'transportation',
    subcategoryId: 'fuel_charging',
    entryMode: 'detailed',
  },
  { id: 'meds', categoryId: 'healthcare', subcategoryId: 'medication', entryMode: 'detailed' },
]
const month = {
  expenses: {
    categories: {
      transportation: {
        subcategories: {
          fuel_charging: {
            items: { fuel: { estimated: 250, estimatedMemberValues: { a: 150, b: 100 } } },
          },
        },
      },
      healthcare: { subcategories: { medication: { items: { meds: { estimated: 0 } } } } },
    },
  },
}
const entries = [
  { id: '1', itemId: 'fuel', subcategoryId: 'fuel_charging', amount: 100, ownership: shared },
  { id: '2', itemId: 'fuel', subcategoryId: 'fuel_charging', amount: 80, ownership: solo },
  { id: '3', itemId: 'meds', subcategoryId: 'medication', amount: 10, ownership: shared },
]
const input = (memberId) => ({
  subcategoryIds: ['fuel_charging', 'medication', 'groceries'],
  enabledSubcategories: ['fuel_charging', 'medication', 'groceries'],
  financialMonth: month,
  modelItems: items,
  config: { categories: { transportation: { enabled: true }, healthcare: { enabled: true } } },
  entries,
  memberId,
})

describe('trackingProgress', () => {
  it('has no percentage without a planned amount', () => {
    expect(trackingProgress({ recorded: 30, planned: 0 })).toEqual({
      hasBudget: false,
      percent: null,
      fill: 0,
      over: false,
    })
  })

  it('is 0% for a plan without records', () => {
    expect(trackingProgress({ recorded: 0, planned: 50 })).toMatchObject({
      percent: 0,
      fill: 0,
      over: false,
    })
  })

  it('limits the fill to 100% but keeps the real percentage when over plan', () => {
    expect(trackingProgress({ recorded: 65, planned: 50 })).toMatchObject({
      percent: 130,
      fill: 100,
      over: true,
    })
  })
})

describe('trackingCardSummaries', () => {
  it('summarizes recorded, planned and count per subcategory', () => {
    const cards = trackingCardSummaries(input('all'))
    expect(cards.fuel_charging).toMatchObject({ recorded: 180, planned: 250, count: 2 })
    expect(cards.fuel_charging.progress).toMatchObject({ percent: 72, over: false })
    expect(cards.medication).toMatchObject({ recorded: 10, planned: 0, count: 1 })
    expect(cards.medication.progress.hasBudget).toBe(false)
  })

  it('reports zero records without turning them into a budget', () => {
    expect(trackingCardSummaries(input('all')).groceries).toMatchObject({
      recorded: 0,
      planned: 0,
      count: 0,
    })
  })

  it('follows the member scope for amounts, plan and count', () => {
    expect(trackingCardSummaries(input('a')).fuel_charging).toMatchObject({
      recorded: 60,
      planned: 150,
      count: 1,
    })
  })
})

describe('scopeTrackingEntries', () => {
  it('drops entries without a share for the member and scopes the amount', () => {
    const scoped = scopeTrackingEntries(entries, 'a')
    expect(scoped.map(({ id, scopedAmount }) => [id, scopedAmount])).toEqual([
      ['1', 60],
      ['3', 6],
    ])
  })
})

describe('Unclassified tracking cards', () => {
  const config = { categories: { food: { enabled: true } } }
  const unclassified = (extra) => ({
    id: 'rest',
    categoryId: 'food',
    subcategoryId: 'food_unclassified',
    ...extra,
  })
  const foodMonth = (estimated) => ({
    expenses: {
      categories: {
        food: {
          subcategories: {
            food_unclassified: {
              items: { rest: { estimated, estimatedMemberValues: { a: estimated } } },
            },
          },
        },
      },
    },
  })
  const record = [
    {
      id: 'e',
      itemId: 'rest',
      subcategoryId: 'food_unclassified',
      amount: 150,
      ownership: { mode: 'single', shares: [{ memberId: 'a', percentage: 100 }] },
    },
  ]

  it('builds one card for a simple total and never calculates a percentage without budget', () => {
    const modelItems = [unclassified({ entryMode: 'simple' })]
    const { food_unclassified: card } = trackingCardSummaries({
      subcategoryIds: ['food_unclassified'],
      enabledSubcategories: ['food_unclassified'],
      financialMonth: foodMonth(0),
      modelItems,
      config,
      entries: record,
    })
    expect(card).toMatchObject({ recorded: 150, planned: 0, count: 1, itemCount: 1 })
    expect(card.progress).toEqual({ hasBudget: false, percent: null, fill: 0, over: false })
  })

  it('counts a record once when the simple total later becomes Unclassified', () => {
    const modelItems = [unclassified({ entryMode: 'detailed', isUnclassified: true })]
    const cards = trackingCardSummaries({
      subcategoryIds: ['food_unclassified', 'groceries'],
      enabledSubcategories: ['food_unclassified'],
      financialMonth: foodMonth(100),
      modelItems,
      config,
      entries: record,
    })
    expect(cards.food_unclassified).toMatchObject({ recorded: 150, planned: 100, count: 1 })
    expect(cards.groceries).toMatchObject({ recorded: 0, count: 0 })
  })

  it('labels a simple total with its category and Unclassified with its own name', () => {
    const subcategory = {
      id: 'food_unclassified',
      nameKey: 'expenses.suggestions.unclassified',
      categoryNameKey: 'expenses.categories.food.name',
    }
    expect(trackingSubcategoryLabel(subcategory, [unclassified({ entryMode: 'simple' })])).toEqual({
      nameKey: 'expenses.categories.food.name',
      captionKey: null,
    })
    expect(
      trackingSubcategoryLabel(subcategory, [
        unclassified({ entryMode: 'detailed', isUnclassified: true }),
      ]),
    ).toEqual({
      nameKey: 'expenses.suggestions.unclassified',
      captionKey: 'expenses.categories.food.name',
    })
  })
})

describe('groupTrackingCards', () => {
  const card = (id, categoryId, extra = {}) => ({
    subcategory: { id, categoryId, categoryNameKey: `c.${categoryId}`, ...extra },
  })

  it('groups by category, puts Unclassified last and flags simple totals', () => {
    const groups = groupTrackingCards([
      card('food_unclassified', 'food'),
      card('transport_fuel', 'transport'),
      card('groceries', 'food'),
      card('housing_unclassified', 'housing', { simpleTotal: true }),
    ])
    expect(groups.map(({ categoryId }) => categoryId)).toEqual(['food', 'transport', 'housing'])
    expect(groups[0].cards.map(({ subcategory }) => subcategory.id)).toEqual([
      'groceries',
      'food_unclassified',
    ])
    expect(groups.map(({ simple }) => simple)).toEqual([false, false, true])
  })
})

describe('trackerMonthOverview', () => {
  const config = {
    categories: { transportation: { enabled: true }, healthcare: { enabled: true } },
  }
  const base = { financialMonth: month, modelItems: items, config }
  const entry = (itemId, amount) => ({ id: `e-${itemId}`, itemId, amount, ownership: solo })

  it('is unconfigured without active tracking and never counts the full Cost of Life', () => {
    const overview = trackerMonthOverview({ ...base, enabledSubcategories: [] })
    expect(overview).toMatchObject({ state: 'unconfigured', planned: 0, recorded: 0 })
  })

  it('treats no records as empty, not as a confirmed zero', () => {
    const overview = trackerMonthOverview({ ...base, enabledSubcategories: ['fuel_charging'] })
    expect(overview).toMatchObject({ state: 'empty', planned: 250, count: 0 })
  })

  it('compares only active subcategories and flags overspending', () => {
    const overview = trackerMonthOverview({
      ...base,
      enabledSubcategories: ['fuel_charging'],
      entries: [entry('fuel', 300), entry('meds', 40)],
    })
    expect(overview).toMatchObject({ state: 'active', recorded: 300, planned: 250, count: 1 })
    expect(overview.progress).toMatchObject({ over: true, fill: 100, percent: 120 })
  })

  it('handles a zero budget without a percentage', () => {
    const overview = trackerMonthOverview({
      ...base,
      enabledSubcategories: ['medication'],
      entries: [entry('meds', 10)],
    })
    expect(overview.progress).toMatchObject({ hasBudget: false, percent: null })
  })
})
