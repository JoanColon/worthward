import { Capacitor } from '@capacitor/core'
import { PLAY_STORE_URL } from '@/services/google-play-subscriptions'

// Returns 'shared' | 'copied' | 'cancelled'. Throws if nothing could be done.
export async function shareApp({ title, text }) {
  const payload = { title, text, url: PLAY_STORE_URL }

  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share')
      await Share.share({ ...payload, dialogTitle: title })
      return 'shared'
    }
    if (typeof navigator.share === 'function') {
      await navigator.share(payload)
      return 'shared'
    }
  } catch (error) {
    if (isShareCancelled(error)) return 'cancelled'
    throw error
  }

  await navigator.clipboard.writeText(PLAY_STORE_URL)
  return 'copied'
}

function isShareCancelled(error) {
  return error?.name === 'AbortError' || /cancel/i.test(error?.message ?? '')
}
