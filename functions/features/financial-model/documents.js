/** Helpers over Firestore documents and their client-facing shape. */
import { FieldValue } from 'firebase-admin/firestore'

/**
 * Returns a document array with one item replaced.
 */
function replaceDocument(items, itemId, data) {
  const index = items.findIndex(({ id }) => id === itemId)
  if (index >= 0) items[index] = { id: itemId, ...data }
}

/**
 * Adds creation or update audit metadata to a model item.
 */
function withAuditFields(item, userId, creating) {
  return {
    ...item,
    ...(creating ? { createdAt: FieldValue.serverTimestamp(), createdBy: userId } : {}),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: userId,
  }
}

/**
 * Builds the client-visible representation of a persisted item.
 */
function clientItem(id, item) {
  return { ...item, id, createdAt: null, updatedAt: null }
}

/**
 * Converts a Firestore snapshot into plain documents that include their IDs.
 */
function documents(snapshot) {
  return (snapshot?.docs || []).map((document) => ({ id: document.id, ...document.data() }))
}

export { clientItem, documents, replaceDocument, withAuditFields }
