import { describe, expect, it, vi } from 'vitest'
import {
  FINANCIAL_YEAR_SIZE_MESSAGE,
  domainError,
  toCallableError,
} from '../../functions/features/callable-errors.js'

vi.mock('../../functions/node_modules/firebase-functions/lib/logger/index.js', () => ({
  error: vi.fn(),
}))

describe('toCallableError', () => {
  it('keeps the message of a plain domain validation error as failed-precondition', () => {
    const error = toCallableError(new Error('Ownership must add up to 100%'))
    expect(error.code).toBe('failed-precondition')
    expect(error.message).toBe('Ownership must add up to 100%')
  })

  it('keeps typed codes', () => {
    const error = toCallableError(domainError('resource-exhausted', FINANCIAL_YEAR_SIZE_MESSAGE))
    expect(error.code).toBe('resource-exhausted')
    expect(error.message).toBe(FINANCIAL_YEAR_SIZE_MESSAGE)
  })

  it('keeps the details the client needs to tell one typed failure from another', () => {
    const failure = domainError('resource-exhausted', 'Full')
    failure.details = { reason: 'model-item-limit' }
    expect(toCallableError(failure).details).toEqual({ reason: 'model-item-limit' })
  })

  it('maps Firestore size, contention and infrastructure failures without leaking raw messages', () => {
    expect(
      toCallableError(Object.assign(new Error('3 INVALID_ARGUMENT: Document exceeds the maximum allowed size'), { code: 3 })),
    ).toMatchObject({ code: 'resource-exhausted', message: FINANCIAL_YEAR_SIZE_MESSAGE })
    expect(toCallableError(Object.assign(new Error('10 ABORTED: contention'), { code: 10 }))).toMatchObject({
      code: 'aborted',
    })
    const internal = toCallableError(Object.assign(new Error('14 UNAVAILABLE: secret host'), { code: 14 }))
    expect(internal).toMatchObject({ code: 'internal', message: 'The operation could not be completed' })
    expect(toCallableError(new TypeError('x is undefined'))).toMatchObject({ code: 'internal' })
  })
})
