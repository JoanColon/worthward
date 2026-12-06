import { describe, expect, it } from 'vitest'
import {
  scopeTrackingEntries,
  trackingCardSummaries,
  trackingProgress,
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
