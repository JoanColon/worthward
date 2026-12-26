import { resolveMemberAvatar } from '../../functions/shared/workspaces/member-avatar.js'

export function getWorkspaceMembers(workspace) {
  const memberIds = [...new Set((workspace?.memberIds || []).filter(Boolean))]
  const entries = memberIds.map((id) => {
    const member = workspace?.members?.[id] || {}
    const name = member.displayName?.split('@')[0] || 'Member'
    return {
      id,
      name,
      ...resolveMemberAvatar({ ...member, displayName: name }),
    }
  })
  return entries
}

export function isSharedWorkspace(workspace) {
  return Object.keys(workspace.members || {}).length > 1
}
