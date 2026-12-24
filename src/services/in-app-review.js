import { Capacitor } from '@capacitor/core'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'

const STORAGE_KEY = 'worthward.inAppReview'
const DAY_MS = 24 * 60 * 60 * 1000
export const REVIEW_MIN_SESSIONS = 5
export const REVIEW_MIN_DAYS = 7
export const REVIEW_COOLDOWN_DAYS = 90

function readState(storage) {
  try {
    return JSON.parse(storage.getItem(STORAGE_KEY)) ?? {}
  } catch {
    return {}
  }
}

function writeState(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Without storage no review is requested, because eligibility cannot be tracked.
  }
}

/** Counts one app launch and stamps the first one. Call once per launch. */
export function recordAppSession({ storage = localStorage, now = Date.now() } = {}) {
  const state = readState(storage)
  writeState(storage, {
    ...state,
    firstSeenAt: state.firstSeenAt ?? now,
    sessions: (state.sessions ?? 0) + 1,
  })
}

export function isReviewDue({ storage = localStorage, now = Date.now() } = {}) {
  const { firstSeenAt, sessions = 0, lastRequestedAt } = readState(storage)
  if (!firstSeenAt || sessions < REVIEW_MIN_SESSIONS) return false
  if (now - firstSeenAt < REVIEW_MIN_DAYS * DAY_MS) return false
  return !lastRequestedAt || now - lastRequestedAt >= REVIEW_COOLDOWN_DAYS * DAY_MS
}

/**
 * Asks Google Play to show its native review sheet when a positive milestone has been reached and
 * the local engagement and cooldown rules allow it. Play decides whether the sheet is displayed
 * and never reports the outcome, so every attempt starts the cooldown.
 */
export async function requestReviewIfDue({
  workspaceId,
  storage = localStorage,
  now = Date.now(),
} = {}) {
  if (
    !Capacitor.isNativePlatform() ||
    Capacitor.getPlatform() !== 'android' ||
    isDemoWorkspaceId(workspaceId) ||
    !isReviewDue({ storage, now })
  ) {
    return false
  }

  writeState(storage, { ...readState(storage), lastRequestedAt: now })
  try {
    const { InAppReview } = await import('@capacitor-community/in-app-review')
    await InAppReview.requestReview()
    return true
  } catch {
    return false
  }
}
