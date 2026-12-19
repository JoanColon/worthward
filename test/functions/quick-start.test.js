import { describe, expect, it } from 'vitest'
import { createWorkspace } from '../../functions/features/workspaces/service.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { mutateExpenseTracking } from '../../functions/features/expense-tracking/service.js'
import { FREE_MODEL_ITEM_LIMIT } from '../../functions/shared/billing/entitlements.js'
import { getExpenseSubcategory } from '../../functions/shared/expenses/categories.js'
import {
  financialModuleSetupStatus,
  itemsAwaitValues,
} from '../../functions/shared/core/module-status.js'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import { buildQuickStartModel } from '../../functions/shared/workspaces/quick-start.js'
import { dateInFinancialTimeZone } from '../../functions/shared/core/dates.js'
import { createMemoryFirestore } from '../support/memory-firestore.js'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import en from '@/i18n/en-US'

const today = dateInFinancialTimeZone()
const month = today.slice(5, 7)
const SECTIONS = ['assets', 'liabilities', 'income', 'expenses']
const COLLECTIONS = ['modelAssets', 'modelLiabilities', 'modelIncome', 'modelExpenses']

async function create(initialization, options) {
  const db = createMemoryFirestore(options)
  const { id } = await createWorkspace(db.firestore, {
    userId: 'owner',
    name: 'Home',
    ...(initialization ? { initialization } : {}),
  })
  const root = `workspaces/${id}`
  const items = (name) => db.collection(`${root}/${name}`)
  const year = () => db.data(`${root}/financialYears/${today.slice(0, 4)}`)
  const moduleStatus = (section) => year().months[month].moduleStatus[section]
  const mutate = (input) =>
    mutateFinancialModel(db.firestore, { workspaceId: id, userId: 'owner', ...input })
  return { db, id, root, items, year, moduleStatus, mutate }
}

describe('blank workspace', () => {
  it.each([undefined, 'blank'])('writes only the workspace document (%s)', async (value) => {
    const { db, root } = await create(value)
    expect(db.paths()).toEqual([root])
  })

  it('rejects an unknown initialization without writing', async () => {
    const db = createMemoryFirestore()
    await expect(
      createWorkspace(db.firestore, { userId: 'owner', name: 'Home', initialization: 'demo' }),
    ).rejects.toMatchObject({ code: 'invalid-argument' })
    expect(db.paths()).toEqual([])
  })
})

