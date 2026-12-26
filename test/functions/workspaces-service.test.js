import { describe, expect, it } from 'vitest'
import {
  acceptWorkspaceInvite,
  createWorkspace,
  createWorkspaceInvite,
  deleteWorkspaceData,
  getWorkspaceInvite,
  inviteDocumentId,
  isWorkspaceOwner,
  listWorkspaceInvites,
  revokeWorkspaceInvite,
  updateWorkspaceSettings,
} from '../../functions/features/workspaces/service.js'

const validToken = 'a'.repeat(43)

function createWorkspaceFirestore({ owned = [], subscription = null } = {}) {
  const writes = []
  const workspaceReference = { id: 'workspace-new', path: 'workspaces/workspace-new' }
  const ownedQuery = { kind: 'owned-query' }
  const subscriptionReference = { path: 'users/owner/private/subscription' }
  const firestore = {
    collection(name) {
      if (name === 'workspaces') {
        return {
          doc: () => workspaceReference,
          where: () => ownedQuery,
        }
      }
      if (name === 'users') {
        return {
          doc: () => ({
            collection: () => ({ doc: () => subscriptionReference }),
          }),
        }
      }
      throw new Error(`Unexpected collection: ${name}`)
    },
    async runTransaction(callback) {
      return callback({
        get(target) {
          if (target === ownedQuery) {
            return Promise.resolve({ docs: owned.map((data, index) => snapshot(String(index), data)) })
          }
          if (target === subscriptionReference) return Promise.resolve(snapshot('subscription', subscription))
          throw new Error('Unexpected transaction read')
        },
        create(target, data) {
          writes.push({ target, data })
        },
      })
    },
  }
  return { firestore, writes }
}

function snapshot(id, data) {
  return { id, exists: data != null, data: () => data }
}

function createInviteFirestore({ workspace, invite = null } = {}) {
  const records = new Map()
  const writes = []
  records.set(
    'workspaces/workspace-a',
    workspace
      ? {
          entitlement: { tier: 'pro', expiresAt: new Date('2099-01-01T00:00:00Z') },
          ...workspace,
        }
      : workspace,
  )
  if (invite) records.set(`workspaceInvites/${inviteDocumentId(validToken)}`, invite)

  function reference(path) {
    return {
      id: path.split('/').at(-1),
      path,
      async get() {
        return snapshot(this.id, records.get(path))
      },
    }
  }

  const firestore = {
    collection(name) {
      return { doc: (id) => reference(`${name}/${id}`) }
    },
    async runTransaction(callback) {
      return callback({
        get: (target) => target.get(),
        create(target, data) {
          if (records.has(target.path)) throw new Error('already exists')
          records.set(target.path, data)
          writes.push({ type: 'create', path: target.path, data })
        },
        update(target, data) {
          records.set(target.path, { ...records.get(target.path), ...data })
          writes.push({ type: 'update', path: target.path, data })
        },
      })
    },
  }

  return { firestore, records, writes }
}

function createFirestore(inviteIds = []) {
  const operations = []
  const workspaceReference = {
    id: 'workspace-a',
    async update(data) {
      operations.push({ type: 'update', id: this.id, data })
    },
  }
  const invites = inviteIds.map((id) => ({ ref: { id } }))
  const firestore = {
    collection(name) {
      expect(name).toBe('workspaceInvites')
      return {
        where(field, operator, value) {
          expect([field, operator, value]).toEqual(['workspaceId', '==', workspaceReference.id])
          return {
            async get() {
              return { docs: invites, size: invites.length }
            },
          }
        },
      }
    },
    async recursiveDelete(reference) {
      operations.push({ type: 'delete', id: reference.id })
    },
  }

  return { firestore, operations, workspaceReference }
}

describe('workspace deletion', () => {
  it('marks the workspace, removes its invitations, then recursively deletes all workspace data', async () => {
    const { firestore, operations, workspaceReference } = createFirestore(['invite-a', 'invite-b'])

    const result = await deleteWorkspaceData(firestore, workspaceReference)

    expect(result).toEqual({
      status: 'deleted',
      workspaceId: 'workspace-a',
      deletedInvites: 2,
    })
    expect(operations.map(({ type, id }) => `${type}:${id}`)).toEqual([
      'update:workspace-a',
      'delete:invite-a',
      'delete:invite-b',
      'delete:workspace-a',
    ])
    expect(operations[0].data).toHaveProperty('deletionPendingAt')
  })

  it('only recognizes an explicit owner role', () => {
    const workspace = {
      createdBy: 'creator-without-owner-role',
      members: {
        owner: { role: 'owner' },
        member: { role: 'member' },
      },
    }

    expect(isWorkspaceOwner(workspace, 'owner')).toBe(true)
    expect(isWorkspaceOwner(workspace, 'member')).toBe(false)
    expect(isWorkspaceOwner(workspace, 'creator-without-owner-role')).toBe(false)
  })

})

