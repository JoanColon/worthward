import { boot } from 'quasar/wrappers'

const KEYBOARD_THRESHOLD = 120

export function visualViewportMetrics(viewport, layoutHeight) {
  const height = Math.max(0, Math.round(viewport?.height || layoutHeight || 0))
  const offsetTop = Math.max(0, Math.round(viewport?.offsetTop || 0))
  const keyboardInset = Math.max(0, Math.round((layoutHeight || height) - height - offsetTop))
  const keyboardOpen = keyboardInset > KEYBOARD_THRESHOLD

  return { height, offsetTop, keyboardInset, keyboardOpen }
}

export function installMobileViewportTracking(windowObject = window, documentObject = document) {
  const root = documentObject.documentElement
  const viewport = windowObject.visualViewport
  let focusTimer = null

  function updateViewport() {
    const metrics = visualViewportMetrics(viewport, windowObject.innerHeight)
    if (!metrics.height) return

    root.style.setProperty('--app-visual-viewport-height', `${metrics.height}px`)
    root.style.setProperty('--app-visual-viewport-offset-top', `${metrics.offsetTop}px`)
    root.style.setProperty('--app-keyboard-inset', `${metrics.keyboardInset}px`)
    root.classList.toggle('app-keyboard-open', metrics.keyboardOpen)

    if (metrics.keyboardOpen && documentObject.activeElement) {
      windowObject.clearTimeout(focusTimer)
      focusTimer = windowObject.setTimeout(
        () => keepControlVisible(documentObject.activeElement),
        60,
      )
    }
  }

  function keepControlVisible(target) {
    if (!(target instanceof windowObject.HTMLElement)) return
    if (!target.matches('input, textarea, [contenteditable="true"]')) return

    const control = target.closest('.q-field') || target
    control.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
  }

  function keepFocusedControlVisible(event) {
    const target = event.target

    windowObject.clearTimeout(focusTimer)
    focusTimer = windowObject.setTimeout(() => {
      updateViewport()
      if (root.classList.contains('app-keyboard-open')) keepControlVisible(target)
    }, 180)
  }

  updateViewport()
  viewport?.addEventListener('resize', updateViewport)
  viewport?.addEventListener('scroll', updateViewport)
  windowObject.addEventListener('orientationchange', updateViewport)
  documentObject.addEventListener('focusin', keepFocusedControlVisible)

  return () => {
    windowObject.clearTimeout(focusTimer)
    viewport?.removeEventListener('resize', updateViewport)
    viewport?.removeEventListener('scroll', updateViewport)
    windowObject.removeEventListener('orientationchange', updateViewport)
    documentObject.removeEventListener('focusin', keepFocusedControlVisible)
    root.classList.remove('app-keyboard-open')
    root.style.removeProperty('--app-visual-viewport-height')
    root.style.removeProperty('--app-visual-viewport-offset-top')
    root.style.removeProperty('--app-keyboard-inset')
  }
}

export default boot(() => {
  installMobileViewportTracking()
})
