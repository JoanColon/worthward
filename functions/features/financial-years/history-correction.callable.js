import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'
import * as logger from 'firebase-functions/logger'
import { assertWorkspaceCapability } from '../workspaces/access.js'
import { correctFinancialHistory, historyCorrectionInput } from './history-correction.service.js'

/**
 * Authenticated boundary for explicit historical corrections. Writing is a membership capability,
 * not a Pro one; the demo workspace is read-only.
 */
const correctFinancialHistoryValue = onCall({ region: 'europe-west1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication is required')
  const input = historyCorrectionInput(request.data, request.auth.uid)
  try {
    const firestore = getFirestore()
    await assertWorkspaceCapability(
      firestore,
      { workspaceId: input.workspaceId, userId: request.auth.uid },
      'canWrite',
    )
    const result = await correctFinancialHistory(firestore, input)
    logger.info('Financial history corrected', {
      workspaceId: input.workspaceId,
      period: input.period,
      section: input.section,
    })
    return result
  } catch (error) {
    if (error instanceof HttpsError) throw error
    throw new HttpsError(
      error.code === 'permission-denied' || error.code === 'not-found' ?
        error.code :
        'failed-precondition',
      error.message,
    )
  }
})

export { correctFinancialHistoryValue }
