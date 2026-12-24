import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mutateFinancialModel, financialModelMutationInput } from '../../functions/features/financial-model/service.js'
import { financialYearExpenseNecessityValue, financialYearFlowValue, financialYearMonthValue } from '../../functions/shared/positions/annual-projection.js'
import { expensePlanningAnnualAmount, isEmptyUnclassified } from '../../functions/shared/expenses/planning.js'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import { contractViolations } from '../../functions/shared/expenses/contract.js'
import { buildAnnualExpenseSchedule, buildMonthlyExpenseSchedule } from '../../functions/shared/expenses/calculations.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const shared = { mode: 'shared', shares: [{ memberId: 'member-a', percentage: 60 }, { memberId: 'member-b', percentage: 40 }] }
const item = (id = 'original', amount = 450, extra = {}) => ({
  id, categoryId: 'food', subcategoryId: 'food_unclassified', itemName: 'Food', notes: 'Keep my notes',
  estimate: { amount, frequency: 'monthly' }, monthlyAmounts: buildMonthlyExpenseSchedule({ amount, frequency: 'monthly' }),
  variability: 'variable', recurrence: 'recurring', necessity: 'essential', ownership,
  entryMode: 'simple', liabilityId: null, ...extra,
})
const known = (amount = 120, extra = {}) => {
  const result = item('unused', amount, { subcategoryId: 'restaurants_takeaway', itemName: 'Restaurants', entryMode: 'detailed', ...extra })
  delete result.id
  return result
}