describe('quick start workspace', () => {
  it('creates exactly the template, with zero values and taxonomy defaults', async () => {
    const { items, db, root, year } = await create('quick_start')
    expect(items('modelAssets').map((item) => [item.subcategoryId, item.entryMode])).toEqual([
      ['primary_home', 'detailed'],
      [expect.any(String), 'simple'],
    ])
    expect(items('modelAssets').map(({ categoryId }) => categoryId)).toEqual([
      'real_estate',
      'cash',
    ])
    expect(items('modelLiabilities')).toMatchObject([
      { categoryId: 'mortgage', entryMode: 'simple', balance: 0 },
    ])
    expect(items('modelIncome')).toMatchObject([
      {
        subcategoryId: 'salary',
        disposablePercentage: 100,
        calculation: { mode: 'annual_salary', annualAmount: 0, paymentsPerYear: 12 },
      },
    ])
    const expenses = items('modelExpenses')
    expect(expenses).toHaveLength(30)
    expect(new Set(expenses.map(({ categoryId }) => categoryId)).size).toBe(8)
    expect(new Set(expenses.map(({ subcategoryId }) => subcategoryId)).size).toBe(30)
    for (const expense of expenses) {
      const { defaults, nameKey } = getExpenseSubcategory(expense.subcategoryId)
      expect(expense).toMatchObject({
        itemName: en.expenses.suggestions[nameKey.split('.').at(-1)],
        entryMode: 'detailed',
        variability: defaults.variability,
        recurrence: defaults.recurrence,
        necessity: defaults.necessity,
        estimate: { amount: 0, frequency: defaults.frequency },
        liabilityId: null,
      })
      expect(Object.values(expense.monthlyAmounts)).toEqual(Array(12).fill(0))
    }
    const all = COLLECTIONS.flatMap(items)
    expect(all.length).toBeLessThanOrEqual(FREE_MODEL_ITEM_LIMIT)
    for (const item of all) {
      expect(item).toMatchObject({
        valuePending: true,
        createdBy: 'owner',
        updatedBy: 'owner',
        ownership: { mode: 'single', shares: [{ memberId: 'owner', percentage: 100 }] },
      })
      expect(item.mortgageLiabilityId ?? null).toBeNull()
    }
    expect(db.data(`${root}/modelConfig/expenseTracking`)).toMatchObject({
      schemaVersion: 2,
      enabledSubcategories: [
        'fuel_charging',
        'public_transport',
        'groceries',
        'restaurants_takeaway',
        'coffee_snacks',
        'clothes_shoes',
        'entertainment',
      ],
    })
    for (const section of SECTIONS) {
      expect(db.data(`${root}/modelConfig/${section}`).setupCompleted).toBe(true)
    }
    expect(Object.keys(year().months)).toEqual([month])
    expect(db.data(root)).toMatchObject({
      entitlement: { tier: 'free' },
      milestoneTracking: { status: 'setup' },
    })
  })

  it('leaves no partial workspace when a write fails', async () => {
    const db = createMemoryFirestore({ failOn: '/financialYears/' })
    await expect(
      createWorkspace(db.firestore, {
        userId: 'owner',
        name: 'Home',
        initialization: 'quick_start',
      }),
    ).rejects.toThrow('write failed')
    expect(db.paths()).toEqual([])
  })

  it('keeps the workspace limit of the Free plan', async () => {
    const { db } = await create('quick_start')
    const before = db.paths().length
    await expect(
      createWorkspace(db.firestore, {
        userId: 'owner',
        name: 'Second',
        initialization: 'quick_start',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(db.paths()).toHaveLength(before)
  })

  it('does not read any template zero as provided data', async () => {
    const { moduleStatus, items } = await create('quick_start')
    for (const section of SECTIONS) expect(moduleStatus(section)).toBe('empty')
    expect(itemsAwaitValues(items('modelExpenses'))).toBe(true)
    expect(
      financialModuleSetupStatus({ setupCompleted: true, enabledCategories: ['x'], total: 0 }),
    ).toBe('empty')
  })

  it('accepts an explicit zero as information', async () => {
    const workspace = await create('quick_start')
    const [mortgage] = workspace.items('modelLiabilities')
    await workspace.mutate({
      section: 'liabilities',
      operation: 'update',
      itemId: mortgage.id,
      item: mortgage,
    })
    expect(workspace.items('modelLiabilities')[0]).not.toHaveProperty('valuePending')
    expect(workspace.moduleStatus('liabilities')).toBe('ready')
    expect(workspace.moduleStatus('assets')).toBe('empty')
  })

  it('never lets a client create a placeholder', async () => {
    const workspace = await create('quick_start')
    const [salary] = workspace.items('modelIncome')
    await workspace.mutate({
      section: 'income',
      operation: 'create',
      item: { ...salary, id: undefined, itemName: 'Second salary' },
    })
    expect(workspace.items('modelIncome')[1]).not.toHaveProperty('valuePending')
    expect(workspace.moduleStatus('income')).toBe('ready')
  })

  it('keeps a newly enabled category pending while the section is untouched', async () => {
    const workspace = await create('quick_start')
    await workspace.mutate({
      section: 'assets',
      operation: 'setPositionCategories',
      categories: { other: { enabled: true } },
    })
    expect(itemsAwaitValues(workspace.items('modelAssets'))).toBe(true)
    expect(workspace.moduleStatus('assets')).toBe('empty')
  })

  it('confirms only the expenses reviewed in the category configuration', async () => {
    const workspace = await create('quick_start')
    const food = workspace.items('modelExpenses').filter((item) => item.categoryId === 'food')
    const [reviewed, ...untouched] = food
    await workspace.mutate({
      section: 'expenses',
      operation: 'saveExpenseCategoryConfiguration',
      planning: {
        categoryId: 'food',
        expected: categoryPreviewState(
          food,
          workspace.db.data(`${workspace.root}/modelConfig/expenses`),
        ),
        items: [{ ...reviewed, valuePending: undefined }, ...untouched],
        subcategoryBreakdowns: [],
      },
    })
    const saved = workspace.items('modelExpenses').filter((item) => item.categoryId === 'food')
    expect(saved.find(({ id }) => id === reviewed.id)).not.toHaveProperty('valuePending')
    expect(saved.filter((item) => item.valuePending)).toHaveLength(untouched.length)
    expect(workspace.moduleStatus('expenses')).toBe('ready')
  })

  it('records a tracked expense before any estimate exists', async () => {
    const workspace = await create('quick_start')
    const groceries = workspace
      .items('modelExpenses')
      .find((item) => item.subcategoryId === 'groceries')
    await mutateExpenseTracking(workspace.db.firestore, {
      workspaceId: workspace.id,
      userId: 'owner',
      period: today.slice(0, 7),
      operation: 'createEntry',
      entry: {
        itemId: groceries.id,
        amount: 12,
        date: today,
        note: '',
        ownership: groceries.ownership,
      },
    })
    const food = workspace.year().months[month].expenses.categories.food.subcategories.groceries
    expect(food).toMatchObject({ estimated: 0, actual: 12 })
    expect(Object.keys(food.items)).toEqual([groceries.id])
  })

  it('does not count the empty mortgage as a reached milestone', async () => {
    const { year } = await create('quick_start')
    const reached = calculateMilestoneProgress({ financialYear: year(), month }).filter(
      (milestone) => milestone.reached,
    )
    expect(reached).toEqual([])
  })

  it('assigns shared ownership to every member of the workspace', () => {
    const ownership = { mode: 'shared', shares: [] }
    const { items } = buildQuickStartModel({ ownership })
    expect(Object.values(items).flat().every((item) => item.ownership === ownership)).toBe(true)
  })
})
