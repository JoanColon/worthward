import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import { getFirestore } from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import { mutateFinancialModel } from '../../functions/features/financial-model/service.js'
import {
  financialYearAvailableIncomeValue,
  financialYearFlowValue,
  financialYearMonthValue,
} from '../../functions/shared/positions/annual-projection.js'
import { madridToday, ensureOpenMonth } from '../../functions/features/financial-years/service.js'
import { deleteAccountData } from '../../functions/features/accounts/service.js'
import { removeWorkspaceMember } from '../../functions/features/workspaces/member-removal.js'
import {
  acceptWorkspaceInvite,
  createWorkspaceInvite,
  inviteDocumentId,
  listWorkspaceInvites,
  revokeWorkspaceInvite,
} from '../../functions/features/workspaces/service.js'

// Real Admin SDK transactions against the Firestore emulator. Skipped without FIRESTORE_EMULATOR_HOST.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-members'
const pro = { tier: 'pro', expiresAt: new Date('2099-01-01T00:00:00Z') }
const shared = {
  mode: 'shared',
  shares: [
    { memberId: 'owner', percentage: 50 },
    { memberId: 'partner', percentage: 50 },
  ],
}
const threeWay = {
  mode: 'shared',
  shares: [
    { memberId: 'owner', percentage: 33.333 },
    { memberId: 'partner', percentage: 33.333 },
    { memberId: 'third', percentage: 33.334 },
  ],
}
const partnerOnly = { mode: 'single', shares: [{ memberId: 'partner', percentage: 100 }] }
const ownerOnly = { mode: 'single', shares: [{ memberId: 'owner', percentage: 100 }] }
const monthly = (amount) => ({ mode: 'monthly_schedule', monthlyAmount: amount })