describe('expense planning transaction', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-07-15T12:00:00Z')) })
  afterEach(() => vi.useRealTimers())

  it('forwards planning input without adding a persisted preview version', () => {
    expect(financialModelMutationInput({ workspaceId: ' w ', operation: 'setupExpenses', planning: { estimates: [] } }, 'member-a')).toMatchObject({ workspaceId: 'w', planning: { estimates: [] } })
  })

  it('creates the open month, and only it, when a planning change finds no financial year', async () => {
    const db = fixture([item()])
    db.dropYear()
    await db.breakdown([known(100)])
    expect(Object.keys(db.year().months)).toEqual(['07'])
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBeGreaterThan(0)
  })

  it('writes only the open month and keeps every other month of a legacy year by reference', async () => {
    const db = fixture([item()])
    const before = db.year()
    await db.breakdown([known(100)])
    const after = db.year()
    for (const month of Object.keys(before.months).filter((month) => month !== '07')) {
      expect(after.months[month]).toBe(before.months[month])
    }
  })

  it('rejects tracking an expense that does not exist in Planning without modifying anything', async () => {
    const db = fixture([])
    await expect(db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true })).rejects.toThrow('eligible expense')
    expect(db.expenses()).toEqual([])
    expect(db.config().categories).toEqual({})
    expect(db.preferences()).toBeUndefined()
    expect(db.commits).toHaveLength(0)
  })

  it('tracks an existing simple category through its Unclassified subcategory without touching Planning', async () => {
    const db = fixture([item('original', 450)])
    const before = db.year()
    await db.mutate('configureExpenseTracking', { subcategoryId: 'food_unclassified', enabled: true })
    expect(db.preferences().enabledSubcategories).toEqual(['food_unclassified'])
    expect(db.year()).toBe(before)
    expect(db.expenses()).toHaveLength(1)
    expect(db.commits[0]).toHaveLength(1)
  })

  it('tracks a zero-budget Unclassified and still lets tracking be disabled when no item is eligible', async () => {
    const db = fixture([item('original', 0, { entryMode: 'detailed', isUnclassified: true, unclassifiedLevel: 'category' })])
    await db.mutate('configureExpenseTracking', { subcategoryId: 'food_unclassified', enabled: true })
    expect(db.preferences().enabledSubcategories).toEqual(['food_unclassified'])
    db.putItem(item('original', 0, { entryMode: 'detailed', archived: true }))
    await db.mutate('configureExpenseTracking', { subcategoryId: 'food_unclassified', enabled: false })
    expect(db.preferences().enabledSubcategories).toEqual([])
  })

  it('enables existing items without modifying their estimates or financial snapshots; disabling only changes preferences', async () => {
    const db = fixture([item('original', 120, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway' })])
    const before = db.year()
    await db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true })
    expect(db.year()).toBe(before)
    expect(db.commits[0]).toHaveLength(1)
    await db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: false })
    expect(db.preferences().enabledSubcategories).toEqual([])
    expect(db.year()).toBe(before)
    expect(db.expenses()[0].estimate.amount).toBe(120)
  })

  it('breaks down a tracked simple category keeping its ID, preferences, records and decisions', async () => {
    const db = fixture([item()])
    await db.mutate('configureExpenseTracking', { subcategoryId: 'food_unclassified', enabled: true })
    const tracking = { schemaVersion: 2, entries: [{ id: 'entry', itemId: 'original', amount: 150, ownership, date: new Date('2026-07-01') }], reconciliation: { original: { decision: 'model' } } }
    db.putTracking(tracking)
    const before = db.year()
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [known()] }, 'original')
    expect(db.expenses().find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'category', subcategoryId: 'food_unclassified', entryMode: 'detailed' })
    expect(db.expenses().find(({ id }) => id === 'original').monthlyAmounts.july).toBe(330)
    expect(db.preferences().enabledSubcategories).toEqual(['food_unclassified'])
    expect(db.getTracking()).toEqual(tracking)
    expect(db.year().months['06']).toEqual(before.months['06'])
    expect(db.commits.at(-1).some(({ path }) => path.includes('/modelConfig/expenseTracking'))).toBe(false)
  })

  it('breaks down through category configuration keeping Unclassified tracked and new subcategories untracked', async () => {
    const db = fixture([item()])
    await db.mutate('configureExpenseTracking', { subcategoryId: 'food_unclassified', enabled: true })
    const result = await db.configure(
      [item(), { ...known(120, { itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory' }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(result.expenses.find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, subcategoryId: 'food_unclassified' })
    expect(db.preferences().enabledSubcategories).toEqual(['food_unclassified'])
  })

  it('does not treat an explicitly planned zero subcategory as empty', () => {
    const planned = { isUnclassified: true, estimate: { amount: 0, frequency: 'monthly' }, monthlyAmounts: Object.fromEntries(['january','february','march','april','may','june','july','august','september','october','november','december'].map((m) => [m, 0])) }
    expect(isEmptyUnclassified(planned)).toBe(true)
    expect(isEmptyUnclassified({ ...planned, plannedAtZero: true })).toBe(false)
  })

  it('keeps a zero-budget Unclassified after breaking down the whole estimate and reuses it', async () => {
    const db = fixture([item('original', 120)])
    await db.breakdown([known(120)])
    const unclassified = db.expenses().find(({ id }) => id === 'original')
    expect(isEmptyUnclassified(unclassified)).toBe(true)
    expect(db.year().months['07'].expenses.categories.food.subcategories.food_unclassified.items.original).toBeDefined()
    const reused = { ...unclassified, estimate: { amount: 40, frequency: 'monthly' }, monthlyAmounts: buildMonthlyExpenseSchedule({ amount: 40, frequency: 'monthly' }) }
    await db.configure(db.expenses().map((expense) => expense.id === 'original' ? reused : expense))
    expect(db.expenses().filter(({ subcategoryId }) => subcategoryId === 'food_unclassified')).toHaveLength(1)
    expect(db.expenses().find(({ id }) => id === 'original').monthlyAmounts.july).toBe(40)
    await expect(db.configure([...db.expenses(), { ...known(10, { subcategoryId: 'food_unclassified', itemName: 'Misc' }), clientId: 'misc' }])).rejects.toThrow('Unclassified already exists')
  })

  it('does not let a breakdown create known expenses inside Unclassified', async () => {
    const db = fixture([item()])
    await expect(db.breakdown([known(10, { subcategoryId: 'food_unclassified' })])).rejects.toThrow('Unclassified')
    expect(db.commits).toHaveLength(0)
  })

  it('does not let Tracker preferences move or reshape an existing Unclassified residual', async () => {
    const source = item('original', 330, { entryMode: 'detailed', isUnclassified: true })
    const db = fixture([source])
    await db.mutate('configureExpenseTracking', { subcategoryId: 'food_unclassified', enabled: true })
    expect(db.expenses().find(({ id }) => id === 'original')).toEqual(source)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(330)
  })

  it('saves a quick category edit and its projection in one transaction', async () => {
    const db = fixture([item('original', 450)])
    const result = await db.configure([item('original', 275)])

    expect(result.expenses.find(({ id }) => id === 'original')).toMatchObject({
      estimate: { amount: 275, frequency: 'monthly' },
      monthlyAmounts: { july: 275 },
    })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(275)
    expect(db.commits).toHaveLength(1)
  })

  it('saves category and subcategory breakdowns with unambiguous residual levels', async () => {
    const db = fixture([item()])
    const categoryResult = await db.configure(
      [item(), { ...known(120, { itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory' }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(categoryResult.expenses.find(({ id }) => id === 'original')).toMatchObject({
      isUnclassified: true,
      unclassifiedLevel: 'category',
      subcategoryId: 'food_unclassified',
      estimate: { amount: 330 },
    })

    const general = categoryResult.expenses.find(
      ({ subcategoryId }) => subcategoryId === 'restaurants_takeaway',
    )
    const subcategoryResult = await db.configure(
      [
        ...db.expenses(),
        { ...known(50, { itemName: 'Lunches' }), clientId: 'lunches' },
      ],
      { subcategoryBreakdowns: [{ sourceId: general.id, clientIds: ['lunches'] }] },
    )
    expect(subcategoryResult.expenses.find(({ id }) => id === general.id)).toMatchObject({
      isUnclassified: true,
      unclassifiedLevel: 'subcategory',
      subcategoryId: 'restaurants_takeaway',
      estimate: { amount: 70 },
    })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(450)
  })

  it('breaks a zero simple category into a subcategory planned at zero, which stays listed', async () => {
    const db = fixture([item('original', 0)])
    const zero = { ...known(0, { itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', plannedAtZero: true }), clientId: 'restaurants' }
    const result = await db.configure([item('original', 0), zero], { categoryBreakdownSourceId: 'original' })
    const planned = result.expenses.find(({ subcategoryId }) => subcategoryId === 'restaurants_takeaway')
    expect(planned).toMatchObject({ plannedAtZero: true, estimate: { amount: 0 } })
    expect(isEmptyUnclassified(planned)).toBe(false)
  })

  it('breaks a template simple category (valuePending) into a yearly subcategory estimate', async () => {
    const db = fixture([item('original', 0, { valuePending: true })])
    const yearly = { amount: 1000, frequency: 'yearly' }
    const estimate = { ...known(0, { itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', estimate: yearly, monthlyAmounts: buildAnnualExpenseSchedule(1000, 'spread') }), clientId: 'restaurants' }
    const result = await db.configure([item('original', 0, { valuePending: true }), estimate], { categoryBreakdownSourceId: 'original' })
    expect(result.expenses.find(({ subcategoryId }) => subcategoryId === 'restaurants_takeaway')).toMatchObject({ estimate: yearly })
  })

  it('continues a breakdown with subcategory estimates that stay the Unclassified of their subcategory', async () => {
    const db = fixture([item()])
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [known(100)] }, 'original')
    const estimate = known(50, { itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'coffee_snacks' })
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [estimate] }, 'original')
    const created = db.expenses().find(({ subcategoryId }) => subcategoryId === 'coffee_snacks')
    expect(created).toMatchObject({ itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', entryMode: 'detailed' })
    // An ordinary item keeps being an ordinary item.
    const ordinary = db.expenses().find(({ subcategoryId }) => subcategoryId === 'restaurants_takeaway')
    expect(ordinary.isUnclassified).toBeUndefined()
  })

  it('continues a breakdown with a subcategory planned at zero and keeps the remainder untouched', async () => {
    const db = fixture([item()])
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [known(100)] }, 'original')
    const remainingBefore = db.expenses().find(({ id }) => id === 'original').monthlyAmounts
    const zero = known(0, { itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'coffee_snacks', plannedAtZero: true })
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [zero] }, 'original')
    const created = db.expenses().find(({ subcategoryId }) => subcategoryId === 'coffee_snacks')
    expect(created).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'subcategory', plannedAtZero: true, estimate: { amount: 0 } })
    expect(isEmptyUnclassified(created)).toBe(false)
    expect(db.expenses().find(({ id }) => id === 'original').monthlyAmounts).toEqual(remainingBefore)
  })

  it('rejects a breakdown that would leave two Unclassified estimates in one subcategory', async () => {
    const db = fixture([item()])
    const estimate = (amount) => known(amount, { itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'coffee_snacks' })
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [estimate(50)] }, 'original')
    await expect(
      db.mutate('breakdownExpense', { expected: db.expected(), items: [estimate(20)] }, 'original'),
    ).rejects.toThrow(/more than one subcategory Unclassified/)
  })

  it('creates an item directly from a zero category without persisting an intermediate estimate', async () => {
    const db = fixture([item('original', 0)])
    const result = await db.configure(
      [
        item('original', 0),
        { ...known(100, { itemName: 'Lunches' }), clientId: 'lunches' },
      ],
      { categoryBreakdownSourceId: 'original' },
    )

    expect(result.expenses.some(({ unclassifiedLevel }) => unclassifiedLevel === 'subcategory')).toBe(false)
    expect(result.expenses.find(({ id }) => id === 'original')).toMatchObject({
      isUnclassified: true,
      unclassifiedLevel: 'category',
      estimate: { amount: 0 },
    })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(100)
  })

  // 7,200/year with a 2,016/year category residual, spread evenly (600 and 168 per month).
  const withResidual = () => fixture([
    item('original', 168, { entryMode: 'detailed', isUnclassified: true, unclassifiedLevel: 'category' }),
    item('groceries', 432, { entryMode: 'detailed', subcategoryId: 'groceries', itemName: 'Lunch' }),
  ])
  const annual = (db) => expensePlanningAnnualAmount(db.expenses())
  const residual = (db) => expensePlanningAnnualAmount(db.expenses().filter(({ id }) => id === 'original'))

  it('adds a subcategory on top of the plan without consuming the residual', async () => {
    const db = withResidual()
    await db.configure([...db.expenses(), { ...known(25, { itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory' }), clientId: 'new' }])
    expect(annual(db)).toBe(7500)
    expect(residual(db)).toBe(2016)
    expect(db.commits).toHaveLength(1)
  })

  it('names every residual Unclassified and gives generated items the ownership of their source', async () => {
    const db = fixture([item('original', 450, { ownership: shared })])
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [known(120, { ownership })] }, 'original')
    expect(db.expenses().find(({ id }) => id === 'original')).toMatchObject({ itemName: 'Unclassified', ownership: shared })
    expect(db.expenses().find(({ id }) => id !== 'original').ownership).toEqual(shared)

    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const sub = fixture([
      item('estimate', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', ownership: shared, ...yearly(1000) }),
    ])
    await sub.configure(
      [...sub.expenses(), { ...known(0, { itemName: 'Delivery', ownership, ...yearly(400) }), clientId: 'delivery' }],
      { subcategoryBreakdowns: [{ sourceId: 'estimate', clientIds: ['delivery'] }] },
    )
    expect(sub.expenses().find(({ itemName }) => itemName === 'Delivery').ownership).toEqual(shared)
  })

  it('only breaks down category estimates through breakdownExpense and keeps one Unclassified per subcategory', async () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const residual = (id) => item(id, 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory', ...yearly(600) })
    const sub = fixture([residual('estimate')])
    await expect(sub.mutate('breakdownExpense', { expected: sub.expected(), items: [known(10)] }, 'estimate')).rejects.toThrow('category estimate')
    const twice = fixture([residual('a')])
    await expect(twice.configure([...twice.expenses(), { ...residual('b'), id: undefined, clientId: 'b' }])).rejects.toThrow('more than one subcategory Unclassified')
  })

  it('continues a category residual breakdown month by month', async () => {
    const partial = withResidual()
    await partial.breakdown([known(25)])
    expect(annual(partial)).toBe(7200)
    expect(residual(partial)).toBe(1716)

    const exceeding = withResidual()
    await exceeding.breakdown([known(200)])
    expect(annual(exceeding)).toBe(7584)
    expect(residual(exceeding)).toBe(0)
    expect(exceeding.commits).toHaveLength(1)
  })

  it('breaks a generic subcategory estimate into items, keeping its ID as the residual', async () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const db = fixture([
      item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', ...yearly(1000) }),
    ])
    const result = await db.configure(
      [...db.expenses(), { ...known(0, { itemName: 'Delivery', ...yearly(400) }), clientId: 'delivery' }],
      { subcategoryBreakdowns: [{ sourceId: 'general', clientIds: ['delivery'] }] },
    )
    const general = result.expenses.find(({ id }) => id === 'general')
    expect(general).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'restaurants_takeaway' })
    expect(expensePlanningAnnualAmount([general])).toBe(600)
    expect(expensePlanningAnnualAmount(db.expenses())).toBe(1000)
    expect(db.commits).toHaveLength(1)
  })

  it('continues a subcategory residual breakdown without moving it to Other', async () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const db = fixture([
      item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', ...yearly(600) }),
      item('delivery', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Delivery', ...yearly(400) }),
    ])
    const result = await db.configure(
      [...db.expenses(), { ...known(0, { itemName: 'Lunches', ...yearly(200) }), clientId: 'lunches' }],
      { subcategoryBreakdowns: [{ sourceId: 'general', clientIds: ['lunches'] }] },
    )
    const general = result.expenses.find(({ id }) => id === 'general')
    expect(general).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'restaurants_takeaway' })
    expect(expensePlanningAnnualAmount([general])).toBe(400)
    expect(expensePlanningAnnualAmount(db.expenses())).toBe(1000)
  })

  it('rejects a category residual as a subcategory breakdown source', async () => {
    const db = fixture([
      item('original', 168, { entryMode: 'detailed', itemName: 'food', isUnclassified: true, unclassifiedLevel: 'category' }),
    ])
    await expect(db.configure(
      [...db.expenses(), { ...known(10, { subcategoryId: 'coffee_snacks', itemName: 'Snacks' }), clientId: 'snacks' }],
      { subcategoryBreakdowns: [{ sourceId: 'original', clientIds: ['snacks'] }] },
    )).rejects.toThrow('Subcategory breakdown requires an editable Unclassified expense')
  })

  it('onboards the Other category with the same Unclassified identifier as every category', async () => {
    const db = fixture([], { setup: false })
    const result = await db.mutate('setupExpenses', { categoryIds: ['other', 'food'] })
    expect(result.expenses.map(({ categoryId, subcategoryId }) => [categoryId, subcategoryId]).sort()).toEqual([
      ['food', 'food_unclassified'], ['other', 'other_unclassified'],
    ])
    await db.mutate('configureExpenseTracking', { subcategoryId: 'other_unclassified', enabled: true })
    expect(db.preferences().enabledSubcategories).toEqual(['other_unclassified'])
  })

  it('classifies onboarding and Add category estimates with their category default', async () => {
    const onboarding = fixture([], { setup: false })
    const created = await onboarding.mutate('setupExpenses', { categoryIds: ['housing', 'leisure'] })
    expect(Object.fromEntries(created.expenses.map(({ categoryId, necessity }) => [categoryId, necessity])))
      .toEqual({ housing: 'essential', leisure: 'lifestyle' })

    const db = fixture([item()])
    const added = await db.mutate('addExpenseCategory', { categoryIds: ['travel', 'utilities'] })
    expect(added.expenses.filter(({ categoryId }) => categoryId !== 'food').map(({ necessity }) => necessity))
      .toEqual(['lifestyle', 'essential'])
  })

  it('classifies new configured items with their subcategory default and keeps a chosen one', async () => {
    const db = withResidual()
    const result = await db.configure([
      ...db.expenses(),
      { ...known(10, { necessity: undefined }), clientId: 'default' },
      { ...known(10, { subcategoryId: 'coffee_snacks', itemName: 'Coffee', necessity: 'essential' }), clientId: 'chosen' },
    ])
    expect(result.expenses.find(({ itemName }) => itemName === 'Restaurants').necessity).toBe('lifestyle')
    expect(result.expenses.find(({ itemName }) => itemName === 'Coffee').necessity).toBe('essential')
  })

  it('keeps the original classification on category and subcategory residuals', async () => {
    const db = fixture([item('original', 450, { necessity: 'lifestyle' })])
    await db.configure(
      [db.expenses()[0], { ...known(120, { itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', necessity: undefined }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(db.expenses().find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, necessity: 'lifestyle' })

    const legacy = fixture([item('original', 450, { necessity: null })])
    await legacy.configure(
      [legacy.expenses()[0], { ...known(120, { itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory' }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(legacy.expenses().find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, necessity: null })
  })

  it('classifies edited history but neither backfills untouched items nor overwrites a choice', async () => {
    const db = fixture([
      item('untouched', 100, { entryMode: 'detailed', subcategoryId: 'groceries', itemName: 'Market', necessity: null }),
      item('edited', 100, { entryMode: 'detailed', subcategoryId: 'coffee_snacks', itemName: 'Coffee', necessity: null }),
      item('chosen', 100, { entryMode: 'detailed', subcategoryId: 'groceries', itemName: 'Treats', necessity: 'lifestyle' }),
    ])
    const [untouched, edited, chosen] = ['untouched', 'edited', 'chosen'].map((id) => db.expenses().find((expense) => expense.id === id))
    await db.configure([
      untouched,
      { ...edited, estimate: { amount: 120, frequency: 'monthly' }, monthlyAmounts: buildMonthlyExpenseSchedule({ amount: 120, frequency: 'monthly' }) },
      { ...chosen, necessity: null, notes: 'Changed' },
    ])
    const necessityOf = (id) => db.expenses().find((expense) => expense.id === id).necessity
    expect(necessityOf('untouched')).toBeNull()
    expect(necessityOf('edited')).toBe('lifestyle')
    expect(necessityOf('chosen')).toBe('lifestyle')
  })

  it('classifies breakdown items by subcategory, not by their source', async () => {
    const db = fixture([item('original', 450, { necessity: 'lifestyle' })])
    await db.breakdown([known(100, { subcategoryId: 'groceries', itemName: 'Market', necessity: undefined })])
    expect(db.expenses().find(({ itemName }) => itemName === 'Market').necessity).toBe('essential')
    expect(db.expenses().find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, necessity: 'lifestyle' })
  })

  it('makes Essential plus Lifestyle equal Cost of Life for a fully classified plan', async () => {
    const db = fixture([], { setup: false })
    await db.mutate('setupExpenses', { categoryIds: ['food'] })
    const sharedOwnership = { mode: 'shared', shares: [{ memberId: 'member-a', percentage: 70 }, { memberId: 'member-b', percentage: 30 }] }
    await db.configure([
      ...db.expenses(),
      { ...known(300, { subcategoryId: 'groceries', itemName: 'Market', necessity: undefined, ownership: sharedOwnership }), clientId: 'market' },
      { ...known(80, { necessity: undefined }), clientId: 'restaurants' },
    ], { categoryBreakdownSourceId: db.expenses()[0].id })
    for (const memberId of ['all', 'member-a', 'member-b']) {
      const expenses = db.expenses()
      const byNecessity = (necessity) => expensePlanningAnnualAmount(expenses.filter((expense) => expense.necessity === necessity), memberId)
      expect(byNecessity('essential') + byNecessity('lifestyle')).toBeCloseTo(expensePlanningAnnualAmount(expenses, memberId), 2)
      const year = db.year()
      expect(
        financialYearExpenseNecessityValue(year, 'essential', memberId) + financialYearExpenseNecessityValue(year, 'lifestyle', memberId),
      ).toBeCloseTo(financialYearFlowValue(year, 'expenses', memberId), 2)
    }
  })

  describe('breakdown against the open month Tracker reconciliation', () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const entry = { id: 'entry', itemId: 'original', amount: 450, ownership, date: new Date('2026-07-01') }
    const trackingMonth = (decision, entries = [entry]) => ({
      schemaVersion: 2, entries, reconciliation: decision ? { original: { decision } } : {},
    })
    const food = () => fixture([item('original', 600)])
    const attempts = (db) => ({
      breakdown: () => db.breakdown([known(200)]),
      category: () => db.configure([item('original', 600), { ...known(200), clientId: 'new' }], { categoryBreakdownSourceId: 'original' }),
    })

    it.each([['tracked'], ['combined']])('rejects every breakdown route of a source reconciled as %s without writing', async (decision) => {
      const db = food()
      db.putTracking(trackingMonth(decision))
      const before = structuredClone(db.year())
      for (const run of Object.values(attempts(db))) {
        await expect(run()).rejects.toThrow('breakdown-blocked-by-tracking')
      }
      expect(db.commits).toHaveLength(0)
      expect(db.year()).toEqual(before)
      expect(db.expenses()).toHaveLength(1)
    })

    it('rejects an explicit tracked zero without records', async () => {
      const db = food()
      db.putTracking(trackingMonth('tracked', []))
      await expect(db.breakdown([known(200)])).rejects.toThrow('breakdown-blocked-by-tracking')
      expect(db.commits).toHaveLength(0)
    })

    it('rejects the subcategory and Continue breakdown of a tracked residual', async () => {
      const db = fixture([
        item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', ...yearly(600) }),
      ])
      db.putTracking({ schemaVersion: 2, entries: [], reconciliation: { general: { decision: 'combined' } } })
      await expect(db.configure(
        [...db.expenses(), { ...known(0, { itemName: 'Delivery', ...yearly(400) }), clientId: 'delivery' }],
        { subcategoryBreakdowns: [{ sourceId: 'general', clientIds: ['delivery'] }] },
      )).rejects.toThrow('breakdown-blocked-by-tracking')
      expect(db.commits).toHaveLength(0)

      const residual = fixture([item('original', 0, { entryMode: 'detailed', isUnclassified: true, unclassifiedLevel: 'category', ...yearly(600) })])
      residual.putTracking(trackingMonth('tracked'))
      await expect(residual.breakdown([known(0, yearly(100))])).rejects.toThrow('breakdown-blocked-by-tracking')
      expect(residual.commits).toHaveLength(0)
    })

    it('does not block ordinary saves of a tracked item that is not a breakdown source', async () => {
      const db = food()
      db.putTracking(trackingMonth('tracked'))
      await db.configure([item('original', 500)])
      expect(db.expenses()[0].estimate.amount).toBe(500)
    })

    it.each([
      ['model with records', trackingMonth('model')],
      ['no decision with records', trackingMonth(null)],
      ['model without records', trackingMonth('model', [])],
      ['Tracker without a document', null],
    ])('allows a breakdown with %s', async (_label, tracking) => {
      const db = food()
      if (tracking) db.putTracking(tracking)
      await db.breakdown([known(200)])
      expect(db.expenses()).toHaveLength(2)
    })

    it('ignores records and decisions of other months', async () => {
      const db = food()
      db.putTracking({ schemaVersion: 2, entries: [entry], reconciliation: { original: { decision: 'tracked' } } })
      db.moveTrackingTo('2026-06')
      await db.breakdown([known(200)])
      expect(db.expenses()).toHaveLength(2)
    })

    it('reproduces Food 600: blocked while tracked, then keeps 600 and the records after switching to Planned', async () => {
      const db = food()
      db.putTracking(trackingMonth('tracked'))
      await expect(db.breakdown([known(200)])).rejects.toThrow('breakdown-blocked-by-tracking')
      const monthlyBefore = db.expenses().reduce((sum, { monthlyAmounts }) => sum + monthlyAmounts.july, 0)
      expect(monthlyBefore).toBe(600)

      const planned = trackingMonth('model')
      db.putTracking(planned)
      const closed = structuredClone(db.year().months['06'])
      await db.breakdown([known(200, { itemName: 'Restaurants' })])

      const items = db.expenses()
      expect(items.reduce((sum, { monthlyAmounts }) => sum + monthlyAmounts.july, 0)).toBe(600)
      expect(items.find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'category' })
      expect(db.getTracking()).toEqual(planned)
      expect(db.year().months['06']).toEqual(closed)
    })

    it('rejects when Tracker changed to tracked between the user check and the transaction', async () => {
      const db = food()
      db.putTracking(trackingMonth('model'))
      const request = db.breakdown([known(200)])
      db.putTracking(trackingMonth('tracked'))
      await expect(request).rejects.toThrow('breakdown-blocked-by-tracking')
      expect(db.commits).toHaveLength(0)
      expect(db.expenses()).toHaveLength(1)
    })
  })

  describe('category structure after archive, restore and re-add', () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const hiddenResidual = (id = 'residual') =>
      item(id, 0, { entryMode: 'detailed', isUnclassified: true, unclassifiedLevel: 'category', itemName: 'Unclassified' })

    it('rejects restoring a simple total next to a re-added one without writing', async () => {
      const db = fixture([item('original', 600)])
      await db.mutate('archiveExpense', null, 'original')
      const unarchivedFood = db.expenses().find(({ id }) => id === 'original')
      expect(unarchivedFood.archived).toBe(true)
      await db.mutate('addExpenseCategory', { categoryIds: ['food'] })
      const before = structuredClone(db.expenses())
      const commits = db.commits.length
      await expect(db.mutate('restoreExpense', null, 'original')).rejects.toThrow('already contains an active expense structure')
      expect(db.commits).toHaveLength(commits)
      expect(db.expenses()).toEqual(before)
    })

    it('restores without conflict keeping the ID at zero', async () => {
      const db = fixture([item('original', 600)])
      await db.mutate('archiveExpense', null, 'original')
      await db.mutate('restoreExpense', null, 'original')
      const restored = db.expenses().find(({ id }) => id === 'original')
      expect(restored.archived).toBeUndefined()
      expect(restored.estimate.amount).toBe(0)
    })

    it('shows a hidden zero residual again on re-add instead of creating another item', async () => {
      const db = fixture([hiddenResidual()])
      expect(isEmptyUnclassified(db.expenses()[0])).toBe(true)
      await db.mutate('addExpenseCategory', { categoryIds: ['food'] })
      expect(db.expenses()).toHaveLength(1)
      expect(db.expenses()[0]).toMatchObject({ id: 'residual', isUnclassified: true, plannedAtZero: true })
      expect(isEmptyUnclassified(db.expenses()[0])).toBe(false)
    })

    it('counts zero residuals when rejecting duplicate subcategory Unclassified', async () => {
      const zero = item('zero', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory' })
      const db = fixture([zero, item('a', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Delivery', ...yearly(100) })])
      const duplicate = { ...known(0, { itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'subcategory' }), clientId: 'duplicate' }
      await expect(db.configure([...db.expenses(), duplicate])).rejects.toThrow()
      expect(db.commits).toHaveLength(0)
    })

    it('rejects a restore that would put a simple total beside detailed items', async () => {
      const db = fixture([item('original', 600), item('detail', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Delivery', ...yearly(100) })])
      db.putItem(item('original', 0, { archived: true }))
      await expect(db.mutate('restoreExpense', null, 'original')).rejects.toThrow('already contains an active expense structure')
      expect(db.commits).toHaveLength(0)
    })
  })

  it('rejects a stale category configuration without partial writes', async () => {
    const db = fixture([item()])
    const expected = db.expected()
    db.putItem(item('original', 600))

    await expect(
      db.mutate('saveExpenseCategoryConfiguration', {
        categoryId: 'food',
        expected,
        items: [item('original', 250)],
      }),
    ).rejects.toThrow('stale-preview')
    expect(db.commits).toHaveLength(0)
    expect(db.expenses()[0].estimate.amount).toBe(600)
  })

  it('does not partially enable or create when tracking, a breakdown or onboarding is invalid', async () => {
    const db = fixture([item()])
    await expect(db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true })).rejects.toThrow('eligible expense')
    await expect(db.mutate('breakdownExpense', { expected: db.expected(), items: [{ ...known(), subcategoryId: 'food_unclassified' }] }, 'original')).rejects.toThrow('Unclassified')
    expect(db.commits).toHaveLength(0)
    expect(db.preferences()).toBeUndefined()
    const empty = fixture([], { setup: false })
    await expect(empty.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true })).rejects.toThrow('onboarding')
    expect(empty.commits).toHaveLength(0)
  })

  it('creates only supplied categories, including explicit zero, atomically with configuration and projection', async () => {
    const db = fixture([], { setup: false })
    const result = await db.mutate('setupExpenses', { categoryIds: ['food', 'housing'] })
    expect(result.expenses).toHaveLength(2)
    expect(result.config.setupCompleted).toBe(true)
    expect(result.config.categories.utilities).toBeUndefined()
    expect(result.expenses.find((expense) => expense.categoryId === 'housing')).toMatchObject({ estimate: { amount: 0 } })
    expect(db.commits).toHaveLength(1)
    expect(db.commits[0]).toHaveLength(4)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(0)
  })

  it.each([[], ['invalid'], ['food', 'food']])('does not complete an empty or invalid onboarding: %j', async (categoryIds) => {
    const db = fixture([], { setup: false })
    await expect(db.mutate('setupExpenses', { categoryIds })).rejects.toThrow()
    expect(db.commits).toHaveLength(0)
    expect(db.config().setupCompleted).toBe(false)
  })

  it('prevents repeated onboarding and duplicate categories; adding a category preserves the existing plan', async () => {
    const db = fixture([item()])
    await expect(db.mutate('setupExpenses', { categoryIds: ['housing'] })).rejects.toThrow('already')
    await expect(db.mutate('addExpenseCategory', { categoryIds: ['food'] })).rejects.toThrow('already')
    await db.mutate('addExpenseCategory', { categoryIds: ['housing'] })
    expect(db.expenses().find((expense) => expense.id === 'original')).toEqual(item())
  })

  it('breaks down partially then continues, keeping identity, notes, properties, ownership and ordinary Other', async () => {
    const source = item('original', 450, { ownership: shared })
    const ordinary = item('ordinary', 25, { entryMode: 'detailed' })
    // A residual may coexist with ordinary Other; simple categories start alone.
    const db = fixture([source])
    const result = await db.breakdown([known(120, { ownership: shared })])
    const residual = result.expenses.find((expense) => expense.id === 'original')
    expect(residual).toMatchObject({ notes: source.notes, ownership: shared, necessity: 'essential', variability: 'variable', recurrence: 'recurring', estimate: { amount: 330 }, monthlyAmounts: { july: 330 }, isUnclassified: true, subcategoryId: 'food_unclassified' })
    db.putItem(ordinary)
    const second = await db.breakdown([known(250)], 'original')
    expect(second.expenses.find((expense) => expense.id === 'original').monthlyAmounts.july).toBe(80)
    expect(second.expenses.find((expense) => expense.id === 'ordinary')).toMatchObject(ordinary)
    expect(second.preview.annual.delta).toBe(0)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(475)
  })

  it('keeps exact custom schedules and prior snapshots after breakdown, archive and a later ordinary edit', async () => {
    const source = item('original', 450, { ownership: shared, monthlyAmounts: { ...item().monthlyAmounts, july: 200, august: 900 } })
    const db = fixture([source])
    const before = db.year()
    const result = await db.breakdown([known(250, { ownership: shared })])
    expect(result.preview.remaining).toMatchObject({ january: 200, july: 0, august: 650 })
    expect(result.preview.delta.july).toBe(50)
    expect(result.preview.annual.delta).toBe(50)
    expect(financialYearMonthValue(db.year(), '08', 'expenses', 'member-a')).toBe(540)
    expect(financialYearMonthValue(db.year(), '08', 'expenses', 'member-b')).toBe(360)
    const created = result.expenses.find((expense) => expense.id !== 'original')
    await db.mutate('archiveExpense', null, created.id)
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    await mutateFinancialModel(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'update', itemId: 'original', item: { ...db.expenses().find((expense) => expense.id === 'original'), notes: 'Changed later' } })
    for (const month of ['01', '02', '03', '04', '05', '06']) expect(db.year().months[month].expenses).toEqual(before.months[month].expenses)
  })

  it('retains the document and notes when the remaining estimate is exhausted', async () => {
    const db = fixture([item()])
    await db.breakdown([known(500)])
    const residual = db.expenses().find((expense) => expense.id === 'original')
    expect(isEmptyUnclassified(residual)).toBe(true)
    expect(residual.notes).toBe('Keep my notes')
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(500)
  })

  it('rejects stale source, configuration or sibling previews without writing', async () => {
    const db = fixture([item()])
    const expected = db.expected()
    db.putItem(item('original', 600))
    await expect(db.mutate('breakdownExpense', { expected, items: [known()] }, 'original')).rejects.toThrow('stale-preview')
    expect(db.commits).toHaveLength(0)
    const expected2 = db.expected()
    db.putItem(item('sibling', 5, { entryMode: 'detailed' }))
    await expect(db.mutate('breakdownExpense', { expected: expected2, items: [known()] }, 'original')).rejects.toThrow('stale-preview')
    const expected3 = db.expected()
    db.putConfig({ ...db.config(), categories: { food: { enabled: false } } })
    await expect(db.mutate('breakdownExpense', { expected: expected3, items: [known()] }, 'original')).rejects.toThrow()
    expect(db.commits).toHaveLength(0)
  })

  it('archives and restores at zero, preserving entries and decisions', async () => {
    const source = item('original', 450, { entryMode: 'detailed' })
    const db = fixture([source])
    const tracking = { schemaVersion: 2, entries: [{ id: 'entry', itemId: 'original', amount: 100, ownership, date: new Date('2026-07-01') }], reconciliation: { original: { decision: 'tracked' } } }
    db.putTracking(tracking)
    await db.mutate('archiveExpense', null, 'original')
    expect(db.expenses()[0]).toMatchObject({ archived: true, estimate: { amount: 0 }, monthlyAmounts: { july: 0 } })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(100)
    await db.mutate('restoreExpense', null, 'original')
    expect(db.expenses()[0].archived).toBeUndefined()
    expect(db.expenses()[0].estimate.amount).toBe(0)
    expect(db.getTracking()).toEqual(tracking)
    await expect(mutateFinancialModel(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'delete', itemId: 'original' })).rejects.toThrow('history')
  })

  describe('Unclassified contract', () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const violations = (db) => contractViolations(db.expenses().map(({ id, ...data }) => ({ id, data })))

    it('keeps the level of category and subcategory Unclassified through breakdowns', async () => {
      const category = fixture([item('original', 168)])
      await category.breakdown([known(25)])
      expect(category.expenses().find(({ id }) => id === 'original')).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'category', subcategoryId: 'food_unclassified' })
      for (const expense of category.expenses().filter(({ id }) => id !== 'original')) {
        expect(expense).not.toHaveProperty('unclassifiedLevel')
        expect(expense).not.toHaveProperty('isUnclassified')
      }
      expect(violations(category)).toEqual([])

      const sub = fixture([item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', ...yearly(1000) })])
      await sub.configure(
        [...sub.expenses(), { ...known(0, { itemName: 'Delivery', ...yearly(400) }), clientId: 'delivery' }],
        { subcategoryBreakdowns: [{ sourceId: 'general', clientIds: ['delivery'] }] },
      )
      expect(sub.expenses().find(({ id }) => id === 'general')).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'subcategory' })
      expect(violations(sub)).toEqual([])
    })

    it('keeps the level when a subcategory Unclassified is archived and restored', async () => {
      const db = fixture([
        item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'restaurants_takeaway', isUnclassified: true, unclassifiedLevel: 'subcategory', ...yearly(600) }),
      ])
      await db.mutate('archiveExpense', null, 'general')
      await db.mutate('restoreExpense', null, 'general')
      expect(db.expenses()[0]).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'subcategory' })
      expect(violations(db)).toEqual([])
    })

    it('rejects non-canonical Unclassified documents instead of defaulting them', async () => {
      const levelless = fixture([item('original', 100, { entryMode: 'detailed', isUnclassified: true })])
      await expect(levelless.configure(levelless.expenses())).rejects.toThrow('Unclassified without level')

      const base = fixture([item('original', 100, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Lunch' })])
      const edit = (changes) => base.configure(base.expenses().map((expense) => ({ ...expense, ...changes })))
      await expect(edit({ unclassifiedLevel: 'category' })).rejects.toThrow('unclassifiedLevel without isUnclassified')
      await expect(edit({ isUnclassified: true, unclassifiedLevel: 'category' })).rejects.toThrow('category Unclassified outside')
      await expect(edit({ isUnclassified: true, unclassifiedLevel: 'other' })).rejects.toThrow('Unclassified without level')
      await expect(edit({ isUnclassified: true, unclassifiedLevel: 'subcategory', subcategoryId: 'food_unclassified' })).rejects.toThrow('subcategory Unclassified inside')
      expect(base.commits).toHaveLength(0)
    })
  })

  it.each(['archiveExpense', 'restoreExpense', 'breakdownExpense'])('rejects linked mortgages for %s', async (operation) => {
    const db = fixture([item('original', 450, { liabilityId: 'mortgage', entryMode: 'detailed', subcategoryId: 'mortgage_rent', categoryId: 'housing' })])
    await expect(db.mutate(operation, { expected: db.expected(), items: [known()] }, 'original')).rejects.toThrow('mortgage')
    expect(db.commits).toHaveLength(0)
  })

  it('does not redistribute an estimate when adding an ordinary item and blocks implicit conversion', async () => {
    const db = fixture([item('general', 100, { entryMode: 'detailed', itemName: 'Lunch' })])
    await mutateFinancialModel(db.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'create', item: known(20) })
    expect(db.expenses().find((expense) => expense.id === 'general').estimate.amount).toBe(100)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(120)
    const simple = fixture([item()])
    await expect(mutateFinancialModel(simple.firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'create', item: known() })).rejects.toThrow('Break down')
  })

  it.each(['outsider', 'demo'])('rejects unauthorized planning: %s', async (kind) => {
    const db = fixture([], { setup: false })
    await expect(mutateFinancialModel(db.firestore, { workspaceId: kind === 'demo' ? 'worthward_demo' : 'workspace-a', userId: kind === 'outsider' ? 'outsider' : 'member-a', section: 'expenses', operation: 'setupExpenses', planning: { categoryIds: ['food'] } })).rejects.toThrow()
    expect(db.commits).toHaveLength(0)
  })
})

describe('expense planning reads', () => {
  const restaurant = {
    id: 'dining',
    categoryId: 'food',
    subcategoryId: 'restaurants_takeaway',
    itemName: 'Dining',
    notes: '',
    entryMode: 'detailed',
    estimate: { amount: 50, frequency: 'monthly' },
    monthlyAmounts: buildMonthlyExpenseSchedule({ amount: 50, frequency: 'monthly' }),
    variability: 'variable',
    recurrence: 'recurring',
    necessity: 'lifestyle',
    ownership: { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] },
  }

  it('counts the other sections only when an operation adds expenses', async () => {
    const adding = fixture([restaurant])
    await adding.mutate('addExpenseCategory', { categoryIds: ['housing'] })
    expect(adding.reads.filter((path) => path.startsWith('count'))).toEqual([
      'count modelAssets',
      'count modelLiabilities',
      'count modelIncome',
    ])

    const editing = fixture([restaurant])
    await editing.mutate('archiveExpense', null, 'dining')
    expect(editing.reads.filter((path) => path.startsWith('count'))).toEqual([])
  })

  it('does not add expenses to a full Free workspace', async () => {
    const db = fixture([restaurant], { counts: { modelAssets: 99 } })
    await expect(
      db.mutate('addExpenseCategory', { categoryIds: ['housing'] }),
    ).rejects.toMatchObject({ details: { reason: 'model-item-limit' } })
    expect(db.commits).toEqual([])
  })

  it('switches tracking without reading the year, the Tracker or the liabilities', async () => {
    const db = fixture([restaurant])
    const planning = { subcategoryId: 'restaurants_takeaway', enabled: true }

    await expect(db.mutate('configureExpenseTracking', planning)).resolves.toEqual({
      enabledSubcategories: ['restaurants_takeaway'],
    })
    expect(db.reads).toEqual([
      'workspace',
      'modelConfig/expenses',
      'modelConfig/expenseTracking',
      'modelExpenses',
    ])
  })

  it('reads the Tracker records of the open month only', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-15T12:00:00Z'))
    try {
      const db = fixture([restaurant])
      await db.mutate('archiveExpense', null, 'dining')
      expect(db.reads.filter((path) => path.startsWith('expenseTracking'))).toEqual([
        'expenseTracking/2026-07',
      ])
    } finally {
      vi.useRealTimers()
    }
  })
})

