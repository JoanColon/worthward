/**
 * Single mapping from service failures to Firebase callable errors. Domain validation keeps its
 * message; typed errors keep their code; infrastructure and programming errors are logged and
 * returned as generic `internal` errors so a failure never looks like a validation problem.
 */
import { HttpsError } from 'firebase-functions/https'
import * as logger from 'firebase-functions/logger'

const PASS_THROUGH_CODES = new Set([
  'aborted',
  'already-exists',
  'deadline-exceeded',
  'failed-precondition',
  'invalid-argument',
  'not-found',
  'permission-denied',
  'resource-exhausted',
  'unauthenticated',
  'unavailable',
])
const GRPC_ABORTED = 10
const DOCUMENT_TOO_LARGE_PATTERN = /exceeds the maximum allowed size|document.*too large/i

/** Creates a service error that the callable layer returns with the same code. */
export function domainError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/** Converts any service failure into the HttpsError the client receives. */
export function toCallableError(error, context = {}) {
  if (error instanceof HttpsError) return error
  if (typeof error?.code === 'string' && PASS_THROUGH_CODES.has(error.code)) {
    return new HttpsError(
      error.code,
      error.message || 'The operation could not be completed',
      error.details,
    )
  }
  if (DOCUMENT_TOO_LARGE_PATTERN.test(String(error?.message || ''))) {
    logger.error('Financial record size limit reached', { ...context, error: error.message })
    return new HttpsError('resource-exhausted', FINANCIAL_YEAR_SIZE_MESSAGE)
  }
  if (error?.code === GRPC_ABORTED) {
    return new HttpsError('aborted', 'The workspace changed while saving. Please try again.')
  }
  const isInfrastructure = typeof error?.code === 'number' || typeof error?.code === 'string'
  const isProgrammingError =
    error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError
  if (isInfrastructure || isProgrammingError || !error?.message) {
    logger.error('Callable failed', { ...context, error: error?.message || String(error) })
    return new HttpsError('internal', 'The operation could not be completed')
  }
  return new HttpsError('failed-precondition', error.message)
}

export const FINANCIAL_YEAR_SIZE_MESSAGE =
  'This workspace has reached the maximum size for the records of this year. Archive or merge expense items to add more.'
