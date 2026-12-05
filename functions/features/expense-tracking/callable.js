import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'
import { expenseTrackingMutationInput, mutateExpenseTracking as mutateData } from './service.js'

const mutateExpenseTracking = onCall({ region: 'europe-west1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication is required')
  try {
    const result = await mutateData(
      getFirestore(),
      expenseTrackingMutationInput(request.data, request.auth.uid),
    )
    return { ...result, month: {
      ...result.month,
      entries: result.month.entries.map((entry) => ({ ...entry, date: entry.date.toDate().toISOString() })),
      reconciliation: Object.fromEntries(Object.entries(result.month.reconciliation).map(([id, state]) => [id, {
        ...state, ...(state.reviewedAt ? { reviewedAt: state.reviewedAt.toDate().toISOString() } : {}),
      }])),
    } }
  } catch (error) {
    if (error instanceof HttpsError) throw error
    throw new HttpsError('failed-precondition', error.message)
  }
})

export { mutateExpenseTracking }