function fixture(initialItems, { setup = true, counts = {} } = {}) {
  const root = 'workspaces/workspace-a'
  const records = new Map()
  const commits = []
  const reads = []
  let generated = 0
  const config = { schemaVersion: 1, setupCompleted: setup, categories: setup ? Object.fromEntries([...new Set(initialItems.map((expense) => expense.categoryId))].map((id) => [id, { enabled: true }])) : {} }
  records.set(root, { memberIds: ['member-a', 'member-b'], entitlement: { tier: 'free' } })
  records.set(`${root}/modelConfig/expenses`, config)
  initialItems.forEach(({ id, ...data }) => records.set(`${root}/modelExpenses/${id}`, data))
  records.set(`${root}/financialYears/2026`, buildFinancialYearFixture({}, { year: 2026, config: { expenses: config }, expenses: initialItems, sections: ['expenses'] }))
  function ref(path, collection = false) { return { path, id: path.split('/').at(-1), collection: (name) => ref(`${path}/${name}`, true), doc: (id = `generated-${++generated}`) => ref(`${path}/${id}`), where() { return this }, count() { return { path, isCount: true } }, isCollection: collection } }
  const firestore = { collection: (name) => ref(name, true), async runTransaction(callback) {
    const pending = []
    const result = await callback({
      async get(reference) {
        if (reference.isCount) {
          reads.push(`count ${reference.path.slice(root.length + 1)}`)
          return { data: () => ({ count: counts[reference.path.slice(root.length + 1)] || 0 }) }
        }
        reads.push(reference.path.slice(root.length + 1) || 'workspace')
        if (reference.isCollection) return { docs: [...records].filter(([path]) => path.startsWith(reference.path + '/') && !path.slice(reference.path.length + 1).includes('/')).map(([path, data]) => ({ id: path.split('/').at(-1), ref: ref(path), data: () => data })) }
        return { exists: records.has(reference.path), data: () => records.get(reference.path) }
      },
      set(reference, data) { pending.push({ path: reference.path, data }) },
      delete(reference) { pending.push({ path: reference.path, deleted: true }) },
    })
    for (const write of pending) { if (write.deleted) records.delete(write.path); else records.set(write.path, write.data) }
    commits.push(pending)
    return result
  } }
  const api = {
    firestore, commits, reads,
    year: () => records.get(`${root}/financialYears/2026`),
    config: () => records.get(`${root}/modelConfig/expenses`),
    expenses: () => [...records].filter(([path]) => path.startsWith(`${root}/modelExpenses/`)).map(([path, data]) => ({ id: path.split('/').at(-1), ...data })),
    dropYear: () => records.delete(`${root}/financialYears/2026`),
    putItem: ({ id, ...data }) => records.set(`${root}/modelExpenses/${id}`, data),
    putConfig: (data) => records.set(`${root}/modelConfig/expenses`, data),
    putTracking: (data) => records.set(`${root}/expenseTracking/2026-07`, data),
    moveTrackingTo: (period) => { const data = records.get(`${root}/expenseTracking/2026-07`); records.delete(`${root}/expenseTracking/2026-07`); records.set(`${root}/expenseTracking/${period}`, data) },
    getTracking: () => records.get(`${root}/expenseTracking/2026-07`),
    preferences: () => records.get(`${root}/modelConfig/expenseTracking`),
    mutate: (operation, planning, itemId) => mutateFinancialModel(firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation, planning, itemId }),
    expected: () => categoryPreviewState(api.expenses().filter((expense) => expense.categoryId === 'food'), api.config()),
    breakdown: (items, id = 'original') => api.mutate('breakdownExpense', { expected: api.expected(), items }, id),
    configure: (items, planning = {}) =>
      api.mutate('saveExpenseCategoryConfiguration', {
        categoryId: 'food',
        expected: api.expected(),
        items,
        ...planning,
      }),
  }
  return api
}
