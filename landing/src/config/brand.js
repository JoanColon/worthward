import { SITE } from './site.js'

export const BRAND = Object.freeze({
  ...SITE,
  currentAppUrl: import.meta.env.VITE_APP_URL || 'https://app.worthwardapp.com',
})

export const registerUrl = `${BRAND.currentAppUrl}/#/?register=1`

export const NAV_LINKS = [
  { label: 'Product', href: '/#product' },
  { label: 'Key features', href: '/#key-features' },
  { label: 'Learn', href: '/learn/', section: 'learn' },
  { label: 'Pricing', href: '/#pricing' },
]
