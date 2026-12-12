import { describe, expect, it } from 'vitest'
import {
  buildHistoryView,
  defaultMonth,
  historyYears,
  monthState,
  resolveMonth,
} from '../../../src/domain/financial/history-explorer.js'

const item = (name, total, memberValues = { a: total }) => ({ itemName: name, total, memberValues })
const flowItem = (name, estimated, actual = null, source = 'model') => ({
  itemName: name,
  estimated,
  actual,
  effective: actual ?? estimated,
  source,
  memberValues: { a: actual ?? estimated },
})
const sub = (items, key = 'total') => ({
  items,
  [key]: Object.values(items).reduce((sum, entry) => sum + (entry[key] ?? entry.effective), 0),
  memberValues: {
    a: Object.values(items).reduce((sum, entry) => sum + entry.memberValues.a, 0),
  },
})

function month(status, { food = 100, rent = 800, cash = 500, loan = 9000, salary = 3000 } = {}) {
  return {
    positionStatus: status,
    assets: {
      categories: {
        cash: { subcategories: { current_account: sub({ acc: item('Account', cash) }) } },
        // Simple category: one item-less subcategory.
        other: { subcategories: { other: { total: 50, memberValues: { a: 50 } } } },
      },
    },
    liabilities: {
      categories: { mortgage: { subcategories: { mortgage: sub({ m: item('Mortgage', loan) }) } } },
    },
    income: {
      categories: {
        employment: { subcategories: { salary: sub({ job: item('Job', salary) }) } },
      },
    },
    expenses: {
      categories: {
        food: {
          subcategories: {
            groceries: sub({ shop: flowItem('Supermarket', food, food, 'tracked') }, 'effective'),
          },
        },
        housing: {
          subcategories: { rent: sub({ rent: flowItem('Rent', rent) }, 'effective') },
        },
      },
    },
  }
}

const documents = [
  {
    year: 2026,
    months: {
      '01': month('closed', { food: 100 }),
      '02': month('closed', { food: 200 }),
      '03': { positionStatus: 'projected' },
      '04': month('closed', { food: 300, rent: 0 }),
      '05': { ...month('current', { food: 50 }) },
      '06': { ...month('current'), positionSource: 'model' },
    },
  },
  { year: 2025, months: { 12: month('closed', { food: 70 }) } },
]
const current = '2026-05'
const view = (overrides = {}) =>
  buildHistoryView(documents, {
    year: 2026,
    section: 'expenses',
    currentPeriod: current,
    ...overrides,
  })

describe('month states and selection', () => {
  it('tells closed, open, missing and future months apart', () => {
    const states = view().months.map(({ state }) => state)
    expect(states).toEqual([
      'closed',
      'closed',
      'missing',
      'closed',
      'open',
      'future',
      'future',
      'future',
      'future',
      'future',
      'future',
      'future',
    ])
    expect(monthState(documents[0], '06', current)).toBe('future')
    expect(monthState(documents[0], '03', '2026-08')).toBe('missing')
  })

  it('never offers missing or future months and starts on the last closed month', () => {
    expect(
      view()
        .months.filter(({ selectable }) => selectable)
        .map(({ key }) => key),
    ).toEqual(['01', '02', '04', '05'])
    expect(view().selectedMonth).toBe('04')
    expect(defaultMonth(documents[0], current)).toBe('04')
    expect(resolveMonth(documents[0], '03', current)).toBe('04')
    expect(resolveMonth(documents[0], '02', current)).toBe('02')
    expect(view({ month: '09' }).selectedMonth).toBe('04')
  })

  it('does not treat a model fallback open month as a record', () => {
    expect(monthState(documents[0], '06', '2026-06')).toBe('missing')
  })

  it('lists only years with recorded months, newest first', () => {
    expect(
      historyYears(
        [...documents, { year: 2024, months: { '01': { positionStatus: 'projected' } } }],
        current,
      ),
    ).toEqual([2026, 2025])
  })

  it('keeps a recorded zero distinct from an absent record', () => {
    const april = view().months.find(({ key }) => key === '04')
    const march = view().months.find(({ key }) => key === '03')
    expect(view({ path: ['housing'] }).months.find(({ key }) => key === '04').value).toBe(0)
    expect(march.value).toBeNull()
    expect(april.selectable).toBe(true)
  })
})

