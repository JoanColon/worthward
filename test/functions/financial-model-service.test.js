import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  financialModelMutationInput,
  mutateFinancialModel as mutateModel,
} from '../../functions/features/financial-model/service.js'
import { calculateMortgageBalanceFromAnchor } from '../../functions/shared/liabilities/mortgage.js'
import { calculateRealEstateValuation } from '../../functions/shared/assets/real-estate.js'
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import { madridToday } from '../../functions/features/financial-years/service.js'
const currentYear = () => madridToday().slice(0, 4)
import {
  financialYearMonthValue,
  financialYearValue,
} from '../../functions/shared/positions/annual-projection.js'

// Every stored item carries its entry mode; fixtures that do not care about it are detailed.
const detailed = (item) => (item && item.entryMode === undefined ? { ...item, entryMode: 'detailed' } : item)
const mutateFinancialModel = (firestore, input) =>
  mutateModel(firestore, { ...input, item: detailed(input.item) })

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

  it('uses one financial date for the target month and the frozen value when a transaction crosses midnight', async () => {
    const flat = {
      id: 'flat', categoryId: 'real_estate', subcategoryId: 'rental_property', itemName: 'Flat', notes: '',
      currentValue: 100_000, valueSource: 'model', ownership,
      detail: { realEstate: { schemaVersion: 2, purchasePrice: 100_000, purchaseDate: '2020-09-01', annualAppreciationRate: 10 } },
    }
    // 23:59:30 in Madrid on 31 August; the transaction body (a retry) runs after midnight.
    vi.setSystemTime(new Date('2026-08-31T21:59:30Z'))
    const { firestore, writes } = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'real_estate',
      items: [flat],
      financialYear: buildFinancialYearFixture({}, { year: 2026, sections: ['assets', 'liabilities', 'income', 'expenses'] }),
    })
    const runTransaction = firestore.runTransaction.bind(firestore)
    firestore.runTransaction = (callback) =>
      runTransaction((transaction) => {
        vi.setSystemTime(new Date('2026-08-31T22:00:30Z'))
        return callback(transaction)
      })

    await mutateFinancialModel(firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', section: 'assets', operation: 'setValueSource',
      itemId: 'flat', valueSource: 'manual',
    })

    const year = writes.find(({ path }) => path.endsWith('/financialYears/2026')).data
    expect(year.months['08'].positionAsOf).toBe('2026-08-31')
    const frozen = writes.find(({ path }) => path.endsWith('/modelAssets/flat')).data.currentValue
    // Valued on 31 August, the end of the closing month.
    expect(frozen).toBe(calculateRealEstateValuation(flat.detail.realEstate, '2026-08-31'))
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

    const expectedValue = calculateRealEstateValuation(realEstate, madridToday())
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

  it('keeps a synced dividend as the only dividend income of its portfolio', async () => {
    const existing = {
      id: 'dividends-a',
      categoryId: 'investments',
      subcategoryId: 'dividends',
      itemName: 'Existing dividends',
      notes: '',
      calculation: { mode: 'recurring', amount: 600, frequency: 'yearly' },
      portfolioAssetId: 'portfolio-a',
      portfolioIncomeSync: true,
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
        item: {
          ...existing,
          id: undefined,
          itemName: 'Duplicate dividends',
          portfolioIncomeSync: false,
        },
      }),
    ).rejects.toThrow('can only have one dividend income')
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

  describe('deleteSubcategory', () => {
    const expense = (id, subcategoryId, extra = {}) => ({
      id, categoryId: 'housing', subcategoryId, itemName: id, notes: '', entryMode: 'detailed',
      estimate: { amount: 10, frequency: 'monthly' }, monthlyAmounts: monthlyAmounts(10),
      variability: 'fixed', recurrence: 'recurring', necessity: 'essential', ownership, ...extra,
    })
    const input = (subcategoryId = 'utilities') => ({
      workspaceId: 'workspace-a', userId: 'member-a', section: 'expenses',
      operation: 'deleteSubcategory', categoryId: 'housing', subcategoryId,
    })
    const deletedPaths = (writes) => writes.filter(({ deleted }) => deleted).map(({ path }) => path)

    it('deletes active, archived and residual items of the subcategory only', async () => {
      const items = [
        expense('active', 'utilities'),
        expense('archived', 'utilities', { archived: true }),
        expense('residual', 'utilities', { isUnclassified: true, unclassifiedLevel: 'subcategory' }),
        expense('other', 'home_services'),
        expense('category-residual', 'housing_unclassified', { isUnclassified: true, unclassifiedLevel: 'category' }),
      ]
      const { firestore, writes } = createFirestore({ section: 'expenses', collection: 'modelExpenses', category: 'housing', items })
      const result = await mutateFinancialModel(firestore, input())
      expect(deletedPaths(writes).sort()).toEqual([
        'workspaces/workspace-a/modelExpenses/active',
        'workspaces/workspace-a/modelExpenses/archived',
        'workspaces/workspace-a/modelExpenses/residual',
      ])
      expect(result).toMatchObject({ categoryId: 'housing', subcategoryId: 'utilities' })
      expect(writes.some(({ path }) => path.endsWith('/financialYears/' + currentYear()))).toBe(true)
    })

    it('rejects the whole subcategory when a single item has tracking history', async () => {
      const items = [expense('clean', 'utilities'), expense('tracked', 'utilities')]
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing', items,
        tracking: [{ id: `${currentYear()}-01`, entries: [{ itemId: 'tracked' }], reconciliation: {} }],
      })
      await expect(mutateFinancialModel(firestore, input())).rejects.toThrow('tracking history')
      expect(writes).toEqual([])
    })

    it('rejects an unknown subcategory and non-expense sections', async () => {
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing', items: [expense('a', 'utilities')],
      })
      await expect(mutateFinancialModel(firestore, input('missing'))).rejects.toThrow('not found')
      await expect(
        mutateFinancialModel(firestore, { ...input(), section: 'assets' }),
      ).rejects.toThrow('Only expense subcategories')
      expect(writes).toEqual([])
    })

    it('passes the subcategory through the callable input', () => {
      expect(
        financialModelMutationInput({ workspaceId: 'w', operation: 'deleteSubcategory', subcategoryId: 'utilities' }, 'u'),
      ).toMatchObject({ subcategoryId: 'utilities' })
    })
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

  it('keeps a mortgage linked to one property only', async () => {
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
    ).rejects.toThrow('already linked to another property')
    expect(writes).toEqual([])
  })

  it('relinks a mortgage expense without activating its sync', async () => {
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
      relations: {
        mortgageAssetId: 'property-b',
        mortgageExpenseId: 'expense-b',
      },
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
    // Linking never activates the sync: the expense keeps its own amount.
    expect(expenseWrite.data.mortgagePaymentSync).toBe(false)
    expect(expenseWrite.data.estimate).toEqual({ amount: 100, frequency: 'monthly' })
    expect(expenseWrite.data.monthlyAmounts).toEqual(monthlyAmounts(100))
    const financialYear = writes.find(({ path }) =>
      path.endsWith(`/financialYears/${currentYear()}`),
    ).data
    expect(financialYearValue(financialYear, 'expenses')).toBe(700)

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

  describe.each([
    ['assets', 'modelAssets', 'cash', 'cash_other', 'currentValue'],
    ['liabilities', 'modelLiabilities', 'car_loan', 'car_loan', 'balance'],
  ])('explicit %s breakdown', (section, collection, categoryId, subcategoryId, field) => {
    const base = { categoryId, subcategoryId, notes: '', valueSource: 'manual', ownership }
    const detail = section === 'assets' ? { detail: {} } : {}
    const config = { categories: { [categoryId]: { enabled: true } } }

    it('turns the Simple total into Unclassified and keeps the total', async () => {
      const simple = { id: 'total', ...base, ...detail, itemName: 'Simple total', [field]: 10_000, entryMode: 'simple' }
      const { firestore, writes } = createFirestore({
        section, collection, category: categoryId, configCategory: { enabled: true }, items: [simple],
        financialYear: buildFinancialYearFixture({}, { year: 2026, config: { [section]: config }, [section]: [simple], sections: [section] }),
      })
      const entry = { ...base, ...detail, itemName: 'Known', [field]: 4_000 }
      const result = await mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a', userId: 'member-a', section, operation: 'breakdownItem', itemId: 'total',
        breakdown: { expected: categoryPreviewState([simple], config), items: [entry] },
      })
      const stored = writes.find(({ path }) => path.endsWith(`/${collection}/total`)).data
      expect(stored).toMatchObject({
        entryMode: 'detailed', itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'category', subcategoryId, [field]: 6_000,
      })
      expect(result.preview).toMatchObject({ original: 10_000, remaining: 6_000, delta: 0 })
    })
  })

  describe('explicit income breakdown', () => {
    const salaryCalculation = (annualAmount) => ({ mode: 'annual_salary', annualAmount, paymentsPerYear: 12 })
    const income = (overrides = {}) => ({
      id: 'salary', categoryId: 'employment', subcategoryId: 'salary', itemName: 'Salary', notes: '',
      calculation: salaryCalculation(60_000), disposablePercentage: 100, entryMode: 'detailed', ownership, ...overrides,
    })
    const known = (itemName, annualAmount, overrides = {}) => ({
      categoryId: 'employment', subcategoryId: 'salary', itemName, notes: '',
      calculation: salaryCalculation(annualAmount), disposablePercentage: 100, ownership: { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] },
      ...overrides,
    })
    const config = { categories: { employment: { enabled: true } } }
    const setup = (items) => createFirestore({
      section: 'income', collection: 'modelIncome', category: 'employment', configCategory: { enabled: true }, items,
      financialYear: buildFinancialYearFixture({}, { year: 2026, config: { income: config }, income: items, sections: ['income'] }),
    })
    const breakdown = (items, itemId, entries, expected = categoryPreviewState(items, config)) => ({
      workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'breakdownItem', itemId,
      breakdown: { expected, items: entries },
    })
    const stored = (writes, id) => writes.find(({ path }) => path.endsWith(`/modelIncome/${id}`))?.data
    const yearOf = (writes) => writes.find(({ path }) => path.endsWith('/financialYears/2026')).data

    it('turns the category estimate into Unclassified and keeps the total when part is assigned', async () => {
      const simple = income({ entryMode: 'simple', itemName: 'Employment' })
      const { firestore, writes } = setup([simple])
      const result = await mutateFinancialModel(firestore, breakdown([simple], 'salary', [known('Salary A', 30_000), known('Salary B', 18_000)]))
      expect(result.items).toHaveLength(3)
      expect(stored(writes, 'salary')).toMatchObject({ entryMode: 'detailed', itemName: 'Unclassified', isUnclassified: true, unclassifiedLevel: 'category', subcategoryId: 'salary' })
      expect(result.preview).toMatchObject({ original: 60_000, remaining: 12_000, delta: 0 })
      expect(financialYearMonthValue(yearOf(writes), '01', 'income')).toBe(5000)
      const created = writes.filter(({ path }) => path.includes('/modelIncome/generated-'))
      expect(created.map(({ data }) => data.subcategoryId)).toEqual(['salary', 'salary'])
      expect(created.every(({ data }) => data.entryMode === 'detailed' && !data.isUnclassified)).toBe(true)
    })

    it('does not break down an ordinary item: only a Simple total or an Unclassified estimate', async () => {
      const salary = income()
      const { firestore, writes } = setup([salary])
      await expect(
        mutateFinancialModel(firestore, breakdown([salary], 'salary', [known('Salary A', 30_000)])),
      ).rejects.toThrow('Simple total or an Unclassified')
      expect(writes).toEqual([])
    })

    it('leaves no residual when everything is assigned and raises the total when exceeded', async () => {
      const simple = income({ entryMode: 'simple' })
      const exact = setup([simple])
      await mutateFinancialModel(exact.firestore, breakdown([simple], 'salary', [known('A', 30_000), known('B', 30_000)]))
      expect(financialYearMonthValue(yearOf(exact.writes), '01', 'income')).toBe(5000)
      const exceeded = setup([simple])
      const result = await mutateFinancialModel(exceeded.firestore, breakdown([simple], 'salary', [known('A', 70_000)]))
      expect(result.preview).toMatchObject({ remaining: 0, total: 70_000, delta: 10_000 })
      expect(financialYearMonthValue(yearOf(exceeded.writes), '01', 'income')).toBe(5833.34)
    })

    it('breaks down from a zero estimate', async () => {
      const simple = income({ entryMode: 'simple', calculation: salaryCalculation(0) })
      const { firestore } = setup([simple])
      const result = await mutateFinancialModel(firestore, breakdown([simple], 'salary', [known('A', 1200)]))
      expect(result.preview).toMatchObject({ original: 0, remaining: 0, total: 1200 })
    })

    it('continues a breakdown by consuming only the residual, and Add item never does', async () => {
      const residual = income({ entryMode: 'detailed', isUnclassified: true, unclassifiedLevel: 'category', calculation: salaryCalculation(12_000) })
      const first = setup([residual])
      const result = await mutateFinancialModel(first.firestore, breakdown([residual], 'salary', [known('C', 5000)]))
      expect(result.preview).toMatchObject({ original: 12_000, remaining: 7000, delta: 0 })
      expect(stored(first.writes, 'salary')).toMatchObject({ isUnclassified: true, unclassifiedLevel: 'category' })
      const added = setup([residual])
      await mutateFinancialModel(added.firestore, {
        workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'create', item: known('Extra', 5000, { entryMode: 'detailed' }),
      })
      expect(stored(added.writes, 'salary')).toBeUndefined()
      expect(financialYearMonthValue(yearOf(added.writes), '01', 'income')).toBe(1416.67)
    })

    it('keeps the monthly calendar of what remains', async () => {
      const schedule = income({
        entryMode: 'simple',
        calculation: { mode: 'monthly_schedule', monthlyAmount: 1000, extrasByMonth: { june: 1000, december: 1000 } },
      })
      const { firestore, writes } = setup([schedule])
      await mutateFinancialModel(firestore, breakdown([schedule], 'salary', [known('A', 6000)]))
      const year = yearOf(writes)
      expect(financialYearMonthValue(year, '01', 'income')).toBe(1000)
    })

    it('inherits the source ownership and ignores the ownership sent for new items', async () => {
      const shared = { mode: 'shared', shares: [{ memberId: 'member-a', percentage: 60 }, { memberId: 'member-b', percentage: 40 }] }
      const simple = income({ entryMode: 'simple', ownership: shared })
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'employment', configCategory: { enabled: true }, items: [simple], memberIds: ['member-a', 'member-b'],
      })
      await mutateFinancialModel(firestore, breakdown([simple], 'salary', [known('A', 10_000)]))
      expect(writes.find(({ path }) => path.includes('/modelIncome/generated-')).data.ownership).toEqual(shared)
    })

    it('keeps the available percentage of a dividend through a breakdown', async () => {
      const dividend = income({
        id: 'dividend', entryMode: 'simple', categoryId: 'investments', subcategoryId: 'dividends', itemName: 'Dividends', disposablePercentage: 60,
        calculation: { mode: 'recurring', amount: 1200, frequency: 'yearly' },
      })
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments', configCategory: { enabled: true }, items: [dividend],
      })
      await mutateFinancialModel(firestore, {
        workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'breakdownItem', itemId: 'dividend',
        breakdown: {
          expected: categoryPreviewState([dividend], { categories: { investments: { enabled: true } } }),
          items: [known('Fund', 400, { categoryId: 'investments', subcategoryId: 'dividends', calculation: { mode: 'recurring', amount: 400, frequency: 'yearly' }, disposablePercentage: 100 })],
        },
      })
      expect(stored(writes, 'dividend').disposablePercentage).toBe(60)
      expect(writes.find(({ path }) => path.includes('/modelIncome/generated-')).data.disposablePercentage).toBe(60)
    })

    it('rejects a stale preview and linked or specialized sources without writing anything', async () => {
      const simple = income({ entryMode: 'simple' })
      const stale = setup([simple])
      await expect(mutateFinancialModel(stale.firestore, breakdown([simple], 'salary', [known('A', 1)], { categories: {}, items: [] }))).rejects.toThrow('stale-preview')
      expect(stale.writes).toEqual([])
      const rental = income({ id: 'rent', entryMode: 'simple', categoryId: 'rental', subcategoryId: 'rent', itemName: 'Rent', propertyAssetId: 'flat' })
      const linked = createFirestore({ section: 'income', collection: 'modelIncome', category: 'rental', configCategory: { enabled: true }, items: [rental] })
      await expect(
        mutateFinancialModel(linked.firestore, {
          workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'breakdownItem', itemId: 'rent',
          breakdown: { expected: categoryPreviewState([rental], { categories: { rental: { enabled: true } } }), items: [known('A', 1, { categoryId: 'rental', subcategoryId: 'rent' })] },
        }),
      ).rejects.toThrow('Unlink this item before breaking it down into multiple items.')
      expect(linked.writes).toEqual([])
    })

    it('does not link new items and does not accept an unknown source', async () => {
      const simple = income({ entryMode: 'simple' })
      const { firestore } = setup([simple])
      await expect(mutateFinancialModel(firestore, breakdown([simple], 'salary', [known('A', 1, { propertyAssetId: 'flat' })]))).rejects.toThrow('Link new items')
      await expect(mutateFinancialModel(firestore, breakdown([simple], 'missing', [known('A', 1)]))).rejects.toThrow('not found')
    })

    it('forbids implicit structural transitions through ordinary create and update', async () => {
      const simple = income({ entryMode: 'simple' })
      const { firestore } = setup([simple])
      await expect(
        mutateFinancialModel(firestore, {
          workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'create', item: known('Other', 100, { entryMode: 'detailed' }),
        }),
      ).rejects.toThrow('Break down the category estimate before adding items')
      await expect(
        mutateFinancialModel(firestore, {
          workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'update', itemId: 'salary', item: { ...simple, entryMode: 'detailed' },
        }),
      ).rejects.toThrow('explicit breakdown')
      const detailed = income()
      const another = setup([detailed])
      await expect(
        mutateFinancialModel(another.firestore, {
          workspaceId: 'workspace-a', userId: 'member-a', section: 'income', operation: 'create', item: known('Estimate', 100, { entryMode: 'simple' }),
        }),
      ).rejects.toThrow('cannot become a simple estimate')
    })

    it('leaves closed months untouched', async () => {
      vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
      const simple = income({ entryMode: 'simple' })
      const original = buildFinancialYearFixture({}, { year: 2026, config: { income: config }, income: [simple], sections: ['income'] })
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'employment', configCategory: { enabled: true }, items: [simple], financialYear: original,
      })
      await mutateFinancialModel(firestore, breakdown([simple], 'salary', [known('A', 70_000)]))
      const year = yearOf(writes)
      for (const month of ['01', '07']) expect(year.months[month].income).toEqual(original.months[month].income)
      expect(financialYearMonthValue(year, '08', 'income')).toBeCloseTo(5833.33, 2)
    })
  })

  describe('financial links', () => {
    const free = { tier: 'free', expiresAt: null, lastProEndedAt: null }
    const base = { workspaceId: 'workspace-a', userId: 'member-a' }
    const property = (extra = {}) => ({
      id: 'property-a', categoryId: 'real_estate', subcategoryId: 'rental_property', itemName: 'Flat',
      notes: '', currentValue: 145_000, valueSource: 'manual', detail: {}, ownership, ...extra,
    })
    const portfolio = (extra = {}) => ({
      id: 'portfolio-a', categoryId: 'investment', subcategoryId: 'brokerage', itemName: 'Broker',
      notes: '', currentValue: 10_000, valueSource: 'manual', detail: {}, ownership, ...extra,
    })
    const dividends = (extra = {}) => ({
      id: 'dividends-a', categoryId: 'investments', subcategoryId: 'dividends', itemName: 'Dividends',
      notes: '', calculation: { mode: 'recurring', amount: 600, frequency: 'yearly' },
      disposablePercentage: 100, ownership, ...extra,
    })
    const rental = (extra = {}) => ({
      id: 'rental-a', categoryId: 'rental', subcategoryId: 'residential_rent', itemName: 'Rent',
      notes: '', calculation: { mode: 'recurring', amount: 1200, frequency: 'monthly' },
      ownership, ...extra,
    })
    const mortgage = (extra = {}) => ({
      id: 'mortgage-a', categoryId: 'mortgage', subcategoryId: 'mortgage', itemName: 'Loan',
      notes: '', balance: 104_000, valueSource: 'manual', ownership, ...extra,
    })
    const payment = (extra = {}) => ({
      id: 'payment-a', categoryId: 'housing', subcategoryId: 'mortgage_rent', itemName: 'Payment',
      notes: '', entryMode: 'detailed', estimate: { amount: 600, frequency: 'monthly' },
      monthlyAmounts: monthlyAmounts(600), variability: 'fixed', recurrence: 'recurring',
      necessity: 'essential', ownership, ...extra,
    })
    const write = (writes, path) => writes.find((entry) => entry.path.endsWith(path))?.data

    it('links a property to a manual mortgage from the property for a Free workspace', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'real_estate', items: [property()],
        linkedLiabilities: [mortgage()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'update', itemId: 'property-a',
        item: { ...property(), mortgageLiabilityId: 'mortgage-a' },
      })
      expect(write(writes, '/modelAssets/property-a')).toMatchObject({
        mortgageLiabilityId: 'mortgage-a', currentValue: 145_000,
      })
      // The mortgage document is never written: one canonical reference.
      expect(writes.some(({ path }) => path.includes('/modelLiabilities/'))).toBe(false)
    })

    it('unlinks a property from its mortgage without touching either value', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'real_estate',
        items: [property({ mortgageLiabilityId: 'mortgage-a' })], linkedLiabilities: [mortgage()],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'update', itemId: 'property-a',
        item: { ...property(), mortgageLiabilityId: null },
      })
      expect(write(writes, '/modelAssets/property-a')).toMatchObject({
        mortgageLiabilityId: null, currentValue: 145_000,
      })
    })

    it('links a manual mortgage payment without a mortgage model and keeps its amount', async () => {
      const { firestore, writes } = createFirestore({
        section: 'liabilities', collection: 'modelLiabilities', category: 'mortgage',
        items: [mortgage()], linkedExpenses: [payment()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'liabilities', operation: 'update', itemId: 'mortgage-a', item: mortgage(),
        relations: { mortgageExpenseId: 'payment-a' },
      })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        liabilityId: 'mortgage-a', mortgagePaymentSync: false,
        estimate: { amount: 600, frequency: 'monthly' },
      })
      const year = write(writes, `/financialYears/${currentYear()}`)
      expect(financialYearValue(year, 'expenses')).toBe(600)
    })

    it('links a payment from the expense side and defaults sync to false', async () => {
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment()], linkedLiabilities: [mortgage()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: { ...payment(), liabilityId: 'mortgage-a' },
      })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        liabilityId: 'mortgage-a', mortgagePaymentSync: false,
        estimate: { amount: 600, frequency: 'monthly' },
      })
    })

    it('refuses mortgage payment sync without a model or without Pro', async () => {
      const modeled = mortgage({
        valueSource: 'model',
        detail: { mortgage: { schemaVersion: 2, monthlyPayment: 725 } },
      })
      const attempt = (liabilities, entitlement) => {
        const { firestore } = createFirestore({
          section: 'expenses', collection: 'modelExpenses', category: 'housing',
          items: [payment()], linkedLiabilities: liabilities, entitlement,
        })
        return mutateFinancialModel(firestore, {
          ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
          item: { ...payment(), liabilityId: 'mortgage-a', mortgagePaymentSync: true },
        })
      }
      await expect(attempt([mortgage()])).rejects.toThrow('requires an active mortgage model')
      await expect(attempt([modeled], free)).rejects.toThrow('does not allow')
    })

    it('rewrites the payment only when sync is requested with an active model', async () => {
      const modeled = mortgage({
        valueSource: 'model',
        detail: { mortgage: { schemaVersion: 2, monthlyPayment: 725 } },
      })
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment()], linkedLiabilities: [modeled],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: { ...payment(), liabilityId: 'mortgage-a', mortgagePaymentSync: true },
      })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        mortgagePaymentSync: true, estimate: { amount: 725, frequency: 'monthly' },
      })
    })

    it('does not change a linked expense when the link is not automated', async () => {
      const modeled = mortgage({
        valueSource: 'model',
        detail: { mortgage: { schemaVersion: 2, monthlyPayment: 725 } },
      })
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment({ liabilityId: 'mortgage-a', mortgagePaymentSync: false })],
        linkedLiabilities: [modeled],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: { ...payment({ notes: 'edited' }), liabilityId: 'mortgage-a', mortgagePaymentSync: false },
      })
      expect(write(writes, '/modelExpenses/payment-a').estimate).toEqual({ amount: 600, frequency: 'monthly' })
    })

    it('never automates a link without a sync decision and stores it as a manual link', async () => {
      const modeled = mortgage({
        valueSource: 'model',
        detail: { mortgage: { schemaVersion: 2, monthlyPayment: 725 } },
      })
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment({ liabilityId: 'mortgage-a' })], linkedLiabilities: [modeled],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: { ...payment(), liabilityId: 'mortgage-a' },
      })
      const saved = write(writes, '/modelExpenses/payment-a')
      expect(saved.estimate).toEqual({ amount: 600, frequency: 'monthly' })
      expect(saved.mortgagePaymentSync).toBe(false)
    })

    const fullModel = (extra = {}) => ({
      id: 'mortgage-a', categoryId: 'mortgage', subcategoryId: 'mortgage', itemName: 'Loan', notes: '',
      balance: 100_000, valueSource: 'model', ownership,
      detail: { mortgage: {
        schemaVersion: 2, originalPrincipal: 150_000, annualInterestRate: 2, monthlyPayment: 725,
        startDate: '2020-01-01', termMonths: 360, amortizationType: 'french', fixedRate: true,
        balanceAnchor: { amount: 100_000, date: madridToday() },
      } },
      ...extra,
    })
    const lapsedPro = { tier: 'free', expiresAt: null, lastProEndedAt: new Date('2026-01-01T00:00:00Z') }

    it('keeps a manual edit of an explicitly synced payment while Pro is lapsed', async () => {
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment({ liabilityId: 'mortgage-a', mortgagePaymentSync: true })],
        linkedLiabilities: [fullModel()], entitlement: lapsedPro,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: {
          ...payment({ estimate: { amount: 650, frequency: 'monthly' }, monthlyAmounts: monthlyAmounts(650) }),
          liabilityId: 'mortgage-a', mortgagePaymentSync: true,
        },
      })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        liabilityId: 'mortgage-a', mortgagePaymentSync: true,
        estimate: { amount: 650, frequency: 'monthly' },
      })
    })

    it('switches the payment sync off keeping link, amount and distribution, also without Pro', async () => {
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment({ liabilityId: 'mortgage-a', mortgagePaymentSync: true })],
        linkedLiabilities: [fullModel()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: { ...payment(), liabilityId: 'mortgage-a', mortgagePaymentSync: false },
      })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        liabilityId: 'mortgage-a', mortgagePaymentSync: false,
        estimate: { amount: 600, frequency: 'monthly' },
        monthlyAmounts: monthlyAmounts(600),
      })
    })

    it('links a property to a mortgage and a payment to the same mortgage as independent drafts', async () => {
      const { firestore, writes } = createFirestore({
        section: 'liabilities', collection: 'modelLiabilities', category: 'mortgage',
        items: [mortgage()], linkedAssets: [property()], linkedExpenses: [payment()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'liabilities', operation: 'update', itemId: 'mortgage-a', item: mortgage(),
        relations: { mortgageAssetId: 'property-a', mortgageExpenseId: 'payment-a' },
      })
      expect(write(writes, '/modelAssets/property-a')).toMatchObject({ mortgageLiabilityId: 'mortgage-a' })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        liabilityId: 'mortgage-a', mortgagePaymentSync: false, estimate: { amount: 600 },
      })
    })

    it('does not rewrite a linked payment when the mortgage is saved while Pro is lapsed', async () => {
      const { firestore, writes } = createFirestore({
        section: 'liabilities', collection: 'modelLiabilities', category: 'mortgage',
        items: [fullModel()], linkedExpenses: [payment({ liabilityId: 'mortgage-a' })],
        entitlement: lapsedPro,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'liabilities', operation: 'update', itemId: 'mortgage-a', item: fullModel(),
      })
      expect(writes.some(({ path }) => path.includes('/modelExpenses/'))).toBe(false)
    })

    it('keeps a stored sync choice when the source later stops supplying values', async () => {
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment({ liabilityId: 'mortgage-a', mortgagePaymentSync: true })],
        linkedLiabilities: [mortgage()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
        item: { ...payment({ notes: 'edited' }), liabilityId: 'mortgage-a', mortgagePaymentSync: true },
      })
      expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
        mortgagePaymentSync: true, estimate: { amount: 600, frequency: 'monthly' },
      })
    })

    it('keeps the stored sync of a manually linked payment when the mortgage model is saved', async () => {
      const { firestore, writes } = createFirestore({
        section: 'liabilities', collection: 'modelLiabilities', category: 'mortgage',
        items: [fullModel()],
        linkedExpenses: [payment({ liabilityId: 'mortgage-a', mortgagePaymentSync: false })],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'liabilities', operation: 'update', itemId: 'mortgage-a', item: fullModel(),
      })
      expect(writes.some(({ path }) => path.includes('/modelExpenses/'))).toBe(false)
    })

    it('deletes a linked expense without touching the mortgage', async () => {
      const { firestore, writes } = createFirestore({
        section: 'expenses', collection: 'modelExpenses', category: 'housing',
        items: [payment({ liabilityId: 'mortgage-a' })], linkedLiabilities: [mortgage()],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'expenses', operation: 'delete', itemId: 'payment-a',
      })
      expect(writes.find(({ path }) => path.endsWith('/modelExpenses/payment-a')).deleted).toBe(true)
      expect(writes.some(({ path }) => path.includes('/modelLiabilities/'))).toBe(false)
    })

    it('links dividends from the portfolio, once, without changing the income', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'investment',
        items: [portfolio()], linkedIncome: [dividends(), dividends({ id: 'dividends-b', portfolioAssetId: 'other' })],
        entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'update', itemId: 'portfolio-a', item: portfolio(),
        relations: { investmentIncomeIds: ['dividends-a'] },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false,
      })
      expect(write(writes, '/modelIncome/dividends-a')).not.toHaveProperty('calculation')
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'assets', operation: 'update', itemId: 'portfolio-a', item: portfolio(),
          relations: { investmentIncomeIds: ['dividends-b'] },
        }),
      ).rejects.toThrow('already linked to another asset')
    })

    it('unlinks dividends from the portfolio and switches their sync off', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'investment', items: [portfolio()],
        linkedIncome: [dividends({ portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true })],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'update', itemId: 'portfolio-a', item: portfolio(),
        relations: { investmentIncomeIds: [] },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: null, portfolioIncomeSync: false,
      })
    })

    it('links dividends from the income side and requires an existing portfolio', async () => {
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends()], linkedAssets: [portfolio()], configCategory: { enabled: true },
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
        item: { ...dividends(), portfolioAssetId: 'portfolio-a' },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false,
        calculation: { mode: 'recurring', amount: 600, frequency: 'yearly' },
      })
      const missing = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends()], configCategory: { enabled: true },
      })
      await expect(
        mutateFinancialModel(missing.firestore, {
          ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
          item: { ...dividends(), portfolioAssetId: 'portfolio-a' },
        }),
      ).rejects.toThrow('linked investment does not exist')
    })

    it('refuses dividend sync without an active Google Sheet', async () => {
      const { firestore } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends()], linkedAssets: [portfolio()], configCategory: { enabled: true },
      })
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
          item: { ...dividends(), portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true },
        }),
      ).rejects.toThrow('requires a portfolio with an active Google Sheet')
    })

    const connectedPortfolio = () =>
      portfolio({
        valueSource: 'model',
        detail: { portfolio: { spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet/edit' } },
      })

    it('lets a Free workspace link a connected portfolio without activating the sync', async () => {
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends()], linkedAssets: [connectedPortfolio()], configCategory: { enabled: true },
        entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
        item: { ...dividends(), portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false,
        calculation: { amount: 600 },
      })
      // The portfolio is never written and only the open month of financialYears is touched.
      expect(writes.some(({ path }) => path.includes('/modelAssets/'))).toBe(false)
      expect(writes.filter(({ path }) => path.includes('/financialYears/'))).toHaveLength(1)
    })

    it('stores an explicit sync activation with Pro and an active Sheet, independent of the link', async () => {
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends({ portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false })],
        linkedAssets: [connectedPortfolio()], configCategory: { enabled: true },
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
        item: { ...dividends(), portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true,
      })
    })

    it('refuses to activate the dividend sync without Pro even with an active Sheet', async () => {
      const { firestore } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends({ portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false })],
        linkedAssets: [connectedPortfolio()], configCategory: { enabled: true }, entitlement: free,
      })
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
          item: { ...dividends(), portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true },
        }),
      ).rejects.toThrow()
    })

    it('keeps relation and last amount when the sync is switched off, also without Pro', async () => {
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [dividends({ portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true })],
        linkedAssets: [connectedPortfolio()], configCategory: { enabled: true }, entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
        item: { ...dividends(), portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false, calculation: { amount: 600 },
      })
    })

    it('unlinks a synced dividend income keeping its amount and distribution, with or without the flag', async () => {
      for (const flag of [{}, { portfolioIncomeSync: false }]) {
        const stored = dividends({
          portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true,
          calculation: { mode: 'recurring', amount: 900, frequency: 'yearly', distribution: 'march' },
        })
        const { firestore, writes } = createFirestore({
          section: 'income', collection: 'modelIncome', category: 'investments',
          items: [stored], linkedAssets: [connectedPortfolio()], configCategory: { enabled: true },
        })
        await mutateFinancialModel(firestore, {
          ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
          item: { ...stored, portfolioAssetId: null, ...flag },
        })
        expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
          portfolioAssetId: null, portfolioIncomeSync: false,
          calculation: { amount: 900, distribution: 'march' },
        })
      }
    })

    it('unlinks a synced mortgage payment keeping its amount and schedule', async () => {
      for (const flag of [{}, { mortgagePaymentSync: false }]) {
        const stored = payment({ liabilityId: 'mortgage-a', mortgagePaymentSync: true })
        const { firestore, writes } = createFirestore({
          section: 'expenses', collection: 'modelExpenses', category: 'housing',
          items: [stored], linkedLiabilities: [fullModel()],
        })
        await mutateFinancialModel(firestore, {
          ...base, section: 'expenses', operation: 'update', itemId: 'payment-a',
          item: { ...stored, liabilityId: null, ...flag },
        })
        expect(write(writes, '/modelExpenses/payment-a')).toMatchObject({
          liabilityId: null, mortgagePaymentSync: false,
          estimate: { amount: 600, frequency: 'monthly' }, monthlyAmounts: monthlyAmounts(600),
        })
      }
    })

    it('takes the amount from the portfolio when the dividend sync is activated, keeping the distribution', async () => {
      const withSummary = () => {
        const connected = connectedPortfolio()
        connected.detail.portfolio.summary = { annualDividendIncome: 1_800 }
        return connected
      }
      const stored = dividends({
        portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false, disposablePercentage: 60,
        calculation: { mode: 'recurring', amount: 600, frequency: 'yearly', distribution: 'june' },
      })
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [stored], linkedAssets: [withSummary()], configCategory: { enabled: true },
      })
      // The form sends a stale amount: the backend decides it from the portfolio.
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
        item: { ...stored, portfolioIncomeSync: true },
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioIncomeSync: true, disposablePercentage: 60,
        calculation: { mode: 'recurring', amount: 1_800, frequency: 'yearly', distribution: 'june' },
      })
    })

    it('links several rental incomes to one property and at most one property to each', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'real_estate', items: [property()],
        linkedIncome: [rental(), rental({ id: 'rental-b' }), rental({ id: 'rental-c', propertyAssetId: 'other' })],
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'update', itemId: 'property-a', item: property(),
        relations: { rentalIncomeIds: ['rental-a', 'rental-b'] },
      })
      expect(write(writes, '/modelIncome/rental-a')).toMatchObject({ propertyAssetId: 'property-a' })
      expect(write(writes, '/modelIncome/rental-b')).toMatchObject({ propertyAssetId: 'property-a' })
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'assets', operation: 'update', itemId: 'property-a', item: property(),
          relations: { rentalIncomeIds: ['rental-c'] },
        }),
      ).rejects.toThrow('already linked to another property')
    })

    const coupon = (extra = {}) =>
      dividends({ id: 'coupon-a', subcategoryId: 'bond_income', itemName: 'Coupons', ...extra })
    const interest = (extra = {}) =>
      dividends({ id: 'interest-a', subcategoryId: 'interest', itemName: 'Interest', ...extra })
    const account = () =>
      portfolio({ id: 'account-a', categoryId: 'cash', subcategoryId: 'savings_account' })

    it('links several incomes of different types to one investment', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'investment', items: [portfolio()],
        linkedIncome: [dividends(), coupon(), interest()], entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'update', itemId: 'portfolio-a', item: portfolio(),
        relations: { investmentIncomeIds: ['dividends-a', 'coupon-a', 'interest-a'] },
      })
      for (const id of ['dividends-a', 'coupon-a', 'interest-a']) {
        expect(write(writes, `/modelIncome/${id}`)).toMatchObject({
          portfolioAssetId: 'portfolio-a', portfolioIncomeSync: false,
        })
      }
    })

    it('refuses a second dividend next to a synced one, but accepts other income', async () => {
      const setup = () =>
        createFirestore({
          section: 'assets', collection: 'modelAssets', category: 'investment', items: [portfolio()],
          linkedIncome: [
            dividends({ portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true }),
            dividends({ id: 'dividends-b' }),
            coupon(),
          ],
        })
      const relate = ({ firestore }, investmentIncomeIds) =>
        mutateFinancialModel(firestore, {
          ...base, section: 'assets', operation: 'update', itemId: 'portfolio-a', item: portfolio(),
          relations: { investmentIncomeIds },
        })
      await expect(relate(setup(), ['dividends-a', 'dividends-b'])).rejects.toThrow(
        'can only have one dividend income',
      )
      const accepted = setup()
      await relate(accepted, ['dividends-a', 'coupon-a'])
      expect(write(accepted.writes, '/modelIncome/coupon-a').portfolioAssetId).toBe('portfolio-a')
      // The synced dividend was already linked: nothing of it is rewritten.
      expect(accepted.writes.some(({ path }) => path.endsWith('/modelIncome/dividends-a'))).toBe(false)
    })

    it('links interest to a Cash account and keeps its reinvested share', async () => {
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments',
        items: [interest()], linkedAssets: [account()], configCategory: { enabled: true },
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'interest-a',
        item: { ...interest(), portfolioAssetId: 'account-a', disposablePercentage: 40 },
      })
      expect(write(writes, '/modelIncome/interest-a')).toMatchObject({
        portfolioAssetId: 'account-a', portfolioIncomeSync: false, disposablePercentage: 40,
      })
    })

    it('only accepts interest on a Cash account and never syncs other income', async () => {
      const save = (item, linkedAssets) =>
        mutateFinancialModel(
          createFirestore({
            section: 'income', collection: 'modelIncome', category: 'investments',
            items: [coupon()], linkedAssets, configCategory: { enabled: true },
          }).firestore,
          { ...base, section: 'income', operation: 'update', itemId: 'coupon-a', item },
        )
      await expect(
        save({ ...coupon(), portfolioAssetId: 'account-a' }, [account()]),
      ).rejects.toThrow('cannot be linked to this type of asset')
      await expect(
        save({ ...coupon(), portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true }, [
          connectedPortfolio(),
        ]),
      ).rejects.toThrow('Only dividend income can sync')
    })

    it('rejects an incompatible income as rental or dividends', async () => {
      const { firestore } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'real_estate', items: [property()],
        linkedIncome: [dividends()],
      })
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'assets', operation: 'update', itemId: 'property-a', item: property(),
          relations: { rentalIncomeIds: ['dividends-a'] },
        }),
      ).rejects.toThrow('Only rental income')
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'assets', operation: 'update', itemId: 'property-a', item: property(),
          relations: { investmentIncomeIds: ['dividends-a'] },
        }),
      ).rejects.toThrow('cannot be linked to this type of asset')
    })

    it('links a rental income from the income side and keeps its amount', async () => {
      const { firestore, writes } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'rental', items: [rental()],
        linkedAssets: [property()], configCategory: { enabled: true }, entitlement: free,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'income', operation: 'update', itemId: 'rental-a',
        item: { ...rental(), propertyAssetId: 'property-a' },
      })
      expect(write(writes, '/modelIncome/rental-a')).toMatchObject({
        propertyAssetId: 'property-a', calculation: { mode: 'recurring', amount: 1200, frequency: 'monthly' },
      })
      const year = write(writes, `/financialYears/${currentYear()}`)
      expect(financialYearValue(year, 'income')).toBe(1200)
    })

    it('rejects a property link on income that is not rental', async () => {
      const { firestore } = createFirestore({
        section: 'income', collection: 'modelIncome', category: 'investments', items: [dividends()],
        linkedAssets: [property()], configCategory: { enabled: true },
      })
      await expect(
        mutateFinancialModel(firestore, {
          ...base, section: 'income', operation: 'update', itemId: 'dividends-a',
          item: { ...dividends(), propertyAssetId: 'property-a' },
        }),
      ).rejects.toThrow('Only rental income')
    })

    it('clears links without deleting income when a portfolio or property is deleted', async () => {
      const linked = [
        dividends({ portfolioAssetId: 'portfolio-a', portfolioIncomeSync: true }),
        rental({ propertyAssetId: 'portfolio-a' }),
      ]
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'investment',
        items: [portfolio()], linkedIncome: linked,
      })
      await mutateFinancialModel(firestore, {
        ...base, section: 'assets', operation: 'delete', itemId: 'portfolio-a',
      })
      expect(write(writes, '/modelIncome/dividends-a')).toMatchObject({
        portfolioAssetId: null, portfolioIncomeSync: false,
      })
      expect(write(writes, '/modelIncome/rental-a')).toMatchObject({ propertyAssetId: null })
      expect(writes.filter(({ deleted }) => deleted)).toHaveLength(1)
    })

    it('rejects relation payloads outside the edited item type', async () => {
      const { firestore, writes } = createFirestore({
        section: 'assets', collection: 'modelAssets', category: 'real_estate', items: [property()],
      })
      for (const relations of [{}, { unknown: 'x' }, { rentalIncomeIds: 'rental-a' }, { investmentIncomeIds: 5 }]) {
        await expect(
          mutateFinancialModel(firestore, {
            ...base, section: 'assets', operation: 'update', itemId: 'property-a', item: property(), relations,
          }),
        ).rejects.toThrow('valid financial model relationship')
      }
      expect(writes).toEqual([])
    })
  })
})

