import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'
import { expenseTrackingMutationInput, mutateExpenseTracking as mutateData } from './service.js'

const mutateExpenseTracking = onCall({ region: 'europe-west1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication is required')
  try {
    return await mutateData(
      getFirestore(),
      expenseTrackingMutationInput(request.data, request.auth.uid),
    )
  } catch (error) {
    if (error instanceof HttpsError) throw error
    throw new HttpsError('failed-precondition', error.message)
  }
})

export { mutateExpenseTracking }