describe.skipIf(!hasEmulator)('member removal against the Firestore emulator', () => {
  let firestore
  const workspace = () => firestore.doc(`workspaces/${workspaceId}`)
  const yearRef = () =>
    firestore.doc(`workspaces/${workspaceId}/financialYears/${madridToday().slice(0, 4)}`)
  const openMonth = async () => (await yearRef().get()).data().months[madridToday().slice(5, 7)]
  const remove = (input = {}) =>
    removeWorkspaceMember(firestore, {
      workspaceId,
      actorId: 'owner',
      memberId: 'partner',
      ...input,
    })
  const referencesMember = (value, memberId = 'partner') =>
    JSON.stringify(value).includes(`"${memberId}"`)
  const income = () => workspace().collection('modelIncome').doc('salary')
  const groceries = () => workspace().collection('modelExpenses').doc('groceries')
  const assetsConfig = () => workspace().collection('modelConfig').doc('assets')
  const cashEstimate = () => workspace().collection('modelAssets').doc('cash-estimate')
  // The canonical total of a section for the open month (income and expenses are flows).
  const totals = async () => {
    const year = (await yearRef().get()).data()
    const month = madridToday().slice(5, 7)
    const values = [
      financialYearMonthValue(year, month, 'assets'),
      financialYearAvailableIncomeValue(year),
      financialYearFlowValue(year, 'expenses'),
    ]
    values.forEach((value) => expect(value).toBeGreaterThan(0))
    return values
  }

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-members-test' }, 'members'))
  })

  beforeEach(async () => {
    await firestore.recursiveDelete(workspace())
    await workspace().set({
      memberIds: ['owner', 'partner', 'third'],
      members: {
        owner: { role: 'owner', displayName: 'Olivia' },
        partner: { role: 'member', displayName: 'Pat' },
        third: { role: 'member', displayName: 'Theo' },
      },
      entitlement: pro,
      createdBy: 'owner',
    })
    await assetsConfig().set({ setupCompleted: true, categories: { cash: { enabled: true } } })
    await cashEstimate().set({
      categoryId: 'cash',
      subcategoryId: 'cash_other',
      itemName: 'Cash & savings',
      notes: '',
      currentValue: 1000,
      detail: {},
      valueSource: 'manual',
      entryMode: 'simple',
      ownership: threeWay,
    })
    await workspace()
      .collection('modelConfig')
      .doc('income')
      .set({
        setupCompleted: true,
        categories: { employment: { enabled: true } },
      })
    await workspace()
      .collection('modelConfig')
      .doc('expenses')
      .set({
        setupCompleted: true,
        categories: { food: { enabled: true } },
      })
    await income().set({
      categoryId: 'employment',
      subcategoryId: 'salary',
      itemName: 'Salary',
      calculation: monthly(3000),
      ownership: partnerOnly,
    })
    await groceries().set({
      categoryId: 'food',
      subcategoryId: 'groceries',
      itemName: 'Groceries',
      estimate: { amount: 500, frequency: 'monthly' },
      necessity: 'lifestyle',
      ownership: threeWay,
    })
    await ensureOpenMonth(firestore, workspaceId)
  })

  it('passes the whole share to the owner, keeps others and every amount, and revokes access', async () => {
    const before = await totals()
    await remove()

    const data = (await workspace().get()).data()
    expect(data.memberIds).toEqual(['owner', 'third'])
    expect(data.members.partner).toBeUndefined()
    expect(data.formerMembers.partner.displayName).toBe('Pat')
    expect(data.formerMembers.partner.leftAt).toBeDefined()

    expect((await income().get()).data().ownership).toEqual(ownerOnly)
    expect((await groceries().get()).data().ownership).toEqual({
      mode: 'shared',
      shares: [
        { memberId: 'owner', percentage: 66.666 },
        { memberId: 'third', percentage: 33.334 },
      ],
    })
    expect((await cashEstimate().get()).data()).toMatchObject({
      currentValue: 1000,
      ownership: { mode: 'shared' },
    })
    expect(referencesMember((await cashEstimate().get()).data())).toBe(false)

    const after = await openMonth()
    expect(referencesMember(after)).toBe(false)
    expect(await totals()).toEqual(before)
    expect(
      after.income.categories.employment.subcategories.salary.items.salary.memberValues,
    ).toMatchObject({ owner: expect.any(Number) })
  })

  it('leaves closed months and non-current Tracker months untouched and reassigns the open one', async () => {
    const period = madridToday().slice(0, 7)
    const entry = (id) => ({ id, itemId: 'groceries', amount: 20, notes: id, ownership: threeWay })
    await workspace()
      .collection('expenseTracking')
      .doc(period)
      .set({ schemaVersion: 2, entries: [entry('now')] })
    await workspace()
      .collection('expenseTracking')
      .doc('2020-01')
      .set({ schemaVersion: 2, entries: [entry('old')] })
    await yearRef().update({
      'months.01': {
        positionStatus: 'closed',
        assets: { total: 700, categories: {}, memberValues: { owner: 350, partner: 350 } },
      },
    })
    const closed = (await yearRef().get()).data().months['01']

    await remove()

    expect((await yearRef().get()).data().months['01']).toEqual(closed)
    const current = (await workspace().collection('expenseTracking').doc(period).get()).data()
    expect(referencesMember(current)).toBe(false)
    const old = (await workspace().collection('expenseTracking').doc('2020-01').get()).data()
    expect(old.entries[0].ownership).toEqual(threeWay)
  })

  it('lets a member leave, keeps the owner in place and refuses unauthorized removals', async () => {
    await expect(remove({ actorId: 'third' })).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(remove({ actorId: 'stranger' })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(remove({ memberId: 'owner' })).rejects.toMatchObject({
      code: 'failed-precondition',
    })
    await expect(remove({ actorId: 'owner', memberId: 'ghost' })).rejects.toMatchObject({
      code: 'not-found',
    })
    expect((await workspace().get()).data().memberIds).toHaveLength(3)

    await remove({ actorId: 'partner' })
    expect((await workspace().get()).data().memberIds).toEqual(['owner', 'third'])
    expect((await income().get()).data().ownership).toEqual(ownerOnly)
  })

  it('anonymizes the name kept for history when requested', async () => {
    await remove({ actorId: 'partner', anonymize: true })
    expect((await workspace().get()).data().formerMembers.partner.displayName).toBe('Former member')
  })

  it('does not lose the removal when a concurrent ownership edit races it', async () => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await workspace().update({ memberIds: ['owner', 'partner', 'third'], formerMembers: {} })
      await workspace().update({ 'members.partner': { role: 'member', displayName: 'Pat' } })
      await cashEstimate().update({ ownership: threeWay })
      await income().update({ ownership: partnerOnly })
      await ensureOpenMonth(firestore, workspaceId)

      const outcomes = await Promise.allSettled([
        remove(),
        mutateFinancialModel(firestore, {
          workspaceId,
          userId: 'owner',
          section: 'assets',
          operation: 'update',
          itemId: cashEstimate().id,
          item: { ...(await cashEstimate().get()).data(), ownership: partnerOnly },
        }),
      ])
      // The removal always succeeds; the edit either lost (partner was already gone) or was
      // processed first and then reassigned. No share of the removed member survives either way.
      expect(outcomes[0].status).toBe('fulfilled')
      expect(referencesMember((await cashEstimate().get()).data())).toBe(false)
      expect(referencesMember(await openMonth())).toBe(false)
    }
  }, 60000)

  it('returns a removed member through a new invitation and recovers the attribution', async () => {
    await remove()
    const { token } = await createWorkspaceInvite(firestore, { workspaceId, userId: 'owner' })
    await acceptWorkspaceInvite(firestore, { token, userId: 'partner', displayName: 'Pat' })

    const data = (await workspace().get()).data()
    expect(data.memberIds).toContain('partner')
    expect(data.formerMembers.partner).toBeUndefined()
  })

  it('refuses a revoked invitation and serializes acceptance against revocation', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await workspace().update({ memberIds: ['owner'], members: { owner: { role: 'owner' } } })
      const { token } = await createWorkspaceInvite(firestore, { workspaceId, userId: 'owner' })
      const inviteId = inviteDocumentId(token)
      const outcomes = await Promise.allSettled([
        acceptWorkspaceInvite(firestore, { token, userId: 'guest', displayName: 'Gus' }),
        revokeWorkspaceInvite(firestore, { workspaceId, userId: 'owner', inviteId }),
      ])
      const accepted = outcomes[0].status === 'fulfilled'
      expect(accepted !== (outcomes[1].status === 'fulfilled')).toBe(true)
      expect((await workspace().get()).data().memberIds.includes('guest')).toBe(accepted)
      if (!accepted) {
        await expect(
          acceptWorkspaceInvite(firestore, { token, userId: 'guest', displayName: 'Gus' }),
        ).rejects.toMatchObject({ code: 'failed-precondition' })
        expect(await listWorkspaceInvites(firestore, { workspaceId, userId: 'owner' })).toEqual([])
      }
    }
  }, 60000)

  it('deletes an account: owned workspaces disappear, others keep their data with the share moved', async () => {
    const owned = firestore.doc('workspaces/owned-by-partner')
    await owned.set({
      createdBy: 'partner',
      memberIds: ['partner', 'third'],
      members: { partner: { role: 'owner' }, third: { role: 'member' } },
      entitlement: pro,
    })
    const auth = { deleteUser: async () => {} }

    await deleteAccountData(firestore, { auth, userId: 'partner' })

    expect((await owned.get()).exists).toBe(false)
    const data = (await workspace().get()).data()
    expect(data.memberIds).toEqual(['owner', 'third'])
    expect(data.formerMembers.partner.displayName).toBe('Former member')
    expect((await income().get()).data().ownership).toEqual(ownerOnly)
  })
})