describe('Free model item limit', () => {
  const free = { tier: 'free', expiresAt: null }
  const account = (id) => ({
    id, categoryId: 'cash', subcategoryId: 'current_account', itemName: id, notes: '',
    currentValue: 10, detail: {}, ownership,
  })
  // `elsewhere` items in the other sections plus the two accounts of this one.
  const run = (operation, { elsewhere, entitlement = free, ...input }) => {
    const database = createFirestore({
      section: 'assets',
      collection: 'modelAssets',
      category: 'cash',
      items: [account('first'), account('second')],
      counts: { modelExpenses: elsewhere },
      entitlement,
    })
    const result = mutateFinancialModel(database.firestore, {
      workspaceId: 'workspace-a', userId: 'member-a', section: 'assets', operation, ...input,
    })
    return { result, writes: database.writes }
  }
  const create = (options) => run('create', { item: account('third'), ...options })

  it('accepts the hundredth item and rejects the next one without writing', async () => {
    await expect(create({ elsewhere: 97 }).result).resolves.toBeDefined()

    const full = create({ elsewhere: 98 })
    await expect(full.result).rejects.toMatchObject({
      code: 'resource-exhausted',
      details: { reason: 'model-item-limit' },
    })
    expect(full.writes).toEqual([])
  })

  it('does not limit Pro', async () => {
    await expect(
      create({ elsewhere: 500, entitlement: { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) } })
        .result,
    ).resolves.toBeDefined()
  })

  it('keeps editing and deleting available above the limit', async () => {
    const edit = run('update', { elsewhere: 500, itemId: 'first', item: account('first') })
    await expect(edit.result).resolves.toBeDefined()
    const removal = run('delete', { elsewhere: 500, itemId: 'first' })
    await expect(removal.result).resolves.toBeDefined()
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
  counts = {},
  tracking = [],
  financialYear: initialFinancialYear = null,
  withoutFinancialYear = false,
  entitlement = { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000) },
}) {
  items = items.map(detailed)
  linkedAssets = linkedAssets.map(detailed)
  linkedLiabilities = linkedLiabilities.map(detailed)
  linkedIncome = linkedIncome.map(detailed)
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
      count() {
        return { path, id: value.id, kind: 'count' }
      },
    }
    return value
  }

  function snapshotFor(target) {
    if (target.kind === 'count') {
      return { data: () => ({ count: counts[target.id] || 0 }) }
    }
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
    if (target.path === 'workspaces/workspace-a/expenseTracking') return querySnapshot(tracking)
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