describe('workspace creation entitlements', () => {
  it('creates one primary workspace for a Free account', async () => {
    const { firestore, writes } = createWorkspaceFirestore()

    const result = await createWorkspace(firestore, {
      userId: 'owner',
      displayName: 'Owner',
      name: 'Home',
    })

    expect(result).toMatchObject({ id: 'workspace-new', name: 'Home', isPrimaryWorkspace: true })
    expect(result.entitlement).toEqual({ tier: 'free', expiresAt: null, lastProEndedAt: null })
    expect(writes).toHaveLength(1)
  })

  it('rejects an additional workspace for a Free account', async () => {
    const { firestore, writes } = createWorkspaceFirestore({
      owned: [{ isPrimaryWorkspace: true }],
    })

    await expect(
      createWorkspace(firestore, { userId: 'owner', name: 'Another workspace' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(writes).toHaveLength(0)
  })

  it('allows additional workspaces for an active Pro account', async () => {
    const { firestore, writes } = createWorkspaceFirestore({
      owned: [{ isPrimaryWorkspace: true }],
      subscription: {
        plan: 'pro',
        entitlementActive: true,
        currentPeriodEndsAt: new Date('2099-01-01T00:00:00Z'),
      },
    })

    const result = await createWorkspace(firestore, {
      userId: 'owner',
      name: 'Another workspace',
    })

    expect(result.isPrimaryWorkspace).toBe(false)
    expect(result.entitlement).toMatchObject({ tier: 'pro' })
    expect(writes).toHaveLength(1)
  })
})

describe('workspace invitations', () => {
  it('creates a seven-day invite for the Pro owner without storing the raw token', async () => {
    const now = Date.UTC(2026, 9, 17)
    const { firestore, records, writes } = createInviteFirestore({
      workspace: {
        memberIds: ['owner', 'member'],
        members: { owner: { role: 'owner' }, member: { role: 'member' } },
      },
    })

    const result = await createWorkspaceInvite(firestore, {
      workspaceId: 'workspace-a',
      userId: 'owner',
      now,
    })

    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(result.expiresAt).toBe(now + 7 * 24 * 60 * 60 * 1000)
    expect(writes).toHaveLength(1)
    expect(writes[0].path).toBe(`workspaceInvites/${inviteDocumentId(result.token)}`)
    expect(writes[0].path).not.toContain(result.token)
    expect(records.get(writes[0].path)).not.toHaveProperty('token')
  })

  it('does not let a non-member create an invite', async () => {
    const { firestore } = createInviteFirestore({
      workspace: {
        memberIds: ['member'],
        members: { member: { role: 'member' } },
      },
    })

    await expect(
      createWorkspaceInvite(firestore, { workspaceId: 'workspace-a', userId: 'someone-else' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('does not let a member or a Free owner create an invite', async () => {
    const pro = createInviteFirestore({
      workspace: {
        memberIds: ['owner', 'member'],
        members: { owner: { role: 'owner' }, member: { role: 'member' } },
      },
    })
    await expect(
      createWorkspaceInvite(pro.firestore, {
        workspaceId: 'workspace-a',
        userId: 'member',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })

    const free = createInviteFirestore({
      workspace: {
        memberIds: ['owner'],
        members: { owner: { role: 'owner' } },
        entitlement: { tier: 'free', expiresAt: null },
      },
    })
    await expect(
      createWorkspaceInvite(free.firestore, {
        workspaceId: 'workspace-a',
        userId: 'owner',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('returns only the workspace metadata needed by the public invite page', async () => {
    const now = Date.UTC(2026, 9, 17)
    const { firestore } = createInviteFirestore({
      workspace: { name: 'Family' },
      invite: {
        workspaceId: 'workspace-a',
        status: 'pending',
        expiresAt: { toMillis: () => now + 1000 },
      },
    })

    await expect(getWorkspaceInvite(firestore, { token: validToken, now })).resolves.toEqual({
      workspaceId: 'workspace-a',
      workspaceName: 'Family',
      status: 'pending',
      expiresAt: now + 1000,
    })
  })

  it('atomically adds the member, consumes the invite, and allows a same-user retry', async () => {
    const now = Date.UTC(2026, 9, 17)
    const { firestore, records, writes } = createInviteFirestore({
      workspace: {
        name: 'Family',
        type: 'personal',
        memberIds: ['owner'],
        members: { owner: { displayName: 'Owner', role: 'owner' } },
      },
      invite: {
        workspaceId: 'workspace-a',
        status: 'pending',
        expiresAt: { toMillis: () => now + 1000 },
      },
    })

    const payload = {
      token: validToken,
      userId: 'member',
      displayName: 'New Member',
      photoURL: 'photo',
      now,
    }
    await expect(acceptWorkspaceInvite(firestore, payload)).resolves.toEqual({
      status: 'joined',
      workspaceId: 'workspace-a',
    })

    const workspace = records.get('workspaces/workspace-a')
    const invite = records.get(`workspaceInvites/${inviteDocumentId(validToken)}`)
    expect(workspace.memberIds).toEqual(['owner', 'member'])
    expect(workspace.members.member).toMatchObject({
      displayName: 'New Member',
      photoURL: 'photo',
      role: 'member',
    })
    expect(workspace.type).toBe('shared')
    expect(invite).toMatchObject({ status: 'accepted', acceptedBy: 'member' })
    expect(writes).toHaveLength(2)

    await expect(acceptWorkspaceInvite(firestore, payload)).resolves.toEqual({
      status: 'joined',
      workspaceId: 'workspace-a',
    })
    expect(writes).toHaveLength(2)

    await expect(
      acceptWorkspaceInvite(firestore, { ...payload, userId: 'someone-else' }),
    ).rejects.toMatchObject({ code: 'failed-precondition' })
  })

  it('does not accept an expired invitation', async () => {
    const now = Date.UTC(2026, 9, 17)
    const { firestore, writes } = createInviteFirestore({
      workspace: { memberIds: ['owner'], members: { owner: { role: 'owner' } } },
      invite: {
        workspaceId: 'workspace-a',
        status: 'pending',
        expiresAt: { toMillis: () => now },
      },
    })

    await expect(
      acceptWorkspaceInvite(firestore, { token: validToken, userId: 'member', now }),
    ).rejects.toMatchObject({ code: 'deadline-exceeded' })
    expect(writes).toEqual([])
  })

  it('revalidates Pro inside the acceptance transaction', async () => {
    const now = Date.UTC(2026, 9, 17)
    const { firestore, writes } = createInviteFirestore({
      workspace: {
        memberIds: ['owner'],
        members: { owner: { role: 'owner' } },
        entitlement: { tier: 'pro', expiresAt: new Date(now) },
      },
      invite: {
        workspaceId: 'workspace-a',
        status: 'pending',
        expiresAt: { toMillis: () => now + 1000 },
      },
    })

    await expect(
      acceptWorkspaceInvite(firestore, { token: validToken, userId: 'member', now }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(writes).toEqual([])
  })
})

describe('workspace settings', () => {
  const workspace = () => ({
    currency: 'EUR',
    memberIds: ['owner', 'member'],
    members: {
      owner: { displayName: 'Old owner', role: 'owner', photoURL: 'owner-photo' },
      member: { displayName: 'Old member', role: 'member', photoURL: 'member-photo' },
    },
  })
  const update = (firestore, userId, input) =>
    updateWorkspaceSettings(firestore, { workspaceId: 'workspace-a', userId, ...input })

  it('lets the owner change currency (confirmed) and every name without replacing metadata', async () => {
    const { firestore, records } = createInviteFirestore({ workspace: workspace() })

    await expect(
      update(firestore, 'owner', {
        currency: 'usd',
        confirmNoConversion: true,
        memberNames: { owner: 'Alex', member: 'Sam' },
      }),
    ).resolves.toMatchObject({ currency: 'USD' })

    expect(records.get('workspaces/workspace-a')).toMatchObject({
      currency: 'USD',
      members: {
        owner: { displayName: 'Alex', role: 'owner', photoURL: 'owner-photo' },
        member: { displayName: 'Sam', role: 'member', photoURL: 'member-photo' },
      },
    })
  })

  it('requires explicit confirmation that existing amounts are not converted', async () => {
    const { firestore, writes } = createInviteFirestore({ workspace: workspace() })

    await expect(update(firestore, 'owner', { currency: 'USD' })).rejects.toMatchObject({
      code: 'failed-precondition',
    })
    expect(writes).toEqual([])
  })

  it('lets a member rename only themselves and never change the currency', async () => {
    const { firestore, records, writes } = createInviteFirestore({ workspace: workspace() })

    await expect(
      update(firestore, 'member', { currency: 'EUR', memberNames: { member: 'Sam' } }),
    ).resolves.toMatchObject({ currency: 'EUR' })
    expect(records.get('workspaces/workspace-a').members.member.displayName).toBe('Sam')
    expect(records.get('workspaces/workspace-a').members.owner.displayName).toBe('Old owner')

    writes.length = 0
    await expect(
      update(firestore, 'member', { currency: 'USD', confirmNoConversion: true }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      update(firestore, 'member', { currency: 'EUR', memberNames: { owner: 'Hacked' } }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(writes).toEqual([])
  })

  it('rejects names for non-members, invalid names and non-members as callers', async () => {
    const { firestore } = createInviteFirestore({ workspace: workspace() })

    await expect(
      update(firestore, 'owner', { currency: 'EUR', memberNames: { stranger: 'Eve' } }),
    ).rejects.toMatchObject({ code: 'invalid-argument' })
    await expect(
      update(firestore, 'owner', { currency: 'EUR', memberNames: { owner: '  ' } }),
    ).rejects.toMatchObject({ code: 'invalid-argument' })
    await expect(
      update(firestore, 'other', { currency: 'EUR', memberNames: { other: 'Eve' } }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })
})

describe('workspace member avatars', () => {
  const workspace = () => ({
    currency: 'EUR',
    memberIds: ['owner', 'member'],
    members: {
      owner: { displayName: 'Alex', role: 'owner', photoURL: 'owner-photo' },
      member: { displayName: 'Sam', role: 'member', avatarInitials: 'S', avatarColor: 'pink' },
    },
  })
  const update = (firestore, userId, memberAvatars) =>
    updateWorkspaceSettings(firestore, {
      workspaceId: 'workspace-a',
      userId,
      currency: 'EUR',
      memberAvatars,
    })

  it('lets the owner set any avatar and keeps the fields that were not sent', async () => {
    const { firestore, records } = createInviteFirestore({ workspace: workspace() })
    await update(firestore, 'owner', {
      owner: { avatarInitials: 'ax', avatarColor: 'teal', role: 'ignored' },
      member: { avatarColor: 'blue' },
    })
    expect(records.get('workspaces/workspace-a').members).toEqual({
      owner: {
        displayName: 'Alex',
        role: 'owner',
        photoURL: 'owner-photo',
        avatarInitials: 'AX',
        avatarColor: 'teal',
      },
      member: { displayName: 'Sam', role: 'member', avatarInitials: 'S', avatarColor: 'blue' },
    })
  })

  it('lets a member edit only their own avatar', async () => {
    const { firestore, records, writes } = createInviteFirestore({ workspace: workspace() })
    await update(firestore, 'member', { member: { avatarInitials: 'SM' } })
    expect(records.get('workspaces/workspace-a').members.member.avatarInitials).toBe('SM')

    writes.length = 0
    await expect(
      update(firestore, 'member', { owner: { avatarColor: 'teal' } }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect(writes).toEqual([])
  })

  it.each([
    ['too many initials', { owner: { avatarInitials: 'ABC' } }],
    ['empty initials', { owner: { avatarInitials: '' } }],
    ['symbols', { owner: { avatarInitials: '<b' } }],
    ['non-text initials', { owner: { avatarInitials: null } }],
    ['an unknown color', { owner: { avatarColor: 'neon' } }],
    ['a raw CSS color', { owner: { avatarColor: '#ffffff' } }],
    ['a non-member', { stranger: { avatarColor: 'teal' } }],
  ])('rejects %s', async (_, memberAvatars) => {
    const { firestore, writes } = createInviteFirestore({ workspace: workspace() })
    await expect(update(firestore, 'owner', memberAvatars)).rejects.toMatchObject({
      code: 'invalid-argument',
    })
    expect(writes).toEqual([])
  })
})

describe('workspace invitations management', () => {
  const owner = 'owner'
  const hash = (letter) => letter.repeat(64)
  const now = Date.parse('2026-12-13T10:00:00Z')
  const future = { toMillis: () => now + 1_000_000 }
  const past = { toMillis: () => now - 1_000 }

  function createFirestore(invites) {
    const records = new Map([
      [
        'workspaces/workspace-a',
        { memberIds: [owner, 'member'], members: { owner: { role: 'owner' }, member: { role: 'member' } } },
      ],
      ['workspaces/workspace-b', { memberIds: ['other'], members: { other: { role: 'owner' } } }],
      ...Object.entries(invites).map(([id, data]) => [`workspaceInvites/${id}`, data]),
    ])
    const reference = (path) => ({
      id: path.split('/').at(-1),
      path,
      async get() {
        return snapshot(this.id, records.get(path))
      },
    })
    return {
      records,
      firestore: {
        collection(name) {
          return {
            doc: (id) => reference(`${name}/${id}`),
            where(field, op, value) {
              const filters = [[field, value]]
              const query = {
                where(nextField, nextOp, nextValue) {
                  filters.push([nextField, nextValue])
                  return query
                },
                async get() {
                  const docs = [...records]
                    .filter(([path]) => path.startsWith(`${name}/`))
                    .filter(([, data]) => filters.every(([key, expected]) => data[key] === expected))
                    .map(([path, data]) => snapshot(path.split('/').at(-1), data))
                  return { docs }
                },
              }
              return query
            },
          }
        },
        async runTransaction(callback) {
          return callback({
            get: (target) => target.get(),
            update(target, data) {
              records.set(target.path, { ...records.get(target.path), ...data })
            },
          })
        },
      },
    }
  }

  const pending = (workspaceId = 'workspace-a', expiresAt = future) => ({
    workspaceId,
    status: 'pending',
    createdBy: owner,
    expiresAt,
  })

  it('lists only pending, unexpired invitations to the owner', async () => {
    const { firestore } = createFirestore({
      [hash('a')]: pending(),
      [hash('b')]: pending('workspace-a', past),
      [hash('c')]: { ...pending(), status: 'accepted' },
      [hash('d')]: pending('workspace-b'),
    })

    await expect(
      listWorkspaceInvites(firestore, { workspaceId: 'workspace-a', userId: owner, now }),
    ).resolves.toEqual([{ id: hash('a'), createdAt: null, expiresAt: now + 1_000_000 }])
    await expect(
      listWorkspaceInvites(firestore, { workspaceId: 'workspace-a', userId: 'member', now }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('revokes a pending invitation so it can no longer be viewed or accepted', async () => {
    const { firestore, records } = createFirestore({ [hash('a')]: pending() })
    const input = { workspaceId: 'workspace-a', userId: owner, inviteId: hash('a') }

    await expect(revokeWorkspaceInvite(firestore, input)).resolves.toMatchObject({ status: 'revoked' })
    expect(records.get(`workspaceInvites/${hash('a')}`)).toMatchObject({
      status: 'revoked',
      revokedBy: owner,
    })
    await expect(revokeWorkspaceInvite(firestore, input)).resolves.toMatchObject({ status: 'revoked' })
  })

  it('refuses members, other workspaces, accepted invitations and malformed IDs', async () => {
    const { firestore, records } = createFirestore({
      [hash('a')]: pending(),
      [hash('c')]: { ...pending(), status: 'accepted' },
      [hash('d')]: pending('workspace-b'),
    })
    const revoke = (userId, inviteId) =>
      revokeWorkspaceInvite(firestore, { workspaceId: 'workspace-a', userId, inviteId })

    await expect(revoke('member', hash('a'))).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(revoke(owner, hash('d'))).rejects.toMatchObject({ code: 'not-found' })
    await expect(revoke(owner, hash('e'))).rejects.toMatchObject({ code: 'not-found' })
    await expect(revoke(owner, hash('c'))).rejects.toMatchObject({ code: 'failed-precondition' })
    await expect(revoke(owner, 'nope')).rejects.toMatchObject({ code: 'invalid-argument' })
    expect(records.get(`workspaceInvites/${hash('a')}`).status).toBe('pending')
    expect(records.get(`workspaceInvites/${hash('d')}`).status).toBe('pending')
  })
})
