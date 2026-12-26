import { describe, expect, it } from 'vitest'
import { getWorkspaceMembers } from '../../src/utils/workspace-members.js'

describe('workspace members', () => {
  it('uses memberIds as the source of membership and members only as profile data', () => {
    expect(
      getWorkspaceMembers({
        memberIds: ['current-user'],
        members: {
          'current-user': { displayName: 'Joan' },
          'stale-user': { displayName: 'Stale' },
        },
      }),
    ).toEqual([{ id: 'current-user', name: 'Joan', avatarInitials: 'J', avatarColor: 'slate' }])
  })

  it('exposes the customized avatar and never the profile photo', () => {
    const [member] = getWorkspaceMembers({
      memberIds: ['a'],
      members: {
        a: {
          displayName: 'Joan',
          photoURL: 'https://example.com/photo',
          avatarInitials: 'JX',
          avatarColor: 'teal',
        },
      },
    })
    expect(member).toEqual({ id: 'a', name: 'Joan', avatarInitials: 'JX', avatarColor: 'teal' })
  })
})
