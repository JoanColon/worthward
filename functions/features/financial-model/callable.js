/**
 * Firebase callable boundary for atomic financial-model mutations. It authenticates the caller, converts request data into service input, and maps domain failures to callable errors.
 */
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'
import * as logger from 'firebase-functions/logger'
import { toCallableError } from '../callable-errors.js'
import { legacyPositionResponse, translateLegacyPositionInput } from './position-compat.js'
import {
  financialModelMutationInput,
  mutateFinancialModel as mutateFinancialModelData,
} from './service.js'

/**
 * Validates and applies one model mutation plus all related projection and relationship writes in a Firestore transaction.
 */
const mutateFinancialModel = onCall({ region: 'europe-west1' }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Authentication is required')

  try {
    const firestore = getFirestore()
    const input = financialModelMutationInput(request.data, request.auth.uid)
    // LEGACY: an old client still sends the retired category-value operations.
    const translated = await translateLegacyPositionInput(firestore, input)
    if (!translated) return await mutateFinancialModelData(firestore, input)
    logger.warn('legacy-position-operation', { operation: input.operation, section: input.section })
    return legacyPositionResponse(input, await mutateFinancialModelData(firestore, translated))
  } catch (error) {
    throw toCallableError(error, { callable: 'mutateFinancialModel' })
  }
})

export { mutateFinancialModel }
