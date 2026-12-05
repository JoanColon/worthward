import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mutateFinancialModel, financialModelMutationInput } from '../../functions/features/financial-model/service.js'
import { financialYearExpenseNecessityValue, financialYearFlowValue, financialYearMonthValue } from '../../functions/shared/positions/annual-projection.js'
import { updateFinancialYearProjection } from '../../functions/features/financial-years/projection.js'
import { expensePlanningAnnualAmount, expensePlanningPreviewState, isExhaustedRemainingEstimate } from '../../functions/shared/expenses/planning.js'
import { buildAnnualExpenseSchedule, buildMonthlyExpenseSchedule } from '../../functions/shared/expenses/calculations.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const shared = { mode: 'shared', shares: [{ memberId: 'member-a', percentage: 60 }, { memberId: 'member-b', percentage: 40 }] }
const item = (id = 'original', amount = 450, extra = {}) => ({
  id, categoryId: 'food', subcategoryId: 'food_other', itemName: 'Food', notes: 'Keep my notes',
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

  it('creates General at zero and enables a missing category atomically', async () => {
    const db = fixture([])
    const result = await db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true, item: known(0) })
    expect(result.expenses).toHaveLength(1)
    expect(result.expenses[0]).toMatchObject({ itemName: 'General', entryMode: 'detailed', estimate: { amount: 0 } })
    expect(result.expenses[0]).not.toHaveProperty('estimateStatus')
    expect(db.preferences().enabledSubcategories).toEqual(['restaurants_takeaway'])
    expect(db.config().categories.food.enabled).toBe(true)
    expect(db.year().months['07'].expenses.categories.food.subcategories.restaurants_takeaway.items[result.expenses[0].id]).not.toHaveProperty('estimateStatus')
    expect(db.commits).toHaveLength(1)
    expect(db.commits[0]).toHaveLength(4)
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

  it('breaks down and activates together, preserving previous months', async () => {
    const db = fixture([item()])
    const before = db.year()
    await db.mutate('breakdownExpense', { expected: db.expected(), items: [known()], enableSubcategoryId: 'restaurants_takeaway' }, 'original')
    expect(db.preferences().enabledSubcategories).toEqual(['restaurants_takeaway'])
    expect(db.expenses().find(({ id }) => id === 'original').monthlyAmounts.july).toBe(330)
    expect(db.year().months['06']).toEqual(before.months['06'])
    expect(db.commits).toHaveLength(1)
  })

  it('creates an independent subcategory without redistributing the existing residual', async () => {
    const source = item('original', 330, { entryMode: 'detailed', isRemainingEstimate: true })
    const db = fixture([source])
    await db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true, item: known(120) })
    expect(db.expenses().find(({ id }) => id === 'original')).toEqual(source)
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(450)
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
      [item(), { ...known(120, { itemName: 'General' }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(categoryResult.expenses.find(({ id }) => id === 'original')).toMatchObject({
      isRemainingEstimate: true,
      remainingEstimateLevel: 'category',
      subcategoryId: 'food_other',
      estimate: { amount: 330 },
    })

    const general = categoryResult.expenses.find(
      ({ subcategoryId, isRemainingEstimate }) =>
        subcategoryId === 'restaurants_takeaway' && !isRemainingEstimate,
    )
    const subcategoryResult = await db.configure(
      [
        ...db.expenses(),
        { ...known(50, { itemName: 'Lunches' }), clientId: 'lunches' },
      ],
      { subcategoryBreakdowns: [{ sourceId: general.id, clientIds: ['lunches'] }] },
    )
    expect(subcategoryResult.expenses.find(({ id }) => id === general.id)).toMatchObject({
      isRemainingEstimate: true,
      remainingEstimateLevel: 'subcategory',
      subcategoryId: 'restaurants_takeaway',
      estimate: { amount: 70 },
    })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(450)
  })

  it('creates an item directly from a zero category without persisting an intermediate General', async () => {
    const db = fixture([item('original', 0)])
    const result = await db.configure(
      [
        item('original', 0),
        { ...known(100, { itemName: 'Lunches' }), clientId: 'lunches' },
      ],
      { categoryBreakdownSourceId: 'original' },
    )

    expect(result.expenses.some(({ itemName }) => itemName === 'General')).toBe(false)
    expect(result.expenses.find(({ id }) => id === 'original')).toMatchObject({
      isRemainingEstimate: true,
      remainingEstimateLevel: 'category',
      estimate: { amount: 0 },
    })
    expect(financialYearMonthValue(db.year(), '07', 'expenses')).toBe(100)
  })

  // 7,200/year with a 2,016/year category residual, spread evenly (600 and 168 per month).
  const withResidual = () => fixture([
    item('original', 168, { entryMode: 'detailed', isRemainingEstimate: true, remainingEstimateLevel: 'category' }),
    item('groceries', 432, { entryMode: 'detailed', subcategoryId: 'groceries', itemName: 'General' }),
  ])
  const annual = (db) => expensePlanningAnnualAmount(db.expenses())
  const residual = (db) => expensePlanningAnnualAmount(db.expenses().filter(({ id }) => id === 'original'))

  it('adds a subcategory on top of the plan without consuming the residual', async () => {
    const db = withResidual()
    await db.configure([...db.expenses(), { ...known(25, { itemName: 'General' }), clientId: 'new' }])
    expect(annual(db)).toBe(7500)
    expect(residual(db)).toBe(2016)
    expect(db.commits).toHaveLength(1)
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
      item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'General', ...yearly(1000) }),
    ])
    const result = await db.configure(
      [...db.expenses(), { ...known(0, { itemName: 'Delivery', ...yearly(400) }), clientId: 'delivery' }],
      { subcategoryBreakdowns: [{ sourceId: 'general', clientIds: ['delivery'] }] },
    )
    const general = result.expenses.find(({ id }) => id === 'general')
    expect(general).toMatchObject({ isRemainingEstimate: true, remainingEstimateLevel: 'subcategory', subcategoryId: 'restaurants_takeaway' })
    expect(expensePlanningAnnualAmount([general])).toBe(600)
    expect(expensePlanningAnnualAmount(db.expenses())).toBe(1000)
    expect(db.commits).toHaveLength(1)
  })

  it('continues a subcategory residual breakdown without moving it to Other', async () => {
    const yearly = (amount) => ({ estimate: { amount, frequency: 'yearly' }, monthlyAmounts: buildAnnualExpenseSchedule(amount) })
    const db = fixture([
      item('general', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'General', isRemainingEstimate: true, remainingEstimateLevel: 'subcategory', ...yearly(600) }),
      item('delivery', 0, { entryMode: 'detailed', subcategoryId: 'restaurants_takeaway', itemName: 'Delivery', ...yearly(400) }),
    ])
    const result = await db.configure(
      [...db.expenses(), { ...known(0, { itemName: 'Lunches', ...yearly(200) }), clientId: 'lunches' }],
      { subcategoryBreakdowns: [{ sourceId: 'general', clientIds: ['lunches'] }] },
    )
    const general = result.expenses.find(({ id }) => id === 'general')
    expect(general).toMatchObject({ isRemainingEstimate: true, remainingEstimateLevel: 'subcategory', subcategoryId: 'restaurants_takeaway' })
    expect(expensePlanningAnnualAmount([general])).toBe(400)
    expect(expensePlanningAnnualAmount(db.expenses())).toBe(1000)
  })

  it('rejects a category residual as a subcategory breakdown source', async () => {
    const db = fixture([
      item('original', 168, { entryMode: 'detailed', itemName: 'General', isRemainingEstimate: true, remainingEstimateLevel: 'category' }),
    ])
    await expect(db.configure(
      [...db.expenses(), { ...known(10, { subcategoryId: 'food_other', itemName: 'Snacks' }), clientId: 'snacks' }],
      { subcategoryBreakdowns: [{ sourceId: 'original', clientIds: ['snacks'] }] },
    )).rejects.toThrow('Subcategory breakdown requires an editable General expense')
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
      [db.expenses()[0], { ...known(120, { itemName: 'General', necessity: undefined }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(db.expenses().find(({ id }) => id === 'original')).toMatchObject({ isRemainingEstimate: true, necessity: 'lifestyle' })

    const legacy = fixture([item('original', 450, { necessity: null })])
    await legacy.configure(
      [legacy.expenses()[0], { ...known(120, { itemName: 'General' }), clientId: 'restaurants' }],
      { categoryBreakdownSourceId: 'original' },
    )
    expect(legacy.expenses().find(({ id }) => id === 'original')).toMatchObject({ isRemainingEstimate: true, necessity: null })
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
    expect(db.expenses().find(({ id }) => id === 'original')).toMatchObject({ isRemainingEstimate: true, necessity: 'lifestyle' })
  })

  it('classifies the General created when Tracker enables a subcategory', async () => {
    const db = fixture([item('original', 0, { entryMode: 'detailed', isRemainingEstimate: true, remainingEstimateLevel: 'category' })])
    const result = await db.mutate('configureExpenseTracking', {
      subcategoryId: 'coffee_snacks', enabled: true, item: known(0, { subcategoryId: 'coffee_snacks', necessity: null }),
    })
    expect(result.expenses.find(({ subcategoryId }) => subcategoryId === 'coffee_snacks').necessity).toBe('lifestyle')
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

  it('does not partially enable or create when a breakdown, item or onboarding is invalid', async () => {
    const db = fixture([item()])
    await expect(db.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true, item: known() })).rejects.toThrow('breakdown')
    await expect(db.mutate('breakdownExpense', { expected: db.expected(), items: [known()], enableSubcategoryId: 'groceries' }, 'original')).rejects.toThrow('selected subcategory')
    expect(db.commits).toHaveLength(0)
    expect(db.preferences()).toBeUndefined()
    const empty = fixture([], { setup: false })
    await expect(empty.mutate('configureExpenseTracking', { subcategoryId: 'restaurants_takeaway', enabled: true, item: known() })).rejects.toThrow('onboarding')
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
    expect(residual).toMatchObject({ notes: source.notes, ownership: shared, necessity: 'essential', variability: 'variable', recurrence: 'recurring', estimate: { amount: 330 }, monthlyAmounts: { july: 330 }, isRemainingEstimate: true, subcategoryId: 'food_other' })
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
    expect(isExhaustedRemainingEstimate(residual)).toBe(true)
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

  it('archives and restores at zero, preserving entries and reviews', async () => {
    const source = item('original', 450, { entryMode: 'detailed' })
    const db = fixture([source])
    const tracking = { schemaVersion: 2, entries: [{ id: 'entry', itemId: 'original', amount: 100, ownership, date: new Date('2026-07-01') }], reconciliation: { original: { decision: 'tracked', status: 'reviewed', reviewedBy: 'member-a', reviewedAt: null } } }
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

  it.each(['archiveExpense', 'restoreExpense', 'breakdownExpense'])('rejects linked mortgages for %s', async (operation) => {
    const db = fixture([item('original', 450, { liabilityId: 'mortgage', entryMode: 'detailed', subcategoryId: 'mortgage_rent', categoryId: 'housing' })])
    await expect(db.mutate(operation, { expected: db.expected(), items: [known()] }, 'original')).rejects.toThrow('mortgage')
    expect(db.commits).toHaveLength(0)
  })

  it('does not redistribute General when adding an ordinary item and blocks implicit conversion', async () => {
    const db = fixture([item('general', 100, { entryMode: 'detailed', itemName: 'General' })])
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

function fixture(initialItems, { setup = true } = {}) {
  const root = 'workspaces/workspace-a'
  const records = new Map()
  const commits = []
  let generated = 0
  const config = { schemaVersion: 1, setupCompleted: setup, categories: setup ? Object.fromEntries([...new Set(initialItems.map((expense) => expense.categoryId))].map((id) => [id, { enabled: true }])) : {} }
  records.set(root, { memberIds: ['member-a', 'member-b'], entitlement: { tier: 'free' } })
  records.set(`${root}/modelConfig/expenses`, config)
  initialItems.forEach(({ id, ...data }) => records.set(`${root}/modelExpenses/${id}`, data))
  records.set(`${root}/financialYears/2026`, updateFinancialYearProjection({}, { year: 2026, config: { expenses: config }, expenses: initialItems, sections: ['expenses'] }))
  function ref(path, collection = false) { return { path, id: path.split('/').at(-1), collection: (name) => ref(`${path}/${name}`, true), doc: (id = `generated-${++generated}`) => ref(`${path}/${id}`), where() { return this }, isCollection: collection } }
  const firestore = { collection: (name) => ref(name, true), async runTransaction(callback) {
    const pending = []
    const result = await callback({
      async get(reference) {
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
    firestore, commits,
    year: () => records.get(`${root}/financialYears/2026`),
    config: () => records.get(`${root}/modelConfig/expenses`),
    expenses: () => [...records].filter(([path]) => path.startsWith(`${root}/modelExpenses/`)).map(([path, data]) => ({ id: path.split('/').at(-1), ...data })),
    putItem: ({ id, ...data }) => records.set(`${root}/modelExpenses/${id}`, data),
    putConfig: (data) => records.set(`${root}/modelConfig/expenses`, data),
    putTracking: (data) => records.set(`${root}/expenseTracking/2026-07`, data),
    getTracking: () => records.get(`${root}/expenseTracking/2026-07`),
    preferences: () => records.get(`${root}/modelConfig/expenseTracking`),
    mutate: (operation, planning, itemId) => mutateFinancialModel(firestore, { workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation, planning, itemId }),
    expected: () => expensePlanningPreviewState(api.expenses().filter((expense) => expense.categoryId === 'food'), api.config()),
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
