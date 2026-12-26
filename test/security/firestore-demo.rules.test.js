import { buildFinancialYearFixture } from '../support/financial-year-fixture.js'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { mutateExpenseTracking } from '../../functions/features/expense-tracking/service.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import { madridToday } from '../../functions/features/financial-years/service.js'

const currentYear = () => Number(madridToday().slice(0, 4))
const currentMonth = () => madridToday().slice(5, 7)
import { categoryPreviewState } from '../../functions/shared/core/breakdown.js'
import { buildMonthlyExpenseSchedule } from '../../functions/shared/expenses/calculations.js'
import { expenseReviewState } from '../../functions/shared/expenses/review.js'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'

const DEMO_WORKSPACE_ID = 'worthward_demo'
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
let environment
let adminApp
let adminFirestore
const requireFunctions = createRequire(new URL('../../functions/package.json', import.meta.url))
const { initializeApp, deleteApp } = requireFunctions('firebase-admin/app')
const { getFirestore } = requireFunctions('firebase-admin/firestore')

describe.skipIf(!hasEmulator)('Firestore demo workspace rules', () => {
  beforeAll(async () => {
    const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':')
    environment = await initializeTestEnvironment({
      projectId: 'worthward-rules-test',
      firestore: {
        host,
        port: Number(port),
        rules: readFileSync('firestore.rules', 'utf8'),
      },
    })
    adminApp = initializeApp({ projectId: 'worthward-rules-test' }, 'expense-transaction-tests')
    adminFirestore = getFirestore(adminApp)
  })

  beforeEach(async () => {
    await environment.clearFirestore()
    await environment.withSecurityRulesDisabled(async (context) => {
      const firestore = context.firestore()
      await setDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID), {
        memberIds: ['alex-demo', 'emma-demo'],
        members: {},
        milestoneTracking: { active: true },
      })
      await setDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'financialYears', '2026'), {
        schemaVersion: 2,
      })
      await setDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'achievements', 'safety_1'), {
        status: 'achieved',
      })
      await setDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'modelConfig', 'assets'), {
        setupCompleted: true,
      })
      await setDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'modelAssets', 'cash'), {
        currentValue: 1000,
      })
      await setDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'expenseTracking', '2026-11'), {
        schemaVersion: 2,
        entries: [],
        reconciliation: {},
      })
      await setDoc(doc(firestore, 'workspaces', 'ordinary'), {
        memberIds: ['member'],
        milestoneTracking: { active: false },
        entitlement: { tier: 'free' },
      })
      await setDoc(doc(firestore, 'users', 'member', 'private', 'trial'), {
        startedAt: new Date('2026-11-01T00:00:00Z'),
        expiresAt: new Date('2026-12-01T00:00:00Z'),
      })
    })
  })

  afterAll(async () => {
    await environment?.cleanup()
    if (adminApp) await deleteApp(adminApp)
  })

  test.each(['createEntry', 'setReconciliation'])(
    'serializes Delete against %s without orphan references',
    async (operation) => {
      const workspaceRef = adminFirestore.collection('workspaces').doc('ordinary')
      const ownership = { mode: 'single', shares: [{ memberId: 'member', percentage: 100 }] }
      const item = {
        id: 'car-1',
        categoryId: 'transportation',
        subcategoryId: 'fuel_charging',
        itemName: 'Car 1',
        notes: '',
        entryMode: 'detailed',
        estimate: { amount: 120, frequency: 'monthly' },
        monthlyAmounts: Object.fromEntries(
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
          ].map((month) => [month, 120]),
        ),
        variability: 'variable',
        recurrence: 'recurring',
        necessity: 'essential',
        ownership,
      }
      const config = {
        schemaVersion: 1,
        setupCompleted: true,
        categories: { transportation: { enabled: true } },
      }
      const year = currentYear()
      const period = `${year}-${currentMonth()}`
      const financialYear = buildFinancialYearFixture(
        {},
        { year, config: { expenses: config }, expenses: [item], sections: ['expenses'] },
      )
      await Promise.all([
        workspaceRef.collection('modelExpenses').doc(item.id).set(item),
        workspaceRef.collection('modelConfig').doc('expenses').set(config),
        workspaceRef
          .collection('modelConfig')
          .doc('expenseTracking')
          .set({ schemaVersion: 2, enabledSubcategories: ['fuel_charging'] }),
        workspaceRef.collection('financialYears').doc(String(year)).set(financialYear),
      ])
      const results = await Promise.allSettled([
        mutateFinancialModel(adminFirestore, {
          workspaceId: 'ordinary',
          userId: 'member',
          section: 'expenses',
          operation: 'delete',
          itemId: item.id,
        }),
        mutateExpenseTracking(adminFirestore, {
          workspaceId: 'ordinary',
          userId: 'member',
          period,
          operation,
          entry: { itemId: item.id, amount: 135, date: `${period}-10`, notes: '', ownership },
          decisions: { [item.id]: 'tracked' },
          expected: expenseReviewState({
            financialMonth: financialYear.months[currentMonth()],
            trackingMonth: null,
            modelItems: [item],
            config,
            enabledSubcategories: ['fuel_charging'],
          }),
          confirmedZeroItemIds: [item.id],
        }),
      ])
      expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
      const [model, tracking] = await Promise.all([
        workspaceRef.collection('modelExpenses').doc(item.id).get(),
        workspaceRef.collection('expenseTracking').doc(period).get(),
      ])
      const referenced =
        (tracking.data()?.entries || []).some(({ itemId }) => itemId === item.id) ||
        Object.hasOwn(tracking.data()?.reconciliation || {}, item.id)
      expect(model.exists).toBe(referenced)
    },
    30000,
  )

  test('denies unauthenticated demo reads', async () => {
    const firestore = environment.unauthenticatedContext().firestore()
    await assertFails(getDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID)))
    await assertFails(
      getDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'modelAssets', 'cash')),
    )
  })

  test.each(['another-review', 'record-correction'])(
    'serializes a confirmed review against %s without losing financial consistency',
    async (kind) => {
      const ref = adminFirestore.collection('workspaces').doc('ordinary')
      const year = currentYear()
      const key = currentMonth()
      const period = `${year}-${key}`
      const ownership = { mode: 'single', shares: [{ memberId: 'member', percentage: 100 }] }
      const expense = {
        id: 'car',
        categoryId: 'transportation',
        subcategoryId: 'fuel_charging',
        itemName: 'Car',
        notes: '',
        estimate: { amount: 120, frequency: 'monthly' },
        monthlyAmounts: buildMonthlyExpenseSchedule({ amount: 120, frequency: 'monthly' }),
        entryMode: 'detailed',
        variability: 'variable',
        recurrence: 'recurring',
        necessity: 'essential',
        liabilityId: null,
        ownership,
      }
      const config = {
        schemaVersion: 1,
        setupCompleted: true,
        categories: { transportation: { enabled: true } },
      }
      const month = {
        schemaVersion: 2,
        entries: [
          {
            id: 'entry',
            itemId: 'car',
            amount: 135,
            date: new Date(`${period}-10T12:00:00Z`),
            notes: '',
            ownership,
          },
        ],
        reconciliation: {
          car: { decision: 'model' },
        },
      }
      const financialYear = buildFinancialYearFixture(
        {},
        {
          year,
          config: { expenses: config },
          expenses: [expense],
          sections: ['expenses'],
          trackingMonths: { [key]: month },
        },
      )
      await Promise.all([
        ref.collection('modelExpenses').doc('car').set(expense),
        ref.collection('modelConfig').doc('expenses').set(config),
        ref
          .collection('modelConfig')
          .doc('expenseTracking')
          .set({ schemaVersion: 2, enabledSubcategories: ['fuel_charging'] }),
        ref.collection('expenseTracking').doc(period).set(month),
        ref.collection('financialYears').doc(String(year)).set(financialYear),
      ])
      const expected = expenseReviewState({
        financialMonth: financialYear.months[key],
        trackingMonth: month,
        modelItems: [expense],
        config,
        enabledSubcategories: ['fuel_charging'],
      })
      const review = {
        workspaceId: 'ordinary',
        userId: 'member',
        period,
        operation: 'setReconciliation',
        decisions: { car: 'tracked' },
        expected,
      }
      const other =
        kind === 'another-review'
          ? { ...review, decisions: { car: 'combined' } }
          : {
              workspaceId: 'ordinary',
              userId: 'member',
              period,
              operation: 'updateEntry',
              entryId: 'entry',
              entry: {
                itemId: 'car',
                amount: 145,
                date: `${period}-10`,
                notes: 'Corrected',
                ownership,
              },
            }
      const results = await Promise.allSettled([
        mutateExpenseTracking(adminFirestore, review),
        mutateExpenseTracking(adminFirestore, other),
      ])
      const [savedMonth, savedYear] = await Promise.all([
        ref.collection('expenseTracking').doc(period).get(),
        ref.collection('financialYears').doc(String(year)).get(),
      ])
      const state = savedMonth.data().reconciliation.car
      const amount = savedMonth.data().entries[0].amount
      const item =
        savedYear.data().months[key].expenses.categories.transportation.subcategories.fuel_charging
          .items.car
      expect(item.estimated).toBe(120)
      expect(item.effective).toBe(
        state.decision === 'model' ? 120 : state.decision === 'tracked' ? amount : 120 + amount,
      )
      if (kind === 'another-review') {
        expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
        expect(results.find(({ status }) => status === 'rejected').reason.message).toContain(
          'stale-review-preview',
        )
        expect(['tracked', 'combined']).toContain(state.decision)
        expect(Object.keys(state)).toEqual(['decision'])
      } else {
        expect(results[1].status).toBe('fulfilled')
        expect(Object.keys(state)).toEqual(['decision'])
        expect(amount).toBe(145)
      }
    },
    30000,
  )

  test('owns tracking preferences on the server and preserves concurrent independent activations', async () => {
    const workspaceRef = adminFirestore.collection('workspaces').doc('ordinary')
    const year = currentYear()
    const ownership = { mode: 'single', shares: [{ memberId: 'member', percentage: 100 }] }
    // Tracker only switches preferences: the eligible Planning expenses must already exist.
    const planned = [
      ['groceries-item', 'food', 'groceries'],
      ['fuel-item', 'transportation', 'fuel_charging'],
    ].map(([id, categoryId, subcategoryId]) => ({
      id,
      categoryId,
      subcategoryId,
      itemName: subcategoryId,
      notes: '',
      estimate: { amount: 120, frequency: 'monthly' },
      monthlyAmounts: buildMonthlyExpenseSchedule({ amount: 120, frequency: 'monthly' }),
      ownership,
      variability: 'variable',
      recurrence: 'recurring',
      necessity: 'essential',
      entryMode: 'detailed',
      liabilityId: null,
    }))
    const config = {
      schemaVersion: 1,
      setupCompleted: true,
      categories: { food: { enabled: true }, transportation: { enabled: true } },
    }
    await Promise.all([
      workspaceRef.collection('modelConfig').doc('expenses').set(config),
      workspaceRef
        .collection('financialYears')
        .doc(String(year))
        .set(
          buildFinancialYearFixture(
            {},
            { year, config: { expenses: config }, expenses: planned, sections: ['expenses'] },
          ),
        ),
      ...planned.map((item) => workspaceRef.collection('modelExpenses').doc(item.id).set(item)),
    ])
    const member = environment.authenticatedContext('member').firestore()
    await assertFails(
      setDoc(doc(member, 'workspaces', 'ordinary', 'modelConfig', 'expenseTracking'), {
        schemaVersion: 2,
        enabledSubcategories: ['groceries'],
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await Promise.all(
      ['groceries', 'fuel_charging', 'groceries'].map((subcategoryId) =>
        mutateFinancialModel(adminFirestore, {
          workspaceId: 'ordinary',
          userId: 'member',
          section: 'expenses',
          operation: 'configureExpenseTracking',
          planning: { subcategoryId, enabled: true },
        }),
      ),
    )
    expect(
      (await workspaceRef.collection('modelConfig').doc('expenseTracking').get())
        .data()
        .enabledSubcategories.sort(),
    ).toEqual(['fuel_charging', 'groceries'])
    expect((await workspaceRef.collection('modelExpenses').get()).size).toBe(2)
    await assertFails(
      updateDoc(doc(member, 'workspaces', 'ordinary', 'modelConfig', 'expenseTracking'), {
        enabledSubcategories: [],
      }),
    )
  }, 30000)

  test('makes expense onboarding server-owned and serializes concurrent setup and breakdown', async () => {
    const workspaceRef = adminFirestore.collection('workspaces').doc('ordinary')
    const year = currentYear()
    await workspaceRef
      .collection('financialYears')
      .doc(String(year))
      .set(buildFinancialYearFixture({}, { year, sections: ['expenses'] }))
    const member = environment.authenticatedContext('member').firestore()
    await assertFails(
      setDoc(doc(member, 'workspaces', 'ordinary', 'modelConfig', 'expenses'), {
        schemaVersion: 1,
        setupCompleted: true,
        categories: { food: { enabled: true } },
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    const input = {
      workspaceId: 'ordinary',
      userId: 'member',
      section: 'expenses',
      operation: 'setupExpenses',
      planning: { categoryIds: ['food'] },
    }
    const setup = await Promise.allSettled([
      mutateFinancialModel(adminFirestore, input),
      mutateFinancialModel(adminFirestore, input),
    ])
    expect(setup.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    const config = (await workspaceRef.collection('modelConfig').doc('expenses').get()).data()
    const items = (await workspaceRef.collection('modelExpenses').get()).docs.map((document) => ({
      id: document.id,
      ...document.data(),
    }))
    expect(items).toHaveLength(1)
    const source = items[0]
    const estimate = { amount: 120, frequency: 'monthly' }
    const known = {
      ...source,
      subcategoryId: 'restaurants_takeaway',
      itemName: 'Restaurants',
      estimate,
      monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
    }
    delete known.id
    delete known.createdAt
    delete known.updatedAt
    const breakdown = {
      ...input,
      operation: 'breakdownExpense',
      itemId: source.id,
      planning: { expected: categoryPreviewState(items, config), items: [known] },
    }
    const results = await Promise.allSettled([
      mutateFinancialModel(adminFirestore, breakdown),
      mutateFinancialModel(adminFirestore, breakdown),
    ])
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(results.find(({ status }) => status === 'rejected').reason.message).toContain(
      'stale-preview',
    )
    const after = await workspaceRef.collection('modelExpenses').get()
    expect(after.size).toBe(2)
    expect(
      after.docs.find((document) => document.id === source.id).data().monthlyAmounts.july,
    ).toBe(0)
  }, 30000)

  test('allows authenticated reads only for supported demo documents', async () => {
    const firestore = environment.authenticatedContext('viewer').firestore()
    const readablePaths = [
      ['workspaces', DEMO_WORKSPACE_ID],
      ['workspaces', DEMO_WORKSPACE_ID, 'financialYears', '2026'],
      ['workspaces', DEMO_WORKSPACE_ID, 'achievements', 'safety_1'],
      ['workspaces', DEMO_WORKSPACE_ID, 'modelConfig', 'assets'],
      ['workspaces', DEMO_WORKSPACE_ID, 'modelAssets', 'cash'],
      ['workspaces', DEMO_WORKSPACE_ID, 'expenseTracking', '2026-11'],
    ]
    for (const path of readablePaths) await assertSucceeds(getDoc(doc(firestore, ...path)))

    await assertFails(
      getDoc(doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, 'privateData', 'secret')),
    )
  })

  test('denies every client write shape in the demo workspace', async () => {
    const firestore = environment.authenticatedContext('viewer').firestore()
    const workspace = doc(firestore, 'workspaces', DEMO_WORKSPACE_ID)
    await assertFails(updateDoc(workspace, { milestoneTracking: { active: false } }))
    await assertFails(deleteDoc(workspace))

    const targets = [
      ['financialYears', '2026'],
      ['achievements', 'safety_1'],
      ['modelConfig', 'assets'],
      ['modelAssets', 'cash'],
      ['modelLiabilities', 'mortgage'],
      ['modelIncome', 'salary'],
      ['modelExpenses', 'rent'],
      ['expenseTracking', '2026-11'],
    ]
    for (const [collection, id] of targets) {
      const target = doc(firestore, 'workspaces', DEMO_WORKSPACE_ID, collection, id)
      await assertFails(setDoc(target, { blocked: true }, { merge: true }))
      await assertFails(deleteDoc(target))
    }
  })

  test('preserves ordinary member access and denies non-members', async () => {
    const member = environment.authenticatedContext('member').firestore()
    const outsider = environment.authenticatedContext('outsider').firestore()
    const workspace = doc(member, 'workspaces', 'ordinary')

    await assertSucceeds(getDoc(workspace))
    await assertSucceeds(
      updateDoc(workspace, {
        milestoneTracking: { active: true },
        updatedAt: serverTimestamp(),
      }),
    )
    await assertSucceeds(
      setDoc(doc(member, 'workspaces', 'ordinary', 'modelConfig', 'whatIf'), {
        schemaVersion: 2,
        discretionaryReductionPercent: 10,
        extraMonthlySavings: 0,
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await assertFails(getDoc(doc(outsider, 'workspaces', 'ordinary')))
    await assertFails(
      setDoc(doc(outsider, 'workspaces', 'ordinary', 'expenseTracking', '2026-11'), {
        total: 0,
      }),
    )
  })

  test('accepts Your Strategy scenarios of version 3 only, and only with Pro', async () => {
    const path = ['workspaces', 'pro-ws']
    await environment.withSecurityRulesDisabled((context) =>
      setDoc(doc(context.firestore(), ...path), {
        memberIds: ['member'],
        entitlement: { tier: 'pro', expiresAt: new Date('2099-01-01T00:00:00Z') },
      }),
    )
    const member = environment.authenticatedContext('member').firestore()
    const strategies = (schemaVersion) => ({
      schemaVersion,
      activeScenarioId: 'plan',
      scenarios: [{ id: 'plan', assumptions: { stockMarket: { appreciationPercent: 5 } } }],
      updatedAt: serverTimestamp(),
      updatedBy: 'member',
    })
    const reference = doc(member, ...path, 'modelConfig', 'whatIfStrategies')
    // An older app still writes version 2: it must never overwrite a migrated document.
    await assertFails(setDoc(reference, strategies(2)))
    await assertSucceeds(setDoc(reference, strategies(3)))
    await assertFails(setDoc(reference, strategies(2)))
    await assertFails(
      setDoc(
        doc(member, 'workspaces', 'ordinary', 'modelConfig', 'whatIfStrategies'),
        strategies(3),
      ),
    )
  })

  test('accepts Retirement scenarios only from members of a Pro workspace, never in the demo', async () => {
    await environment.withSecurityRulesDisabled((context) =>
      setDoc(doc(context.firestore(), 'workspaces', 'pro-ws'), {
        memberIds: ['member'],
        entitlement: { tier: 'pro', expiresAt: new Date('2099-01-01T00:00:00Z') },
      }),
    )
    const member = environment.authenticatedContext('member').firestore()
    const outsider = environment.authenticatedContext('outsider').firestore()
    const reference = (firestore, workspaceId) =>
      doc(firestore, 'workspaces', workspaceId, 'modelConfig', 'retirementScenarios')
    const scenario = { id: 'a', name: 'A', strategyScenarioId: 'plan', hypotheses: {} }
    const scenarios = (extra = {}, updatedBy = 'member') => ({
      schemaVersion: 1,
      activeScenarioId: 'a',
      scenarios: [scenario],
      updatedAt: serverTimestamp(),
      updatedBy,
      ...extra,
    })
    await assertSucceeds(setDoc(reference(member, 'pro-ws'), scenarios()))
    await assertSucceeds(getDoc(reference(member, 'pro-ws')))
    await assertFails(getDoc(reference(outsider, 'pro-ws')))
    await assertFails(setDoc(reference(outsider, 'pro-ws'), scenarios({}, 'outsider')))
    await assertFails(setDoc(reference(member, 'ordinary'), scenarios()))
    await assertFails(setDoc(reference(member, 'worthward_demo'), scenarios()))
    for (const invalid of [
      { schemaVersion: 2 },
      { scenarios: [] },
      { scenarios: Array(11).fill(scenario) },
      { results: [] },
      { updatedBy: 'other' },
    ]) {
      await assertFails(setDoc(reference(member, 'pro-ws'), scenarios(invalid)))
    }
    await assertFails(deleteDoc(reference(member, 'pro-ws')))
  })

  test('never lets a member write the category configuration of assets, liabilities or income', async () => {
    const member = environment.authenticatedContext('member').firestore()
    const valid = {
      schemaVersion: 1,
      setupCompleted: true,
      categories: { cash: { enabled: true } },
      updatedAt: serverTimestamp(),
      updatedBy: 'member',
    }
    const invalidCategories = [
      { cash: { enabled: false } },
      { cash: { enabled: true, manualValue: 10 } },
      {
        cash: {
          enabled: true,
          ownership: { mode: 'single', shares: [{ memberId: 'ghost', percentage: 100 }] },
        },
      },
    ]
    for (const configId of ['assets', 'liabilities', 'income']) {
      const reference = doc(member, 'workspaces', 'ordinary', 'modelConfig', configId)
      await assertFails(setDoc(reference, valid))
      for (const categories of invalidCategories) {
        await assertFails(setDoc(reference, { ...valid, categories }))
        await assertFails(
          updateDoc(reference, { categories, updatedAt: serverTimestamp(), updatedBy: 'member' }),
        )
      }
    }
  })

  test('rejects malformed direct financial documents from workspace members', async () => {
    const member = environment.authenticatedContext('member').firestore()
    const workspacePath = ['workspaces', 'ordinary']

    await assertFails(
      setDoc(doc(member, ...workspacePath, 'modelConfig', 'unknown'), {
        schemaVersion: 1,
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await assertFails(
      setDoc(doc(member, ...workspacePath, 'modelConfig', 'assets'), {
        schemaVersion: 1,
        setupCompleted: true,
        categories: {},
        unexpected: true,
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await assertFails(
      setDoc(doc(member, ...workspacePath, 'expenseTracking', 'not-a-period'), {
        year: 2026,
        month: 11,
        categories: {},
        reconciliation: {},
        total: 0,
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await assertFails(
      setDoc(doc(member, ...workspacePath, 'expenseTracking', '2026-11'), {
        year: 2026,
        month: 11,
        categories: [],
        reconciliation: {},
        total: -1,
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await assertFails(
      setDoc(doc(member, ...workspacePath, 'achievements', 'invented_milestone'), {
        milestoneId: 'invented_milestone',
        family: 'freedom',
        status: 'achieved',
        achievedAt: serverTimestamp(),
        achievedValue: 5,
      }),
    )
  })

  test('rejects direct canonical tracking writes and allows achievement documents', async () => {
    const member = environment.authenticatedContext('member').firestore()

    await assertFails(
      setDoc(doc(member, 'workspaces', 'ordinary', 'expenseTracking', '2026-11'), {
        schemaVersion: 2,
        entries: [],
        reconciliation: {},
        updatedAt: serverTimestamp(),
        updatedBy: 'member',
      }),
    )
    await assertSucceeds(
      setDoc(doc(member, 'workspaces', 'ordinary', 'achievements', 'freedom_5_years'), {
        milestoneId: 'freedom_5_years',
        family: 'freedom',
        status: 'pending',
        qualifiedAt: serverTimestamp(),
        qualifiedValue: 4.5,
      }),
    )
  })

  test('prevents persisting the demo as a user preference', async () => {
    const firestore = environment.authenticatedContext('viewer').firestore()
    await assertFails(
      setDoc(doc(firestore, 'users', 'viewer'), {
        activeWorkspaceId: DEMO_WORKSPACE_ID,
        updatedAt: serverTimestamp(),
      }),
    )
    await assertSucceeds(
      setDoc(doc(firestore, 'users', 'viewer'), {
        activeWorkspaceId: 'ordinary',
        updatedAt: serverTimestamp(),
      }),
    )
  })

  test('lets users record their own acceptance of the terms, only as a server-timed stamp', async () => {
    const user = environment.authenticatedContext('terms-user').firestore()
    const reference = doc(user, 'users', 'terms-user')
    const stamp = (extra = {}) => ({
      termsAcceptance: { version: '2026-12-18', acceptedAt: serverTimestamp(), ...extra },
      updatedAt: serverTimestamp(),
    })

    await assertFails(
      setDoc(reference, stamp({ acceptedAt: new Date('2020-01-01T00:00:00Z') }), { merge: true }),
    )
    await assertFails(setDoc(reference, stamp({ extra: true }), { merge: true }))
    await assertFails(
      setDoc(
        doc(environment.authenticatedContext('other').firestore(), 'users', 'terms-user'),
        stamp(),
      ),
    )
    await assertSucceeds(setDoc(reference, stamp(), { merge: true }))
    expect((await getDoc(reference)).data().termsAcceptance.version).toBe('2026-12-18')

    // A stored acceptance keeps its original timestamp and must not block later preferences.
    await assertSucceeds(
      setDoc(
        reference,
        { activeWorkspaceId: 'ordinary', updatedAt: serverTimestamp() },
        { merge: true },
      ),
    )
    await assertFails(
      setDoc(reference, stamp({ acceptedAt: new Date('2020-01-01T00:00:00Z') }), { merge: true }),
    )
  })

  test('allows owners to read but never write private trial records', async () => {
    const member = environment.authenticatedContext('member').firestore()
    const outsider = environment.authenticatedContext('outsider').firestore()
    const trial = doc(member, 'users', 'member', 'private', 'trial')

    await assertSucceeds(getDoc(trial))
    await assertFails(getDoc(doc(outsider, 'users', 'member', 'private', 'trial')))
    await assertFails(updateDoc(trial, { expiresAt: new Date('2099-01-01T00:00:00Z') }))
    await assertFails(deleteDoc(trial))
  })

  test('revokes access to the whole workspace as soon as membership is removed', async () => {
    const path = ['workspaces', 'shared-ws']
    await environment.withSecurityRulesDisabled(async (context) => {
      const firestore = context.firestore()
      await setDoc(doc(firestore, ...path), {
        memberIds: ['owner', 'partner'],
        members: { owner: { role: 'owner' }, partner: { role: 'member' } },
      })
      await setDoc(doc(firestore, ...path, 'modelIncome', 'salary'), { itemName: 'Salary' })
      await setDoc(doc(firestore, ...path, 'modelConfig', 'whatIf'), { schemaVersion: 1 })
    })
    const partner = environment.authenticatedContext('partner').firestore()
    await assertSucceeds(getDoc(doc(partner, ...path)))
    await assertSucceeds(getDoc(doc(partner, ...path, 'modelIncome', 'salary')))

    // The removal is a backend write of memberIds; the Rules then stop recognising the user.
    await environment.withSecurityRulesDisabled((context) =>
      updateDoc(doc(context.firestore(), ...path), {
        memberIds: ['owner'],
        members: { owner: { role: 'owner' } },
        formerMembers: { partner: { displayName: 'Pat' } },
      }),
    )
    await assertFails(getDoc(doc(partner, ...path)))
    await assertFails(getDoc(doc(partner, ...path, 'modelIncome', 'salary')))
    await assertFails(setDoc(doc(partner, ...path, 'modelConfig', 'whatIf'), { schemaVersion: 1 }))
    // Neither the former nor the current member can write membership data from a client.
    const owner = environment.authenticatedContext('owner').firestore()
    await assertFails(updateDoc(doc(owner, ...path), { memberIds: ['owner', 'partner'] }))
    await assertFails(
      updateDoc(doc(owner, ...path), { formerMembers: { partner: { displayName: 'x' } } }),
    )
  })
})