describe('Income and Expenses', () => {
  it('shows the selected month and keeps chart, KPI and breakdown in sync', () => {
    const result = view({ month: '02' })
    expect(result.kpi.value).toBe(1000) // food 200 + rent 800
    expect(result.rows.map(({ id, value }) => [id, value])).toEqual([
      ['housing', 800],
      ['food', 200],
    ])
    expect(result.months.find(({ key }) => key === '02').value).toBe(result.kpi.value)
    expect(result.rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(100)
  })

  it('adds only the closed months in Full year and reports the coverage', () => {
    const result = view({ mode: 'year' })
    expect(result.mode).toBe('year')
    // Jan 900 + Feb 1000 + Apr 300; the open May is excluded.
    expect(result.kpi.value).toBe(2200)
    expect(result.kpi.coverage).toEqual({ closedMonths: 3, from: '01', to: '04', incomplete: true })
    expect(result.months.filter(({ included }) => included).map(({ key }) => key)).toEqual([
      '01',
      '02',
      '04',
    ])
    expect(result.months).toHaveLength(12)
    expect(result.rows.find(({ id }) => id === 'food').value).toBe(600)
  })

  it('falls back to the monthly view when no month is closed', () => {
    const onlyOpen = [{ year: 2026, months: { '05': month('current') } }]
    const result = buildHistoryView(onlyOpen, {
      year: 2026,
      section: 'income',
      mode: 'year',
      currentPeriod: current,
    })
    expect(result.mode).toBe('month')
    expect(result.canAggregate).toBe(false)
    expect(result.selectedMonth).toBe('05')
  })
})

describe('Assets and Liabilities', () => {
  it('never add positions across months, whatever the mode', () => {
    for (const section of ['assets', 'liabilities']) {
      const result = view({ section, mode: 'year', month: '02' })
      expect(result.mode).toBe('month')
      expect(result.canAggregate).toBe(false)
      expect(result.kpi.coverage).toBeNull()
    }
    expect(view({ section: 'assets', month: '02' }).kpi.value).toBe(550)
    expect(view({ section: 'liabilities', month: '02' }).kpi.value).toBe(9000)
  })

  it('can read the open month when it has a record', () => {
    const result = view({ section: 'assets', month: '05' })
    expect(result.kpi.state).toBe('open')
    expect(result.kpi.value).toBe(550)
  })
})

describe('hierarchy', () => {
  it('goes category → subcategory → item and keeps the month and mode', () => {
    const category = view({ path: ['food'], month: '02', mode: 'year' })
    expect(category.rows.map(({ id }) => id)).toEqual(['groceries'])
    expect(category.rows[0].hasChildren).toBe(true)
    expect(category.kpi.value).toBe(600)
    expect(category.months.find(({ key }) => key === '02').value).toBe(200)

    const subcategory = view({ path: ['food', 'groceries'], month: '02' })
    expect(subcategory.rows).toEqual([
      expect.objectContaining({
        id: 'shop',
        name: 'Supermarket',
        level: 'item',
        value: 200,
        hasChildren: false,
      }),
    ])
    expect(subcategory.kpi.value).toBe(200)
  })

  it('adapts the depth: a simple-value category has no deeper detail', () => {
    const result = view({ section: 'assets', path: ['other'], month: '02' })
    expect(result.rows).toEqual([])
    expect(result.kpi.value).toBe(50)
    expect(
      view({ section: 'assets', month: '02' }).rows.find(({ id }) => id === 'other').hasChildren,
    ).toBe(false)
  })

  it('groups the annual figures by stable IDs, keeping items that no longer exist', () => {
    const renamed = structuredClone(documents)
    renamed[0].months['04'].expenses.categories.food.subcategories.groceries.items = {
      shop: { ...flowItem('Supermarket Plus', 300, 300, 'tracked') },
      old: flowItem('Old gym', 40),
    }
    const result = buildHistoryView(renamed, {
      year: 2026,
      section: 'expenses',
      path: ['food', 'groceries'],
      mode: 'year',
      currentPeriod: current,
    })
    expect(result.rows.find(({ id }) => id === 'shop')).toMatchObject({
      name: 'Supermarket Plus',
      value: 600,
    })
    expect(result.rows.find(({ id }) => id === 'old')).toMatchObject({ name: 'Old gym', value: 40 })
  })

  it('preserves the historical year when switching years', () => {
    const result = view({ year: 2025, month: '04' })
    expect(result.selectedMonth).toBe('12')
    expect(result.kpi.value).toBe(870)
  })
})

describe('item record and corrections', () => {
  const record = (overrides = {}) =>
    view({ path: ['food', 'groceries', 'shop'], month: '02', ...overrides }).record

  it('is correctable only for a monthly, closed, non reconciled record', () => {
    const rent = view({ path: ['housing', 'rent', 'rent'], month: '02' }).record
    expect(rent).toMatchObject({
      correctable: true,
      reconciled: false,
      editValue: 800,
      period: '2026-02',
    })
    expect(record()).toMatchObject({ reconciled: true, correctable: false, actual: 200 })
    expect(view({ path: ['housing', 'rent', 'rent'], mode: 'year' }).record).toMatchObject({
      correctable: false,
      period: null,
      value: 1600,
    })
  })

  it('does not offer to correct the open month', () => {
    const open = view({ path: ['housing', 'rent', 'rent'], month: '05' }).record
    expect(open.correctable).toBe(false)
  })

  it('reads corrected values after the documents change', () => {
    const corrected = structuredClone(documents)
    corrected[0].months['02'].assets.categories.cash.subcategories.current_account = sub({
      acc: item('Account', 999),
    })
    const result = buildHistoryView(corrected, {
      year: 2026,
      section: 'assets',
      path: ['cash', 'current_account', 'acc'],
      month: '02',
      currentPeriod: current,
    })
    expect(result.kpi.value).toBe(999)
    expect(result.months.find(({ key }) => key === '02').value).toBe(999)
  })
})

describe('item rows', () => {
  it('carry their own monthly record so a list of items can be corrected', () => {
    const rows = view({ path: ['housing', 'rent'], month: '02' }).rows
    expect(rows[0]).toMatchObject({
      id: 'rent',
      record: { correctable: true, reconciled: false, editValue: 800, period: '2026-02' },
    })
    const tracked = view({ path: ['food', 'groceries'], month: '02' }).rows[0]
    expect(tracked.record).toMatchObject({ reconciled: true, correctable: false })
    expect(view({ path: ['housing', 'rent'], mode: 'year' }).rows[0].record).toMatchObject({
      correctable: false,
      period: null,
    })
  })
})

describe('scope and empty states', () => {
  it('reads the member share and hides items the member does not own', () => {
    const shared = structuredClone(documents)
    shared[0].months['02'].expenses.categories.housing.subcategories.rent.items.rent.memberValues =
      {
        a: 800,
      }
    const own = view({ month: '02', memberId: 'b' })
    expect(own.kpi.value).toBe(0)
    expect(own.rows).toEqual([])
    expect(view({ month: '02', memberId: 'a' }).kpi.value).toBe(1000)
  })

  it('reports an empty history without inventing months', () => {
    const result = buildHistoryView([], { year: 2026, section: 'assets', currentPeriod: current })
    expect(result.empty).toBe(true)
    expect(result.selectedMonth).toBeNull()
    expect(result.months.every(({ selectable, value }) => !selectable && value === null)).toBe(true)
  })
})
