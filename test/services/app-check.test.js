import { beforeEach, describe, expect, it, vi } from 'vitest'

const plugin = vi.hoisted(() => ({ initialize: vi.fn(), getToken: vi.fn() }))
const sdk = vi.hoisted(() => ({ initializeAppCheck: vi.fn() }))

vi.mock('@capacitor-firebase/app-check', () => ({ FirebaseAppCheck: plugin }))
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: sdk.initializeAppCheck,
  ReCaptchaEnterpriseProvider: class {
    constructor(siteKey) {
      this.siteKey = siteKey
    }
  },
  CustomProvider: class {
    constructor(options) {
      this.getToken = options.getToken
    }
  },
}))

import { initializeNativeAppCheck, initializeWebAppCheck } from '../../src/firebase/app-check.js'

describe('native App Check', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    plugin.initialize.mockResolvedValue()
    plugin.getToken.mockResolvedValue({ token: 'native-token', expireTimeMillis: 1234 })
  })

  it('feeds the JS SDK with native tokens and initializes the plugin once', async () => {
    initializeNativeAppCheck({})
    const [, { provider }] = sdk.initializeAppCheck.mock.calls[0]

    await expect(provider.getToken()).resolves.toEqual({
      token: 'native-token',
      expireTimeMillis: 1234,
    })
    await provider.getToken()

    expect(plugin.initialize).toHaveBeenCalledTimes(1)
    expect(plugin.getToken).toHaveBeenLastCalledWith({ forceRefresh: true })
  })
})

describe('web App Check', () => {
  it('attests with reCAPTCHA Enterprise and renews tokens', () => {
    vi.clearAllMocks()
    initializeWebAppCheck({})
    const [, options] = sdk.initializeAppCheck.mock.calls[0]

    expect(options.provider.siteKey).toBeTruthy()
    expect(options.isTokenAutoRefreshEnabled).toBe(true)
  })
})
