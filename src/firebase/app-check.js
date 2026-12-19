import { CustomProvider, ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check'

// Public site key; the allowed domains are configured on the key itself.
const RECAPTCHA_ENTERPRISE_SITE_KEY = '6LdM-0suAAAAAFP8DL8F0AZ8j_6uinHmTrLeTDGq'

/**
 * Attests the web app with reCAPTCHA Enterprise. Development servers use the debug provider, whose
 * token (printed in the browser console) must be registered in the Firebase console.
 */
export function initializeWebAppCheck(firebaseApp) {
  if (import.meta.env.DEV) globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = true

  return initializeAppCheck(firebaseApp, {
    provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_ENTERPRISE_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  })
}

/**
 * The Android app talks to Firebase through the JS SDK, so it needs the SDK to attach the tokens
 * that the native Play Integrity provider issues. Development builds use the debug provider, whose
 * token (printed in Logcat) must be registered in the Firebase console.
 *
 * Call it before any other Firebase service issues a request.
 */
export function initializeNativeAppCheck(firebaseApp) {
  let initialization

  async function getToken() {
    // Do not resolve a promise with the plugin itself: the Capacitor proxy looks like a thenable.
    const { FirebaseAppCheck } = await import('@capacitor-firebase/app-check')
    initialization ??= FirebaseAppCheck.initialize({
      debugToken: import.meta.env.DEV,
      // The JS SDK already schedules the renewals.
      isTokenAutoRefreshEnabled: false,
    })
    await initialization
    const { token, expireTimeMillis } = await FirebaseAppCheck.getToken({
      // The JS SDK caches tokens and only asks when it needs a new one. Returning the native cached
      // token at renewal time would make it ask again in a tight loop.
      forceRefresh: true,
    })
    return { token, expireTimeMillis }
  }

  return initializeAppCheck(firebaseApp, {
    provider: new CustomProvider({ getToken }),
    isTokenAutoRefreshEnabled: true,
  })
}
