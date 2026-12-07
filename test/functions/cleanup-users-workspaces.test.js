import { describe, expect, it } from 'vitest'
import {
  buildCleanupPlan,
  findUserReferences,
  isCleanupPlanEmpty,
} from '../../functions/scripts/cleanup-users-workspaces.mjs'

const owner = (uid) => ({ [uid]: { role: 'owner' } })
const base = () => ({
  keepUsers: ['k1', 'k2'],
  keepWorkspaces: ['worthward_demo'],
  authUsers: ['k1', 'k2', 'd1', 'd2'].map((uid) => ({ uid, email: `${uid}@x`, providerIds: [] })),
  userDocs: [
    { id: 'k1', data: { activeWorkspaceId: 'wd1', quickLinksByWorkspace: { wd1: [], wk: [] } }, privateDocuments: ['subscription'] },
    { id: 'd1', data: {}, privateDocuments: ['trial'] },
    { id: 'ghost', data: {}, privateDocuments: [] },
  ],
  workspaces: [
    { id: 'wk', exists: true, data: { name: 'K', memberIds: ['k1', 'k2'], members: { ...owner('k1'), k2: { role: 'member' } } } },
    { id: 'wd1', exists: true, data: { name: 'D', memberIds: ['d1'], members: owner('d1'), entitlement: { tier: 'pro' } } },
    { id: 'orphan', exists: false, data: undefined },
    { id: 'worthward_demo', exists: true, data: { memberIds: ['demo-a'], members: owner('demo-a') } },
  ],
  invites: [
    { id: 'i1', data: { workspaceId: 'wd1', status: 'pending', createdBy: 'd1' } },
    { id: 'i2', data: { workspaceId: 'wk', status: 'accepted', createdBy: 'k1', acceptedBy: 'k2' } },
    { id: 'i3', data: { workspaceId: 'wk', status: 'pending', createdBy: 'd2' } },
  ],
  purchases: [{ id: 'p1', data: { userId: 'd1' } }],
  references: [],
})

describe('users and workspaces cleanup planning', () => {
  it('keeps allow-listed users, their workspaces and demo; deletes everything else', () => {
    const plan = buildCleanupPlan(base())
    expect(plan.users.filter((u) => u.action === 'delete').map((u) => u.uid)).toEqual(['d1', 'd2'])
    expect(Object.fromEntries(plan.workspaces.map((w) => [w.id, w.action]))).toEqual({
      wk: 'keep', wd1: 'delete', orphan: 'delete', worthward_demo: 'keep',
    })
    expect(plan.invites.filter((i) => i.action === 'delete').map((i) => i.fullId)).toEqual(['i1', 'i3'])
    expect(plan.orphanUserDocs).toEqual(['ghost'])
    expect(plan.userPreferenceFixes).toEqual([
      { uid: 'k1', field: 'activeWorkspaceId', workspaceId: 'wd1' },
      { uid: 'k1', field: 'quickLinksByWorkspace', workspaceId: 'wd1' },
    ])
    expect(plan.billing).toMatchObject({ purchaseRecordsToDelete: 1, deletedUsersWithTrial: ['d1'], deletedProWorkspaces: ['wd1'] })
    expect(plan.errors).toEqual([])
  })

  it('blocks when a kept user is missing or a kept workspace would lose its owner', () => {
    const state = base()
    state.authUsers = state.authUsers.filter((u) => u.uid !== 'k2')
    state.workspaces[0].data.members = { ...owner('d1'), k1: { role: 'member' } }
    state.workspaces[0].data.memberIds = ['d1', 'k1']
    const plan = buildCleanupPlan(state)
    expect(plan.errors[0]).toContain('k2')
    expect(plan.conflicts[0]).toContain('owner d1')
    expect(plan.workspaces[0].membersToRemove).toEqual(['d1'])
  })

  it('is empty once cleaned and finds deleted UIDs in keys and values', () => {
    const state = base()
    state.authUsers = state.authUsers.filter((u) => u.uid.startsWith('k'))
    state.userDocs = state.userDocs.filter((u) => u.id.startsWith('k')).map((u) => ({ ...u, data: {} }))
    state.workspaces = state.workspaces.filter((w) => w.id === 'wk' || w.id === 'worthward_demo')
    state.invites = [state.invites[1]]
    state.purchases = []
    expect(isCleanupPlanEmpty(buildCleanupPlan(state))).toBe(true)
    expect(findUserReferences([{ path: 'a', data: { o: { shares: [{ memberId: 'd1' }] }, m: { d2: 1 } } }], new Set(['d1', 'd2']))).toEqual([
      { document: 'a', field: 'o.shares[0].memberId', uid: 'd1' },
      { document: 'a', field: 'm.d2', uid: 'd2' },
    ])
  })
})
