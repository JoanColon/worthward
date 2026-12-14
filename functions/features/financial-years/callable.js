/**
 * Firebase callable boundary for ensuring the current financial year. It validates membership and creates the open month when it is missing.
 */
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'
import * as logger from 'firebase-functions/logger'
import { assertWorkspaceCapability } from '../workspaces/access.js'
import { ensureOpenMonth, madridToday } from './service.js'

/**
 * Exposes the authenticated callable that ensures the current financial year.
 */
const ensureFinancialYear = onCall({ region: 'europe-west1' }, async (request) => {
  const startedAt = Date.now()
  try {
    const result = await handleFinancialYearRequest(request)
    logger.info('Financial year ensured', {
      workspaceId: request.data?.workspaceId || null,
      year: request.data?.year || null,
      durationMs: Date.now() - startedAt,
      status: result.status,
    })
    return result
  } catch (error) {
    logger.error('Financial year ensure failed', {
      workspaceId: request.data?.workspaceId || null,
      year: request.data?.year || null,
      durationMs: Date.now() - startedAt,
      error: error?.message || String(error),
    })
    throw error
  }
})

/**
 * Validates a callable request and creates the open month when it is missing.
 */
async function handleFinancialYearRequest(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication is required')
  const workspaceId = String(request.data?.workspaceId || '')
  const year = Number(request.data?.year)
  if (!workspaceId || !Number.isInteger(year)) {
    throw new HttpsError('invalid-argument', 'A workspace and valid year are required')
  }
  if (year !== Number(madridToday().slice(0, 4))) {
    throw new HttpsError('invalid-argument', 'Only the current financial year can be ensured')
  }
  const firestore = getFirestore()
  await assertWorkspaceCapability(
    firestore,
    { workspaceId, userId: request.auth.uid },
    'canWrite',
  )
  return ensureOpenMonth(firestore, workspaceId)
}

export { ensureFinancialYear }
