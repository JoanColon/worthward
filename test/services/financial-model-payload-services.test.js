import { beforeEach, describe, expect, it, vi } from 'vitest'

const { updateFinancialModelItem } = vi.hoisted(() => ({
  updateFinancialModelItem: vi.fn(async (_workspaceId, _section, _itemId, item) => ({ item })),
}))

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(),
  where: vi.fn(),
  writeBatch: vi.fn(),
}))

vi.mock('@/firebase/firebase', () => ({ db: {} }))

vi.mock('@/services/firebase/financial-model-mutations.service', () => ({
  createFinancialModelItem: vi.fn(),
  deleteFinancialModelCategory: vi.fn(),
  deleteFinancialModelItem: vi.fn(),
  updateFinancialModelItem,
}))

import { updateAsset } from '../../src/services/firebase/assets.service.js'
import { updateExpense } from '../../src/services/firebase/expenses.service.js'
import { updateIncome } from '../../src/services/firebase/income.service.js'
import { updateLiability } from '../../src/services/firebase/liabilities.service.js'

const ownership = {
  mode: 'single',
  shares: [{ memberId: 'member-a', percentage: 100 }],
}

describe('financial model service payloads', () => {
  beforeEach(() => updateFinancialModelItem.mockClear())

  it('canonicalizes assets before updating them', async () => {
    await updateAsset(
      'workspace-a',
      'asset-a',
      {
        categoryId: 'cash',
        subcategoryId: 'current_account',
        itemName: '  Savings  ',
        notes: '  Main cash reserve  ',
        currentValue: '100.126',
        ownership,
        valueSource: 'manual',
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith('workspace-a', 'assets', 'asset-a', {
      categoryId: 'cash',
      subcategoryId: 'current_account',
      itemName: 'Savings',
      notes: 'Main cash reserve',
      currentValue: 100.13,
      ownership,
      valueSource: 'manual',
    })
  })

  it('canonicalizes a Cash Layer 3 model without changing the recorded balance', async () => {
    await updateAsset(
      'workspace-a',
      'asset-a',
      {
        categoryId: 'cash',
        subcategoryId: 'savings_account',
        itemName: 'Savings',
        notes: '',
        currentValue: 20_000,
        ownership,
        detail: { cash: { schemaVersion: 1, annualReturnPercent: '-1.5' } },
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'assets',
      'asset-a',
      expect.objectContaining({
        currentValue: 20_000,
        valueSource: 'manual',
        detail: { cash: { schemaVersion: 1, annualReturnPercent: -1.5 } },
      }),
    )
  })

  it('leaves effective property valuation to the entitlement-aware backend', async () => {
    const realEstate = {
      schemaVersion: 2,
      purchasePrice: 134_000,
      purchaseDate: '2022-04-01',
      annualAppreciationRate: 2.5,
    }

    await updateAsset(
      'workspace-a',
      'property-a',
      {
        categoryId: 'real_estate',
        subcategoryId: 'land',
        itemName: 'Land',
        notes: '',
        currentValue: 134_000,
        detail: { realEstate },
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'assets',
      'property-a',
      expect.objectContaining({
        currentValue: 134_000,
        valueSource: 'model',
        detail: { realEstate },
      }),
    )
  })

  it('canonicalizes a real estate model and mortgage link', async () => {
    await updateAsset(
      'workspace-a',
      'property-a',
      {
        categoryId: 'real_estate',
        subcategoryId: 'primary_home',
        itemName: 'Home',
        notes: '',
        currentValue: 350_000,
        mortgageLiabilityId: ' mortgage-a ',
        detail: {
          realEstate: {
            schemaVersion: 2,
            purchasePrice: '350000',
            purchaseDate: '2020-01-15',
            annualAppreciationRate: '-1.5',
          },
        },
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'assets',
      'property-a',
      expect.objectContaining({
        mortgageLiabilityId: 'mortgage-a',
        detail: {
          realEstate: {
            schemaVersion: 2,
            purchasePrice: 350000,
            purchaseDate: '2020-01-15',
            annualAppreciationRate: -1.5,
          },
        },
      }),
    )
  })

  it.each([undefined, 1, 3])(
    'rejects a real estate model with schemaVersion %s',
    async (schemaVersion) => {
      await expect(
        updateAsset(
          'workspace-a',
          'property-a',
          {
            categoryId: 'real_estate',
            subcategoryId: 'primary_home',
            itemName: 'Home',
            notes: '',
            currentValue: 350_000,
            detail: { realEstate: { schemaVersion, annualAppreciationRate: 2 } },
            ownership,
          },
          ['member-a'],
        ),
      ).rejects.toThrow('Unsupported real estate model version')
    },
  )

  it('canonicalizes liabilities before updating them', async () => {
    await updateLiability(
      'workspace-a',
      'liability-a',
      {
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: '  Home loan  ',
        notes: '  Main home  ',
        balance: '999.999',
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'liabilities',
      'liability-a',
      {
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: 'Home loan',
        notes: 'Main home',
        balance: 1000,
        ownership,
        valueSource: 'manual',
      },
    )
  })

  it('canonicalizes mortgage Layer 3 details', async () => {
    await updateLiability(
      'workspace-a',
      'mortgage-a',
      {
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: 'Home loan',
        notes: '',
        balance: 146_230,
        ownership,
        detail: {
          mortgage: {
            schemaVersion: 2,
            originalPrincipal: '220000',
            annualInterestRate: '2.41',
            monthlyPayment: '812',
            startDate: '2013-03-01',
            termMonths: '360',
            balanceAnchor: { amount: '146230', date: '2026-11-15' },
          },
        },
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'liabilities',
      'mortgage-a',
      expect.objectContaining({
        balance: 146_230,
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
            balanceAnchor: { amount: 146_230, date: '2026-11-15' },
          },
        },
      }),
    )
  })

  it('rejects unsupported mortgage model versions', async () => {
    await expect(
      updateLiability(
        'workspace-a',
        'mortgage-a',
        {
          categoryId: 'mortgage',
          subcategoryId: 'mortgage',
          itemName: 'Home loan',
          notes: '',
          balance: 146_230,
          ownership,
          detail: { mortgage: { schemaVersion: 1 } },
        },
        ['member-a'],
      ),
    ).rejects.toThrow('Only mortgage model version 2 is supported')
    expect(updateFinancialModelItem).not.toHaveBeenCalled()
  })

  it('passes the selected mortgage expense as relationship metadata', async () => {
    await updateLiability(
      'workspace-a',
      'mortgage-a',
      {
        categoryId: 'mortgage',
        subcategoryId: 'mortgage',
        itemName: 'Home loan',
        notes: '',
        balance: 100_000,
        ownership,
      },
      ['member-a'],
      { mortgageAssetId: ' property-a ', mortgageExpenseId: ' expense-a ' },
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'liabilities',
      'mortgage-a',
      expect.any(Object),
      { mortgageAssetId: 'property-a', mortgageExpenseId: 'expense-a' },
    )
  })

  it('canonicalizes income before updating it', async () => {
    await updateIncome(
      'workspace-a',
      'income-a',
      {
        categoryId: 'employment',
        subcategoryId: 'salary',
        itemName: '  Salary  ',
        notes: '  Main employment  ',
        calculation: {
          mode: 'annual_salary',
          annualAmount: '42000.126',
          paymentsPerYear: '12',
        },
        entryMode: 'simple',
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith('workspace-a', 'income', 'income-a', {
      categoryId: 'employment',
      subcategoryId: 'salary',
      itemName: 'Salary',
      notes: 'Main employment',
      calculation: { mode: 'annual_salary', annualAmount: 42000.13, paymentsPerYear: 12 },
      disposablePercentage: 100,
      entryMode: 'simple',
      ownership,
      portfolioAssetId: null,
      propertyAssetId: null,
    })
  })

  it('sends link changes of other documents as relations and own references with the item', async () => {
    await updateAsset(
      'workspace-a',
      'property-a',
      {
        categoryId: 'real_estate',
        subcategoryId: 'rental_property',
        itemName: 'Flat',
        notes: '',
        currentValue: 145000,
        ownership,
        valueSource: 'manual',
        mortgageLiabilityId: 'mortgage-a',
        relations: { rentalIncomeIds: ['rent-a', 'rent-a', ' '], ignored: 'x' },
      },
      ['member-a'],
    )
    expect(updateFinancialModelItem).toHaveBeenLastCalledWith(
      'workspace-a',
      'assets',
      'property-a',
      expect.objectContaining({ mortgageLiabilityId: 'mortgage-a' }),
      { rentalIncomeIds: ['rent-a'] },
    )
    await updateIncome(
      'workspace-a',
      'rent-a',
      {
        categoryId: 'rental',
        subcategoryId: 'residential_rent',
        itemName: 'Rent',
        notes: '',
        calculation: { mode: 'recurring', amount: 1200, frequency: 'monthly' },
        propertyAssetId: 'property-a',
        portfolioAssetId: 'ignored',
        ownership,
      },
      ['member-a'],
    )
    expect(updateFinancialModelItem).toHaveBeenLastCalledWith(
      'workspace-a',
      'income',
      'rent-a',
      expect.objectContaining({ propertyAssetId: 'property-a', portfolioAssetId: null }),
    )
  })

  it('preserves a portfolio link for dividend income', async () => {
    await updateIncome(
      'workspace-a',
      'income-a',
      {
        categoryId: 'investments',
        subcategoryId: 'dividends',
        itemName: 'Broker dividends',
        notes: '',
        calculation: { mode: 'recurring', amount: '682.47', frequency: 'yearly' },
        disposablePercentage: 65,
        portfolioAssetId: 'portfolio-a',
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'income',
      'income-a',
      expect.objectContaining({
        portfolioAssetId: 'portfolio-a',
        disposablePercentage: 65,
        calculation: { mode: 'recurring', amount: 682.47, frequency: 'yearly' },
      }),
    )
  })

  it('keeps the link and the available percentage of any investment income, without a sync', async () => {
    await updateIncome(
      'workspace-a',
      'income-a',
      {
        categoryId: 'investments',
        subcategoryId: 'bond_income',
        itemName: 'Coupons',
        notes: '',
        calculation: { mode: 'recurring', amount: 1000, frequency: 'yearly' },
        disposablePercentage: 30,
        portfolioAssetId: 'bonds-a',
        portfolioIncomeSync: true,
        ownership,
      },
      ['member-a'],
    )
    const saved = updateFinancialModelItem.mock.lastCall[3]
    expect(saved).toMatchObject({ portfolioAssetId: 'bonds-a', disposablePercentage: 30 })
    expect(saved).not.toHaveProperty('portfolioIncomeSync')
  })

  it('ignores an available-income percentage outside investment income', async () => {
    await updateIncome(
      'workspace-a',
      'income-a',
      {
        categoryId: 'employment',
        subcategoryId: 'salary',
        itemName: 'Salary',
        notes: '',
        calculation: { mode: 'annual_salary', annualAmount: 42000, paymentsPerYear: 12 },
        disposablePercentage: 25,
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'income',
      'income-a',
      expect.objectContaining({ disposablePercentage: 100 }),
    )
  })

  it('preserves the simple entry mode when updating an expense', async () => {
    await updateExpense(
      'workspace-a',
      'expense-a',
      {
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: '  Housing  ',
        notes: '',
        estimate: { amount: '1000', frequency: 'monthly' },
        monthlyAmounts: null,
        variability: 'variable',
        recurrence: 'recurring',
        necessity: null,
        entryMode: 'simple',
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'expenses',
      'expense-a',
      expect.objectContaining({
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Housing',
        estimate: { amount: 1000, frequency: 'monthly' },
        entryMode: 'simple',
        ownership,
      }),
    )
  })

  it('keeps the Unclassified level and never adds it to ordinary expenses', async () => {
    const expense = {
      categoryId: 'food',
      subcategoryId: 'food_unclassified',
      itemName: 'General',
      notes: '',
      estimate: { amount: 100, frequency: 'monthly' },
      monthlyAmounts: null,
      variability: 'variable',
      recurrence: 'recurring',
      necessity: 'essential',
      entryMode: 'detailed',
      ownership,
    }
    await updateExpense(
      'workspace-a',
      'expense-a',
      { ...expense, isUnclassified: true, unclassifiedLevel: 'category' },
      ['member-a'],
    )
    expect(updateFinancialModelItem).toHaveBeenLastCalledWith(
      'workspace-a',
      'expenses',
      'expense-a',
      expect.objectContaining({ isUnclassified: true, unclassifiedLevel: 'category' }),
    )

    await updateExpense('workspace-a', 'expense-a', { ...expense, unclassifiedLevel: 'category' }, [
      'member-a',
    ])
    const ordinary = updateFinancialModelItem.mock.calls.at(-1)[3]
    expect(ordinary).not.toHaveProperty('isUnclassified')
    expect(ordinary).not.toHaveProperty('unclassifiedLevel')
  })

  it('preserves a mortgage link on a mortgage expense', async () => {
    await updateExpense(
      'workspace-a',
      'expense-a',
      {
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Mortgage payment',
        entryMode: 'detailed',
        notes: '',
        estimate: { amount: 800, frequency: 'monthly' },
        monthlyAmounts: null,
        variability: 'fixed',
        recurrence: 'recurring',
        necessity: 'essential',
        liabilityId: 'mortgage-a',
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'expenses',
      'expense-a',
      expect.objectContaining({ liabilityId: 'mortgage-a' }),
    )
  })

  it('sends an explicit false sync when a payment is unlinked', async () => {
    await updateExpense(
      'workspace-a',
      'expense-a',
      {
        categoryId: 'housing',
        subcategoryId: 'mortgage_rent',
        itemName: 'Mortgage payment',
        entryMode: 'detailed',
        notes: '',
        estimate: { amount: 800, frequency: 'monthly' },
        monthlyAmounts: null,
        variability: 'fixed',
        recurrence: 'recurring',
        necessity: 'essential',
        liabilityId: null,
        mortgagePaymentSync: false,
        ownership,
      },
      ['member-a'],
    )

    expect(updateFinancialModelItem).toHaveBeenCalledWith(
      'workspace-a',
      'expenses',
      'expense-a',
      expect.objectContaining({ liabilityId: null, mortgagePaymentSync: false }),
    )
  })
})
