import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  financialModelMutationInput,
  mutateFinancialModel,
} from '../../functions/features/financial-model/service.js'
import { calculateMortgageBalanceFromAnchor } from '../../functions/shared/liabilities/mortgage.js'
import { calculateAnniversaryRealEstateValuation } from '../../functions/shared/assets/real-estate.js'
import { madridToday } from '../../functions/features/financial-years/service.js'
const currentYear = () => madridToday().slice(0, 4)
import {
  financialYearMonthValue,
  financialYearValue,
} from '../../functions/shared/positions/annual-projection.js'

const ownership = {
  mode: 'single',
  shares: [{ memberId: 'member-a', percentage: 100 }],
}

describe('atomic financial model mutations', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())
  it('keeps January-June after a July archive and a later ordinary August edit', async () => {
    const item = (id, amount) => ({
      id, categoryId: 'housing', subcategoryId: 'home_services', itemName: id, notes: '',
      entryMode: 'detailed', estimate: { amount, frequency: 'monthly' },
      monthlyAmounts: monthlyAmounts(amount), variability: 'variable', recurrence: 'recurring', necessity: 'essential', ownership,
    })
    const first = item('first', 120)
    const other = item('other', 80)
    const original = buildFinancialYearFixture({}, { year: 2026, config: { expenses: { categories: { housing: { enabled: true } } } }, expenses: [first, other], sections: ['expenses'] })
    vi.setSystemTime(new Date('2026-07-15T12:00:00Z'))
    const july = createFirestore({ section: 'expenses', collection: 'modelExpenses', category: 'housing', items: [first, other], financialYear: original })
    const archived = await mutateFinancialModel(july.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'update', itemId: first.id,
      item: { ...first, archived: true, estimate: { amount: 0, frequency: 'monthly' }, monthlyAmounts: monthlyAmounts(0) },
    })
    const julyYear = july.writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    const august = createFirestore({ section: 'expenses', collection: 'modelExpenses', category: 'housing', items: [archived.expense, other], financialYear: julyYear })
    await mutateFinancialModel(august.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses', operation: 'update', itemId: other.id,
      item: { ...other, estimate: { amount: 90, frequency: 'monthly' }, monthlyAmounts: monthlyAmounts(90) },
    })
    const augustYear = august.writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    for (const month of ['01', '02', '03', '04', '05', '06']) {
      expect(augustYear.months[month].expenses).toEqual(original.months[month].expenses)
    }
    expect(augustYear.months['07'].expenses).toEqual(julyYear.months['07'].expenses)
    expect(financialYearMonthValue(augustYear, '08', 'expenses')).toBe(90)
  })
  it('keeps past income of an unclosed month after an ordinary income edit', async () => {
    const salary = (monthlyAmount) => ({
      id: 'salary', categoryId: 'employment', subcategoryId: 'salary', itemName: 'Salary', notes: '',
      calculation: { mode: 'annual_salary', annualAmount: monthlyAmount * 12, paymentsPerYear: 12 }, ownership,
    })
    const original = buildFinancialYearFixture({}, { year: 2026, config: { income: { categories: { employment: { enabled: true } } } }, income: [salary(2000)], sections: ['income'] })
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    const august = createFirestore({ section: 'income', collection: 'modelIncome', category: 'employment', items: [salary(2000)], financialYear: original })
    await mutateFinancialModel(august.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'update', itemId: 'salary', item: salary(3000),
    })
    const year = august.writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    expect(year.months['07'].positionStatus).toBeUndefined()
    for (const month of ['01', '07']) expect(year.months[month].income).toEqual(original.months[month].income)
    expect(financialYearMonthValue(year, '08', 'income')).toBe(3000)
  })
  it('creates the open month, and only it, when the financial year does not exist yet', async () => {
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    const { firestore, writes } = createFirestore({
      section: 'income',
      collection: 'modelIncome',
      category: 'employment',
      withoutFinancialYear: true,
    })

    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'income',
      operation: 'create',
      item: {
        categoryId: 'employment',
        subcategoryId: 'salary',
        itemName: 'Salary',
        notes: '',
        calculation: { mode: 'annual_salary', annualAmount: 24000, paymentsPerYear: 12 },
        ownership,
      },
    })

    const year = writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    expect(Object.keys(year.months)).toEqual(['08'])
    expect(financialYearMonthValue(year, '08', 'income')).toBe(2000)
    for (const section of ['assets', 'liabilities', 'expenses']) {
      expect(year.months['08'][section]).toBeDefined()
    }
  })

  it('leaves every other month of an existing year untouched, whether closed, past or persisted ahead', async () => {
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    const original = buildFinancialYearFixture({}, {
      year: 2026,
      sections: ['assets', 'liabilities', 'income', 'expenses'],
    })
    original.months['07'] = { ...original.months['07'], positionStatus: 'closed' }
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
      financialYear: original,
    })

    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'assets',
      operation: 'create',
      item: {
        categoryId: 'cash',
        subcategoryId: 'current_account',
        itemName: 'Savings',
        notes: '',
        currentValue: 300,
        detail: {},
        ownership,
      },
    })

    const year = writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    for (const month of Object.keys(original.months).filter((month) => month !== '08')) {
      expect(year.months[month]).toBe(original.months[month])
    }
    expect(financialYearMonthValue(year, '08', 'assets')).toBe(300)
  })

  it('stores the item but does not rewrite a month the calendar close already froze', async () => {
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
    const original = buildFinancialYearFixture({}, {
      year: 2026,
      sections: ['assets', 'liabilities', 'income', 'expenses'],
    })
    original.months['08'] = { ...original.months['08'], positionStatus: 'closed' }
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
      financialYear: original,
    })

    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'assets',
      operation: 'create',
      item: {
        categoryId: 'cash',
        subcategoryId: 'current_account',
        itemName: 'Savings',
        notes: '',
        currentValue: 300,
        detail: {},
        ownership,
      },
    })

    expect(writes.some(({ path }) => path.includes('/modelAssets/'))).toBe(true)
    expect(writes.some(({ path }) => path.includes('/financialYears/'))).toBe(false)
  })

  it('never persists the document ID as a field when updating an item', async () => {
    const salary = (monthlyAmount) => ({
      id: 'salary', categoryId: 'employment', subcategoryId: 'salary', itemName: 'Salary', notes: '',
      calculation: { mode: 'annual_salary', annualAmount: monthlyAmount * 12, paymentsPerYear: 12 }, ownership,
    })
    const original = buildFinancialYearFixture({}, { year: 2026, config: { income: { categories: { employment: { enabled: true } } } }, income: [salary(2000)], sections: ['income'] })
    const db = createFirestore({ section: 'income', collection: 'modelIncome', category: 'employment', items: [salary(2000)], financialYear: original })
    await mutateFinancialModel(db.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'update', itemId: 'salary', item: salary(3000),
    })
    const written = db.writes.find(({ path }) => path.endsWith('/modelIncome/salary')).data
    expect(written).not.toHaveProperty('id')
  })
  it('forwards mortgage relationship metadata from the callable request', () => {
    expect(
      financialModelMutationInput(
        {
          workspaceId: ' workspace-a ',
          section: 'liabilities',
          operation: 'update',
          itemId: 'mortgage-a',
          item: { categoryId: 'mortgage' },
          relations: { mortgageAssetId: 'property-a', mortgageExpenseId: 'expense-a' },
        },
        'member-a',
      ),
    ).toEqual({
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'liabilities',
      operation: 'update',
      itemId: 'mortgage-a',
      item: { categoryId: 'mortgage' },
      categoryId: undefined,
      relations: { mortgageAssetId: 'property-a', mortgageExpenseId: 'expense-a' },
    })
  })

  it.each([
    {
      section: 'assets',
      collection: 'modelAssets',
      result: 'asset',
      item: {
        categoryId: 'cash',
        subcategoryId: 'current_account',
        itemName: 'Savings',
        notes: '',
        currentValue: 100,
        ownership,
        detail: {},
        valueSource: 'manual',
      },
      expected: { assets: 100, netWorth: 100 },
    },
    {
      section: 'liabilities',
      collection: 'modelLiabilities',
      result: 'liability',
      item: {
        categoryId: 'loan',
        subcategoryId: 'loan',
        itemName: 'Loan',
        notes: '',
        balance: 40,
        ownership,
      },
      expected: { liabilities: 40, netWorth: -40 },
    },
    {
      section: 'income',
      collection: 'modelIncome',
      result: 'income',
      item: {
        categoryId: 'employment',
        subcategoryId: 'salary',
        itemName: 'Main salary',
        notes: '',
        calculation: { mode: 'annual_salary', annualAmount: 1200, paymentsPerYear: 12 },
        ownership,
      },
      expected: { income: 100, savings: 100 },
    },
    {
      section: 'expenses',
      collection: 'modelExpenses',
      result: 'expense',
      item: {
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Main home',
        entryMode: 'detailed',
        notes: '',
        estimate: { amount: 10, frequency: 'monthly' },
        variability: 'fixed',
        recurrence: 'recurring',
        necessity: 'essential',
        monthlyAmounts: monthlyAmounts(10),
        ownership,
      },
      expected: { expenses: 10, savings: -10 },
    },
  ])('writes a $section item and its financial year together', async (testCase) => {
    const { firestore, writes } = createFirestore({
      section: testCase.section,
      collection: testCase.collection,
      category: testCase.item.categoryId,
      configCategory:
        testCase.section === 'expenses'
          ? { enabled: true }
          : undefined,
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: testCase.section,
      operation: 'create',
      item: testCase.item,
    })

    expect(result[testCase.result]).toMatchObject(testCase.item)
    expect(writes.map(({ path }) => path)).toContain(
      `workspaces/workspace-a/${testCase.collection}/${result[testCase.result].id}`,
    )
    const financialYearWrite = writes.find(({ path }) => path.endsWith(`/financialYears/${currentYear()}`))
    expect(financialYearWrite.data.totals).toBeUndefined()
    for (const [section, value] of Object.entries(testCase.expected)) {
      // Only the open month is written, so annual flow totals equal that month.
      const observed = ['assets', 'liabilities', 'netWorth'].includes(section) ?
        financialYearMonthValue(financialYearWrite.data, '01', section) :
        financialYearValue(financialYearWrite.data, section)
      expect(observed).toBe(value)
    }
  })

  it('stores mortgage Layer 3 details while projecting the root balance', async () => {
    const item = {
      categoryId: 'mortgage',
      subcategoryId: 'mortgage',
      itemName: 'Home mortgage',
      notes: '',
      balance: 146_230,
      ownership,
      detail: {
        mortgage: {
          schemaVersion: 2,
          originalPrincipal: 220_000,
          annualInterestRate: 2.41,
          monthlyPayment: 812,
          startDate: '2013-03-01',
          termMonths: 360,
          amortizationType: 'french',
          fixedRate: true,
          balanceAnchor: { amount: 146_230, date: madridToday() },
        },
      },
    }
    const { firestore, writes } = createFirestore({
      section: 'liabilities',
      collection: 'modelLiabilities',
      category: 'mortgage',
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'liabilities',
      operation: 'create',
      item,
    })

    expect(result.liability.detail.mortgage).toMatchObject({
      originalPrincipal: 220_000,
      amortizationType: 'french',
    })
    const financialYearWrite = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    )
    expect(financialYearMonthValue(financialYearWrite.data, '01', 'liabilities')).toBe(146_230)
  })

  it('materializes the effective mortgage balance during the model mutation', async () => {
    const today = madridToday()
    const anchorDate = shiftUtcMonths(today, -2)
    const mortgage = {
      id: 'mortgage-a',
      categoryId: 'mortgage',
      valueSource: 'model',
      subcategoryId: 'mortgage',
      itemName: 'Home mortgage',
      notes: '',
      balance: 10_000,
      ownership,
      detail: {
        mortgage: {
          schemaVersion: 2,
          originalPrincipal: 20_000,
          annualInterestRate: 0,
          monthlyPayment: 1_000,
          startDate: '2020-01-01',
          termMonths: 360,
          amortizationType: 'french',
          fixedRate: true,
          balanceAnchor: { amount: 10_000, date: anchorDate },
        },
      },
    }
    const expectedBalance = calculateMortgageBalanceFromAnchor(mortgage.detail.mortgage, today)
    const { firestore, writes } = createFirestore({
      section: 'liabilities',
      collection: 'modelLiabilities',
      category: 'mortgage',
      items: [mortgage],
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'liabilities',
      operation: 'update',
      itemId: mortgage.id,
      item: mortgage,
    })

    expect(result.liability.balance).toBe(expectedBalance)
    expect(
      writes.find(({ path }) => path.endsWith('/modelLiabilities/mortgage-a')).data.balance,
    ).toBe(expectedBalance)
    const financialYearWrite = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    )
    expect(
      financialYearMonthValue(financialYearWrite.data, madridToday().slice(5, 7), 'liabilities'),
    ).toBe(expectedBalance)
  })

  it('derives a property root value from its Layer 3 model', async () => {
    const realEstate = {
      schemaVersion: 2,
      purchasePrice: 134_000,
      purchaseDate: '2022-04-01',
      annualAppreciationRate: 2.5,
    }
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'real_estate',
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'assets',
      operation: 'create',
      item: {
        categoryId: 'real_estate',
        subcategoryId: 'land',
        itemName: 'Land',
        notes: '',
        currentValue: 134_000,
        valueSource: 'model',
        detail: { realEstate },
        mortgageLiabilityId: null,
        ownership,
      },
    })

    const expectedValue = calculateAnniversaryRealEstateValuation(realEstate, madridToday())
    expect(result.asset.currentValue).toBe(expectedValue)
    expect(result.asset.valueSource).toBe('model')
    expect(
      writes.find(({ path }) => path.includes('/modelAssets/')).data.currentValue,
    ).toBe(expectedValue)
  })

  it('stores a Cash Layer 3 model without projecting it into the recorded balance', async () => {
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'assets',
      operation: 'create',
      item: {
        categoryId: 'cash',
        subcategoryId: 'savings_account',
        itemName: 'Savings',
        notes: '',
        currentValue: 20_000,
        valueSource: 'manual',
        detail: { cash: { schemaVersion: 1, annualReturnPercent: -1.5 } },
        ownership,
      },
    })

    expect(result.asset).toMatchObject({
      currentValue: 20_000,
      valueSource: 'manual',
      detail: { cash: { schemaVersion: 1, annualReturnPercent: -1.5 } },
    })
    expect(writes.find(({ path }) => path.includes('/modelAssets/')).data.currentValue).toBe(20_000)
    const yearWrite = writes.find(({ path }) => path.includes('/financialYears/'))
    expect(financialYearMonthValue(yearWrite.data, '01', 'assets')).toBe(20_000)
  })

  it('rejects ownership that references someone outside the workspace', async () => {
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'assets',
        operation: 'create',
        item: {
          categoryId: 'cash',
          subcategoryId: 'current_account',
          itemName: 'Savings',
          notes: '',
          currentValue: 100,
          detail: {},
          valueSource: 'manual',
          ownership: {
            mode: 'single',
            shares: [{ memberId: 'intruder', percentage: 100 }],
          },
        },
      }),
    ).rejects.toThrow('Ownership must reference workspace members')
    expect(writes).toEqual([])
  })

  it('checks advanced-model entitlement inside the mutation transaction', async () => {
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
      entitlement: { tier: 'free', expiresAt: null },
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'assets',
        operation: 'create',
        item: {
          categoryId: 'cash',
          subcategoryId: 'current_account',
          itemName: 'Savings',
          notes: '',
          currentValue: 100,
          detail: { cash: { schemaVersion: 1, annualReturnPercent: 2 } },
          valueSource: 'manual',
          ownership,
        },
      }),
    ).rejects.toThrow('Your plan does not allow this workspace operation')
    expect(writes).toEqual([])
  })

  it('rejects money that the client has not canonicalized', async () => {
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'assets',
        operation: 'create',
        item: {
          categoryId: 'cash',
          subcategoryId: 'current_account',
          itemName: 'Savings',
          notes: '',
          currentValue: 100.126,
          detail: {},
          valueSource: 'manual',
          ownership,
        },
      }),
    ).rejects.toThrow('A non-negative numeric value is required')
    expect(writes).toEqual([])
  })

  it('updates an existing item and its monthly projection in the same transaction', async () => {
    const existing = {
      id: 'mortgage-a',
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      itemName: 'Main home',
      entryMode: 'detailed',
      notes: '',
      estimate: { amount: 10, frequency: 'monthly' },
      variability: 'fixed',
      recurrence: 'recurring',
      necessity: 'essential',
      monthlyAmounts: monthlyAmounts(10),
      ownership,
    }
    const { firestore, writes } = createFirestore({
      section: 'expenses',
      collection: 'modelExpenses',
      category: 'housing',
      items: [existing],
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'expenses',
      operation: 'update',
      itemId: existing.id,
      item: {
        ...existing,
        subcategoryId: 'utilities',
        estimate: { amount: 20, frequency: 'monthly' },
        monthlyAmounts: monthlyAmounts(20),
      },
    })

    expect(result.expense.estimate.amount).toBe(20)
    expect(result.expense.subcategoryId).toBe('mortgage_rent')
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'expenses')).toBe(20)
    expect(financialYearValue(financialYear, 'savings')).toBe(-20)
  })

  it('normalizes a missing optional liability link to null', async () => {
    const existing = {
      id: 'property-tax-a',
      categoryId: 'housing',
      subcategoryId: 'property_taxes',
      itemName: 'Property taxes',
      entryMode: 'detailed',
      notes: '',
      estimate: { amount: 90, frequency: 'yearly' },
      variability: 'fixed',
      recurrence: 'recurring',
      necessity: 'essential',
      monthlyAmounts: monthlyAmounts(0),
      ownership,
    }
    const { firestore, writes } = createFirestore({
      section: 'expenses',
      collection: 'modelExpenses',
      category: 'housing',
      items: [existing],
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'expenses',
      operation: 'update',
      itemId: existing.id,
      item: {
        ...existing,
        estimate: { amount: 94, frequency: 'yearly', startMonth: 'july' },
        monthlyAmounts: { ...monthlyAmounts(0), july: 94 },
        liabilityId: null,
      },
    })

    expect(result.expense).toMatchObject({
      id: existing.id,
      estimate: { amount: 94, frequency: 'yearly', startMonth: 'july' },
      liabilityId: null,
    })
    expect(
      writes.find(({ path }) => path.endsWith(`/modelExpenses/${existing.id}`)).data.liabilityId,
    ).toBeNull()
  })

  it('allows multiple named items in the same expense subcategory', async () => {
    const first = {
      id: 'subscription-a',
      categoryId: 'leisure',
      subcategoryId: 'streaming',
      itemName: 'Netflix',
      entryMode: 'detailed',
      notes: '',
      estimate: { amount: 18, frequency: 'monthly' },
      monthlyAmounts: monthlyAmounts(18),
      variability: 'fixed',
      recurrence: 'recurring',
      necessity: 'lifestyle',
      ownership,
    }
    const { firestore, writes } = createFirestore({
      section: 'expenses',
      collection: 'modelExpenses',
      category: 'leisure',
      items: [first],
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'expenses',
      operation: 'create',
      item: {
        ...first,
        id: undefined,
        itemName: 'Spotify',
        estimate: { amount: 12, frequency: 'monthly' },
        monthlyAmounts: monthlyAmounts(12),
      },
    })

    expect(result.expense.itemName).toBe('Spotify')
    expect(result.expense.id).not.toBe(first.id)
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'expenses')).toBe(30)
  })

  it('allows multiple named items in the same income subcategory', async () => {
    const first = {
      id: 'salary-a',
      categoryId: 'employment',
      subcategoryId: 'salary',
      itemName: 'Company salary',
      notes: '',
      calculation: { mode: 'annual_salary', annualAmount: 1200, paymentsPerYear: 12 },
      disposablePercentage: 100,
      ownership,
    }
    const { firestore, writes } = createFirestore({
      section: 'income',
      collection: 'modelIncome',
      category: 'employment',
      items: [first],
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'income',
      operation: 'create',
      item: {
        ...first,
        id: undefined,
        itemName: 'Consulting salary',
        calculation: { mode: 'annual_salary', annualAmount: 600, paymentsPerYear: 12 },
      },
    })

    expect(result.income.itemName).toBe('Consulting salary')
    expect(result.income.id).not.toBe(first.id)
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'income')).toBe(150)
  })

  it('preserves a simple income entry while rebuilding the financial year', async () => {
    const { firestore, writes } = createFirestore({
      section: 'income',
      collection: 'modelIncome',
      category: 'employment',
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'income',
      operation: 'create',
      item: {
        categoryId: 'employment',
        subcategoryId: 'salary',
        itemName: 'Employment',
        notes: '',
        calculation: { mode: 'annual_salary', annualAmount: 42000, paymentsPerYear: 12 },
        disposablePercentage: 100,
        entryMode: 'simple',
        ownership,
      },
    })

    expect(result.income.entryMode).toBe('simple')
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'income')).toBe(3500)
  })

  it('prevents two dividend income sources from linking to the same portfolio', async () => {
    const existing = {
      id: 'dividends-a',
      categoryId: 'investments',
      subcategoryId: 'dividends',
      itemName: 'Existing dividends',
      notes: '',
      calculation: { mode: 'recurring', amount: 600, frequency: 'yearly' },
      portfolioAssetId: 'portfolio-a',
      disposablePercentage: 100,
      ownership,
    }
    const { firestore, writes } = createFirestore({
      section: 'income',
      collection: 'modelIncome',
      category: 'investments',
      items: [existing],
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'income',
        operation: 'create',
        item: { ...existing, id: undefined, itemName: 'Duplicate dividends' },
      }),
    ).rejects.toThrow('already linked')
    expect(writes).toEqual([])
  })

  it('uses the available percentage of dividend income in the financial year', async () => {
    const { firestore, writes } = createFirestore({
      section: 'income',
      collection: 'modelIncome',
      category: 'investments',
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'income',
      operation: 'create',
      item: {
        categoryId: 'investments',
        subcategoryId: 'dividends',
        itemName: 'Broker dividends',
        notes: '',
        calculation: { mode: 'recurring', amount: 1000, frequency: 'yearly' },
        disposablePercentage: 60,
        portfolioAssetId: null,
        ownership,
      },
    })

    expect(result.income.disposablePercentage).toBe(60)
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'income')).toBe(83.34)
    expect(financialYearValue(financialYear, 'savings')).toBe(50)
  })

  it('preserves a simple expense entry while rebuilding the financial year', async () => {
    const { firestore, writes } = createFirestore({
      section: 'expenses',
      collection: 'modelExpenses',
      category: 'housing',
      configCategory: { enabled: true },
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'expenses',
      operation: 'create',
      item: {
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Housing',
        notes: '',
        estimate: { amount: 1000, frequency: 'monthly' },
        monthlyAmounts: monthlyAmounts(1000),
        variability: 'variable',
        recurrence: 'recurring',
        necessity: null,
        entryMode: 'simple',
        ownership,
      },
    })

    expect(result.expense.entryMode).toBe('simple')
    // Sent unclassified, created with its subcategory default.
    expect(result.expense.necessity).toBe('essential')
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'expenses')).toBe(1000)
    expect(financialYearValue(financialYear, 'savings')).toBe(-1000)
  })

  it('turns linked dividend income into a manual value when deleting its portfolio asset', async () => {
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'investment',
      items: [{ id: 'investment-a', categoryId: 'investment', currentValue: 1000, ownership }],
      linkedIncome: [
        {
          id: 'dividends-a',
          portfolioAssetId: 'investment-a',
          calculation: { mode: 'recurring', amount: 100, frequency: 'yearly' },
        },
      ],
    })

    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'assets',
      operation: 'delete',
      itemId: 'investment-a',
    })

    expect(writes).toContainEqual(
      expect.objectContaining({
        path: 'workspaces/workspace-a/modelIncome/dividends-a',
        data: expect.objectContaining({ portfolioAssetId: null }),
      }),
    )
  })

  it('rejects an expense category deletion when related writes exceed the transaction limit', async () => {
    const items = Array.from({ length: 498 }, (_, index) => ({
      id: `expense-${index}`,
      categoryId: 'housing',
      subcategoryId: 'utilities',
    }))
    const { firestore, writes } = createFirestore({
      section: 'expenses',
      collection: 'modelExpenses',
      category: 'housing',
      items,
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'expenses',
        operation: 'deleteCategory',
        categoryId: 'housing',
      }),
    ).rejects.toThrow('too many related items')
    expect(writes).toEqual([])
  })

  it('includes linked income writes when validating an asset category deletion', async () => {
    const items = Array.from({ length: 250 }, (_, index) => ({
      id: `investment-${index}`,
      categoryId: 'investment',
    }))
    const linkedIncome = items.map((item, index) => ({
      id: `income-${index}`,
      portfolioAssetId: item.id,
    }))
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'investment',
      items,
      linkedIncome,
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'assets',
        operation: 'deleteCategory',
        categoryId: 'investment',
      }),
    ).rejects.toThrow('too many related items')
    expect(writes).toEqual([])
  })

  it('requires real estate mortgage links to be managed from the mortgage model', async () => {
    const existingProperty = {
      id: 'property-a',
      categoryId: 'real_estate',
      subcategoryId: 'primary_home',
      mortgageLiabilityId: 'mortgage-a',
      currentValue: 300_000,
      ownership,
    }
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'real_estate',
      items: [existingProperty],
      linkedLiabilities: [{ id: 'mortgage-a', categoryId: 'mortgage' }],
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'assets',
        operation: 'create',
        item: {
          categoryId: 'real_estate',
          subcategoryId: 'rental_property',
          itemName: 'Rental',
          notes: '',
          currentValue: 200_000,
          valueSource: 'manual',
          mortgageLiabilityId: 'mortgage-a',
          detail: {},
          ownership,
        },
      }),
    ).rejects.toThrow('must be managed from the mortgage model')
    expect(writes).toEqual([])
  })

  it('syncs a linked mortgage expense when the mortgage payment changes', async () => {
    const mortgage = {
      id: 'mortgage-a',
      categoryId: 'mortgage',
      valueSource: 'model',
      subcategoryId: 'mortgage',
      itemName: 'Home loan',
      notes: '',
      balance: 100_000,
      ownership,
      detail: {
        mortgage: {
          schemaVersion: 2,
          originalPrincipal: 150_000,
          annualInterestRate: 2,
          monthlyPayment: 600,
          startDate: '2020-01-01',
          termMonths: 360,
          amortizationType: 'french',
          fixedRate: true,
          balanceAnchor: { amount: 100_000, date: madridToday() },
        },
      },
    }
    const linkedExpense = {
      id: 'expense-a',
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      itemName: 'Mortgage payment',
      entryMode: 'detailed',
      notes: '',
      estimate: { amount: 600, frequency: 'monthly' },
      monthlyAmounts: monthlyAmounts(600),
      variability: 'fixed',
      recurrence: 'recurring',
      necessity: 'essential',
      liabilityId: 'mortgage-a',
      ownership,
    }
    const unrelatedExpense = {
      ...linkedExpense,
      id: 'expense-b',
      itemName: 'Second mortgage payment',
      estimate: { amount: 100, frequency: 'monthly' },
      monthlyAmounts: monthlyAmounts(100),
      liabilityId: null,
    }
    const linkedProperty = {
      id: 'property-a',
      categoryId: 'real_estate',
      subcategoryId: 'primary_home',
      mortgageLiabilityId: 'mortgage-a',
    }
    const replacementProperty = {
      id: 'property-b',
      categoryId: 'real_estate',
      subcategoryId: 'rental_property',
      mortgageLiabilityId: null,
    }
    const { firestore, writes } = createFirestore({
      section: 'liabilities',
      collection: 'modelLiabilities',
      category: 'mortgage',
      items: [mortgage],
      linkedAssets: [linkedProperty, replacementProperty],
      linkedExpenses: [linkedExpense, unrelatedExpense],
    })

    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'liabilities',
      operation: 'update',
      itemId: 'mortgage-a',
      item: {
        ...mortgage,
        detail: { mortgage: { ...mortgage.detail.mortgage, monthlyPayment: 725 } },
      },
      relations: { mortgageAssetId: 'property-b', mortgageExpenseId: 'expense-b' },
    })

    expect(
      writes.find(({ path }) => path === 'workspaces/workspace-a/modelAssets/property-a').data
        .mortgageLiabilityId,
    ).toBeNull()
    expect(
      writes.find(({ path }) => path === 'workspaces/workspace-a/modelAssets/property-b').data
        .mortgageLiabilityId,
    ).toBe('mortgage-a')

    const expenseWrite = writes.find(
      ({ path }) => path === 'workspaces/workspace-a/modelExpenses/expense-b',
    )
    const previousExpenseWrite = writes.find(
      ({ path }) => path === 'workspaces/workspace-a/modelExpenses/expense-a',
    )
    expect(previousExpenseWrite.data).toMatchObject({
      liabilityId: null,
      estimate: { amount: 600, frequency: 'monthly' },
    })
    expect(expenseWrite.data.liabilityId).toBe('mortgage-a')
    expect(expenseWrite.data.estimate).toEqual({ amount: 725, frequency: 'monthly' })
    expect(expenseWrite.data.monthlyAmounts).toEqual(monthlyAmounts(725))
    expect(expenseWrite.data).toMatchObject({ variability: 'fixed', recurrence: 'recurring' })
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'expenses')).toBe(1_325)

    const previousWriteCount = writes.length
    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'liabilities',
      operation: 'update',
      itemId: 'mortgage-a',
      item: mortgage,
      relations: { mortgageAssetId: null, mortgageExpenseId: null },
    })
    const unlinkWrites = writes.slice(previousWriteCount)
    expect(
      unlinkWrites.find(
        ({ path }) => path === 'workspaces/workspace-a/modelExpenses/expense-a',
      ).data.liabilityId,
    ).toBeNull()
    expect(
      unlinkWrites.some(
        ({ path }) => path === 'workspaces/workspace-a/modelExpenses/expense-b',
      ),
    ).toBe(false)
  })

  it('switches a paused mortgage to manual without deleting its model or relation', async () => {
    vi.setSystemTime(new Date('2026-04-15T12:00:00Z'))
    const mortgage = {
      id: 'mortgage-a',
      categoryId: 'mortgage',
      subcategoryId: 'mortgage',
      itemName: 'Home loan',
      notes: '',
      balance: 10_000,
      valueSource: 'model',
      ownership,
      detail: {
        mortgage: {
          schemaVersion: 2,
          originalPrincipal: 10_000,
          annualInterestRate: 12,
          monthlyPayment: 1_000,
          startDate: '2025-12-15',
          termMonths: 12,
          amortizationType: 'french',
          fixedRate: true,
          balanceAnchor: { amount: 10_000, date: '2026-01-15' },
        },
      },
    }
    const linkedExpense = {
      id: 'expense-a',
      categoryId: 'housing',
      subcategoryId: 'mortgage_rent',
      itemName: 'Mortgage payment',
      notes: '',
      estimate: { amount: 1_000, frequency: 'monthly' },
      monthlyAmounts: monthlyAmounts(1_000),
      variability: 'fixed',
      recurrence: 'recurring',
      necessity: 'essential',
      liabilityId: 'mortgage-a',
      ownership,
    }
    const entitlement = {
      tier: 'free',
      expiresAt: null,
      lastProEndedAt: new Date('2026-03-15T12:00:00.000Z'),
    }
    const { firestore, writes } = createFirestore({
      section: 'liabilities',
      collection: 'modelLiabilities',
      category: 'mortgage',
      items: [mortgage],
      linkedExpenses: [linkedExpense],
      entitlement,
    })

    const result = await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a',
      userId: 'member-a',
      section: 'liabilities',
      operation: 'setValueSource',
      itemId: 'mortgage-a',
      valueSource: 'manual',
    })

    expect(result.liability).toMatchObject({
      id: 'mortgage-a',
      valueSource: 'manual',
      balance: 8_191,
      detail: mortgage.detail,
    })
    expect(
      writes.some(
        ({ path, data }) =>
          path === 'workspaces/workspace-a/modelExpenses/expense-a' &&
          data?.liabilityId == null,
      ),
    ).toBe(false)
  })

  it('does not let Free resume a preserved model', async () => {
    const property = {
      id: 'property-a',
      categoryId: 'real_estate',
      subcategoryId: 'primary_home',
      itemName: 'Home',
      notes: '',
      currentValue: 200_000,
      valueSource: 'manual',
      ownership,
      detail: {
        realEstate: {
          schemaVersion: 2,
          purchasePrice: 180_000,
          purchaseDate: '2020-01-01',
          annualAppreciationRate: 2,
        },
      },
    }
    const { firestore } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'real_estate',
      items: [property],
      entitlement: {
        tier: 'free',
        expiresAt: null,
        lastProEndedAt: new Date('2026-03-15T12:00:00.000Z'),
      },
    })

    await expect(
      mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a',
        userId: 'member-a',
        section: 'assets',
        operation: 'setValueSource',
        itemId: 'property-a',
        valueSource: 'model',
      }),
    ).rejects.toThrow('Worthward Pro is required')
  })
})

