import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}))

import {
  isReviewDue,
  recordAppSession,
  REVIEW_COOLDOWN_DAYS,
  REVIEW_MIN_DAYS,
  REVIEW_MIN_SESSIONS,
} from '@/services/in-app-review'

const DAY = 24 * 60 * 60 * 1000

function memoryStorage(initial) {
  const data = new Map(initial ? [['worthward.inAppReview', JSON.stringify(initial)]] : [])
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
}

describe('in-app review eligibility', () => {
  it('is not due without enough sessions or days', () => {
    const now = 100 * DAY
    expect(isReviewDue({ storage: memoryStorage(), now })).toBe(false)
    expect(
      isReviewDue({
        storage: memoryStorage({ firstSeenAt: now - 30 * DAY, sessions: REVIEW_MIN_SESSIONS - 1 }),
        now,
      }),
    ).toBe(false)
    expect(
      isReviewDue({
        storage: memoryStorage({
          firstSeenAt: now - (REVIEW_MIN_DAYS - 1) * DAY,
          sessions: REVIEW_MIN_SESSIONS,
        }),
        now,
      }),
    ).toBe(false)
  })

  it('is due once engaged and respects the cooldown', () => {
    const now = 400 * DAY
    const engaged = { firstSeenAt: now - 30 * DAY, sessions: REVIEW_MIN_SESSIONS }
    expect(isReviewDue({ storage: memoryStorage(engaged), now })).toBe(true)
    expect(
      isReviewDue({
        storage: memoryStorage({
          ...engaged,
          lastRequestedAt: now - (REVIEW_COOLDOWN_DAYS - 1) * DAY,
        }),
        now,
      }),
    ).toBe(false)
    expect(
      isReviewDue({
        storage: memoryStorage({ ...engaged, lastRequestedAt: now - REVIEW_COOLDOWN_DAYS * DAY }),
        now,
      }),
    ).toBe(true)
  })

  it('counts sessions and keeps the first launch date', () => {
    const storage = memoryStorage()
    recordAppSession({ storage, now: 10 })
    recordAppSession({ storage, now: 20 })
    expect(JSON.parse(storage.getItem('worthward.inAppReview'))).toEqual({
      firstSeenAt: 10,
      sessions: 2,
    })
  })
})
