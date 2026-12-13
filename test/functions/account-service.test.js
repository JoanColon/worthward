import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAccountData } from '../../functions/features/accounts/service.js'
import { removeWorkspaceMember } from '../../functions/features/workspaces/member-removal.js'

vi.mock('../../functions/features/workspaces/member-removal.js', () => ({
  removeWorkspaceMember: vi.fn().mockResolvedValue({ status: 'removed' }),
}))

function createFirestore(initialRecords) {
  const records = new Map(Object.entries(initialRecords))

  function reference(path) {
    return {
      id: path.split('/').at(-1),
      path,
      async update(data) {
        records.set(path, { ...records.get(path), ...data })
      },
    }
  }

  function documentsForQuery(collectionName, field, value) {
    const prefix = `${collectionName}/`
    return [...records.entries()]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .filter(([, data]) =>
        Array.isArray(data?.[field]) ? data[field].includes(value) : data?.[field] === value,
      )
      .map(([path, data]) => ({
        id: path.split('/').at(-1),
        ref: reference(path),
        data: () => data,
      }))
  }

  const firestore = {
    collection(name) {
      return {
        doc(id) {
          return reference(`${name}/${id}`)
        },
        where(field, _operator, value) {
          return {
            async get() {
              const docs = documentsForQuery(name, field, value)
              return { docs, size: docs.length }
            },
          }
        },
      }
    },
    async runTransaction(callback) {
      return callback({
        async get(target) {
          const data = records.get(target.path)
          return { exists: data != null, data: () => data }
        },
        update(target, data) {
          records.set(target.path, { ...records.get(target.path), ...data })
        },
      })
    },
    batch() {
      const updates = []
      return {
        update(target, data) {
          updates.push([target, data])
        },
        async commit() {
          for (const [target, data] of updates) {
            records.set(target.path, { ...records.get(target.path), ...data })
          }
        },
      }
    },
    async recursiveDelete(target) {
      for (const path of [...records.keys()]) {
        if (path === target.path || path.startsWith(`${target.path}/`)) records.delete(path)
      }
    },
  }

  return { firestore, records }
}

describe('account deletion', () => {
  beforeEach(() => vi.mocked(removeWorkspaceMember).mockClear())

  it('deletes the workspaces the user owns, shared ones included, without transferring them', async () => {
    const { firestore, records } = createFirestore({
      'workspaces/shared': {
        createdBy: 'user-a',
        memberIds: ['user-a', 'user-b'],
        members: { 'user-a': { role: 'owner' }, 'user-b': { role: 'member' } },
      },
    })
    const auth = { deleteUser: vi.fn().mockResolvedValue(undefined) }

    await deleteAccountData(firestore, { auth, userId: 'user-a' })

    expect(records.has('workspaces/shared')).toBe(false)
    expect(removeWorkspaceMember).not.toHaveBeenCalled()
    expect(auth.deleteUser).toHaveBeenCalledWith('user-a')
  })

  it('removes personal data and leaves other owners’ workspaces through the common removal', async () => {
    const { firestore, records } = createFirestore({
      'workspaces/personal': {
        createdBy: 'user-a',
        memberIds: ['user-a'],
        members: { 'user-a': { role: 'owner' } },
      },
      'workspaces/guest': {
        createdBy: 'user-b',
        memberIds: ['user-b', 'user-a'],
        members: { 'user-b': { role: 'owner' }, 'user-a': { role: 'member' } },
      },
      'billingPurchases/purchase': { userId: 'user-a', purchaseToken: 'token' },
      'users/user-a': { activeWorkspaceId: 'personal' },
      'users/user-a/private/subscription': { plan: 'pro' },
    })
    const auth = { deleteUser: vi.fn().mockResolvedValue(undefined) }

    await expect(deleteAccountData(firestore, { auth, userId: 'user-a' })).resolves.toEqual({
      status: 'deleted',
    })
    expect(records.has('workspaces/personal')).toBe(false)
    expect(removeWorkspaceMember).toHaveBeenCalledWith(firestore, {
      workspaceId: 'guest',
      actorId: 'user-a',
      memberId: 'user-a',
      anonymize: true,
    })
    expect(records.has('billingPurchases/purchase')).toBe(false)
    expect(records.has('users/user-a')).toBe(false)
    expect(records.has('users/user-a/private/subscription')).toBe(false)
    expect(auth.deleteUser).toHaveBeenCalledWith('user-a')
  })

  it('can be retried after a partial failure and ignores a workspace already being deleted', async () => {
    const { firestore, records } = createFirestore({
      'workspaces/guest': {
        createdBy: 'user-b',
        memberIds: ['user-b', 'user-a'],
        members: { 'user-b': { role: 'owner' }, 'user-a': { role: 'member' } },
      },
      'workspaces/gone': {
        createdBy: 'user-c',
        memberIds: ['user-c', 'user-a'],
        members: { 'user-c': { role: 'owner' }, 'user-a': { role: 'member' } },
      },
      'users/user-a': { activeWorkspaceId: 'guest' },
    })
    const auth = { deleteUser: vi.fn().mockResolvedValue(undefined) }
    vi.mocked(removeWorkspaceMember)
      .mockRejectedValueOnce(new Error('transient'))
      .mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'not-found' }))
      .mockResolvedValue({ status: 'removed' })

    await expect(deleteAccountData(firestore, { auth, userId: 'user-a' })).rejects.toThrow('transient')
    expect(auth.deleteUser).not.toHaveBeenCalled()
    expect(records.has('users/user-a')).toBe(true)

    await expect(deleteAccountData(firestore, { auth, userId: 'user-a' })).resolves.toEqual({
      status: 'deleted',
    })
    expect(auth.deleteUser).toHaveBeenCalledWith('user-a')
  })
})
