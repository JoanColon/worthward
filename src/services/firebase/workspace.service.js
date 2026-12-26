import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, db, functions } from '@/firebase/firebase'
import {
  DEMO_ACCESS_ENABLED,
  DEMO_WORKSPACE_ID,
  assertMutableWorkspaceId,
} from '@/domain/access/demo-workspace'

export async function getUserWorkspaces() {
  const user = auth.currentUser
  if (!user) throw new Error('Authentication is required')
  const workspacesQuery = query(
    collection(db, 'workspaces'),
    where('memberIds', 'array-contains', user.uid),
  )
  const [workspaceSnapshot, demoSnapshot] = await Promise.all([
    getDocs(workspacesQuery),
    DEMO_ACCESS_ENABLED ? getDoc(doc(db, 'workspaces', DEMO_WORKSPACE_ID)).catch(() => null) : null,
  ])

  return [
    ...workspaceSnapshot.docs.map((workspaceDocument) => ({
      id: workspaceDocument.id,
      ...workspaceDocument.data(),
    })),
    ...(demoSnapshot?.exists()
      ? [{ id: demoSnapshot.id, ...demoSnapshot.data(), accessMode: 'demo-read-only' }]
      : []),
  ]
}

export function subscribeUserWorkspaces(userId, onValue, onError) {
  const workspacesQuery = query(
    collection(db, 'workspaces'),
    where('memberIds', 'array-contains', userId),
  )
  return onSnapshot(
    workspacesQuery,
    (snapshot) =>
      onValue(
        snapshot.docs.map((workspaceDocument) => ({
          id: workspaceDocument.id,
          ...workspaceDocument.data(),
        })),
      ),
    onError,
  )
}

export async function createWorkspace({ name, initialization }) {
  const result = await httpsCallable(functions, 'createWorkspace')({ name, initialization })
  return result.data
}

export async function deleteWorkspace(workspaceId) {
  assertMutableWorkspaceId(workspaceId)
  await httpsCallable(functions, 'deleteWorkspace')({ workspaceId })
}

export async function updateWorkspaceSettings(workspaceId, settings) {
  assertMutableWorkspaceId(workspaceId)
  const result = await httpsCallable(
    functions,
    'updateWorkspaceSettings',
  )({
    workspaceId,
    currency: settings.currency,
    memberNames: settings.memberNames,
    memberAvatars: settings.memberAvatars,
    confirmNoConversion: settings.confirmNoConversion === true,
  })
  return result.data
}

export async function listWorkspaceInvites(workspaceId) {
  assertMutableWorkspaceId(workspaceId)
  const result = await httpsCallable(functions, 'listWorkspaceInvites')({ workspaceId })
  return result.data.invites
}

export async function revokeWorkspaceInvite(workspaceId, inviteId) {
  assertMutableWorkspaceId(workspaceId)
  const result = await httpsCallable(functions, 'revokeWorkspaceInvite')({ workspaceId, inviteId })
  return result.data
}

/** Removes a member (owner) or, without `memberId`, makes the caller leave the workspace. */
export async function removeWorkspaceMember(workspaceId, memberId = null) {
  assertMutableWorkspaceId(workspaceId)
  const result = await httpsCallable(functions, 'removeWorkspaceMember')({ workspaceId, memberId })
  return result.data
}

export async function createWorkspaceInvite(workspaceId) {
  assertMutableWorkspaceId(workspaceId)
  const result = await httpsCallable(functions, 'createWorkspaceInvite')({ workspaceId })
  return result.data
}

export async function getWorkspaceInvite(token) {
  const result = await httpsCallable(functions, 'getWorkspaceInvite')({ token })
  return result.data
}

export async function acceptWorkspaceInvite(token) {
  const result = await httpsCallable(functions, 'acceptWorkspaceInvite')({ token })
  return result.data
}
