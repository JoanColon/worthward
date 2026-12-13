/** Permanently removes an account and its private financial data. */
import { removeWorkspaceMember } from '../workspaces/member-removal.js'
import { deleteWorkspaceData } from '../workspaces/service.js'
import { workspaceOwnerId } from '../workspaces/access.js'
import { isDemoWorkspaceId } from '../../shared/workspaces/demo.js'

async function deleteAccountData(firestore, { auth, userId }) {
  const memberships = await firestore
    .collection('workspaces')
    .where('memberIds', 'array-contains', userId)
    .get()
  const mutableMemberships = memberships.docs.filter(
    (document) => !isDemoWorkspaceId(document.id),
  )
  const owned = mutableMemberships.filter(
    (document) => workspaceOwnerId(document.data()) === userId,
  )

  // Idempotent and resumable: a retry after a partial failure only finds what is left. Workspaces of
  // other owners keep their data (the owner receives this user's ownership); the user's own
  // workspaces, shared ones included, are deleted. Nothing is transferred.
  for (const document of mutableMemberships.filter((candidate) => !owned.includes(candidate))) {
    try {
      await removeWorkspaceMember(firestore, {
        workspaceId: document.id,
        actorId: userId,
        memberId: userId,
        anonymize: true,
      })
    } catch (error) {
      // A workspace its owner is already deleting needs nothing from this user.
      if (error?.code !== 'not-found') throw error
    }
  }
  for (const document of owned) {
    await deleteWorkspaceData(firestore, document.ref)
  }
  const purchases = await firestore
    .collection('billingPurchases')
    .where('userId', '==', userId)
    .get()
  for (const purchase of purchases.docs) {
    await firestore.recursiveDelete(purchase.ref)
  }

  const userReference = firestore.collection('users').doc(userId)
  await firestore.recursiveDelete(userReference)
  await auth.deleteUser(userId)

  return { status: 'deleted' }
}

export { deleteAccountData }
