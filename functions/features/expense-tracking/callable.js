import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'
import { toCallableError } from '../callable-errors.js'
import { expenseTrackingMutationInput, mutateExpenseTracking as mutateData } from './service.js'

const mutateExpenseTracking = onCall({ region: 'europe-west1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication is required')
  try {
    await mutateData(getFirestore(), expenseTrackingMutationInput(request.data, request.auth.uid))
    // The client follows the written month through its subscription.
    return { status: 'saved' }
  } catch (error) {
    throw toCallableError(error, { callable: 'mutateExpenseTracking' })
  }
})

export { mutateExpenseTracking }