function createFirestore({
  section,
  collection,
  category,
  items = [],
  configCategory = { enabled: true, ownership },
  memberIds = ['member-a'],
  linkedIncome = [],
  linkedAssets = [],
  linkedLiabilities = [],
  linkedExpenses = [],
  financialYear: initialFinancialYear = null,
  withoutFinancialYear = false,
  entitlement = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) },
}) {
  const writes = []
  let generatedId = 0
  const year = currentYear()
  const financialYear = initialFinancialYear || buildFinancialYearFixture({}, {
    year,
    sections: ['assets', 'liabilities', 'income', 'expenses'],
  })

  function reference(path, kind = 'document') {
    const value = {
      path,
      id: path.split('/').at(-1),
      kind,
      collection(name) {
        return reference(`${path}/${name}`, 'collection')
      },
      doc(id = `generated-${++generatedId}`) {
        return reference(`${path}/${id}`, 'document')
      },
      where() {
        value.kind = 'query'
        return value
      },
    }
    return value
  }

  function snapshotFor(target) {
    if (target.path === 'workspaces/workspace-a') {
      return documentSnapshot({ memberIds, entitlement })
    }
    if (target.path === `workspaces/workspace-a/modelConfig/${section}`) {
      return documentSnapshot({ categories: { [category]: configCategory } })
    }
    if (target.path === 'workspaces/workspace-a/modelConfig/expenses') {
      return documentSnapshot({ categories: { housing: { enabled: true } } })
    }
    if (target.path === `workspaces/workspace-a/financialYears/${year}`) {
      return documentSnapshot(withoutFinancialYear ? null : financialYear)
    }
    if (target.path.startsWith('workspaces/workspace-a/modelConfig/')) {
      return documentSnapshot({ categories: {} })
    }
    if (target.path.startsWith('workspaces/workspace-a/expenseTracking/')) {
      return documentSnapshot(null)
    }
    if (target.path === `workspaces/workspace-a/${collection}`) return querySnapshot(items)
    if (target.path === 'workspaces/workspace-a/modelAssets') {
      return querySnapshot(linkedAssets, 'workspaces/workspace-a/modelAssets', reference)
    }
    if (target.path === 'workspaces/workspace-a/modelLiabilities') {
      return querySnapshot(linkedLiabilities, 'workspaces/workspace-a/modelLiabilities', reference)
    }
    if (target.path === 'workspaces/workspace-a/modelExpenses') {
      return querySnapshot(linkedExpenses, 'workspaces/workspace-a/modelExpenses', reference)
    }
    if (target.path === 'workspaces/workspace-a/modelIncome') {
      return {
        docs: linkedIncome.map(({ id, ...data }) => ({
          id,
          data: () => data,
          ref: reference(`workspaces/workspace-a/modelIncome/${id}`),
        })),
      }
    }
    if (target.path === 'workspaces/workspace-a/expenseTracking') return querySnapshot([])
    if (target.path.startsWith(`workspaces/workspace-a/${collection}/`)) {
      const id = target.path.split('/').at(-1)
      return documentSnapshot(items.find((item) => item.id === id) || null)
    }
    throw new Error(`Unexpected read: ${target.path}`)
  }

  const firestore = {
    collection(name) {
      return reference(name, 'collection')
    },
    async runTransaction(callback) {
      return callback({
        get: async (target) => snapshotFor(target),
        set(target, data) {
          writes.push({ path: target.path, data })
        },
        delete(target) {
          writes.push({ path: target.path, deleted: true })
        },
        update(target, data) {
          writes.push({ path: target.path, data })
        },
      })
    },
  }

  return { firestore, writes }
}

function documentSnapshot(data) {
  return { exists: data != null, data: () => data ?? undefined }
}

function querySnapshot(documents, path = null, reference = null) {
  return {
    docs: documents.map(({ id, ...data }) => ({
      id,
      data: () => data,
      ...(path && reference ? { ref: reference(`${path}/${id}`) } : {}),
    })),
  }
}

function monthlyAmounts(amount) {
  return Object.fromEntries(
    [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ].map((month) => [month, amount]),
  )
}

function madridToday() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Europe/Madrid',
    })
      .formatToParts(new Date())
      .map(({ type, value }) => [type, value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

function shiftUtcMonths(value, months) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 + months, day))
  return date.toISOString().slice(0, 10)
}
