import { boot } from 'quasar/wrappers'
import {
  EDITABLE_SELECTOR,
  keyboardMetrics,
  nextBaseline,
  scrollDeltaToReveal,
  usableArea,
} from '@/utils/keyboard-viewport'

const MAX_REVEAL_PASSES = 4
const SETTLE_MS = 350

function installMobileViewportTracking(windowObject = window, documentObject = document) {
  const root = documentObject.documentElement
  const viewport = windowObject.visualViewport
  let baseline = null
  let active = null
  let frame = 0
  let settleTimer = 0
  let passes = 0

  function editableTarget(element) {
    return element instanceof windowObject.HTMLElement && element.matches(EDITABLE_SELECTOR)
      ? element
      : null
  }

  function updateViewport() {
    const layoutHeight = windowObject.innerHeight
    const probe = keyboardMetrics({
      viewport,
      layoutHeight,
      baselineHeight: baseline?.height,
      editableFocused: Boolean(active),
    })
    baseline = nextBaseline(baseline, {
      width: windowObject.innerWidth,
      layoutHeight,
      keyboardOpen: probe.keyboardOpen,
    })
    const metrics = keyboardMetrics({
      viewport,
      layoutHeight,
      baselineHeight: baseline.height,
      editableFocused: Boolean(active),
    })
    if (!metrics.height) return metrics

    root.style.setProperty('--app-visual-viewport-height', `${metrics.height}px`)
    root.style.setProperty('--app-visual-viewport-offset-top', `${metrics.offsetTop}px`)
    // Only the part the OS did not already absorb by resizing the WebView.
    root.style.setProperty(
      '--app-keyboard-inset',
      `${metrics.layoutResized ? 0 : metrics.keyboardInset}px`,
    )
    root.classList.toggle('app-keyboard-open', metrics.keyboardOpen)
    return metrics
  }

  function scrollContainer(element) {
    for (let node = element.parentElement; node; node = node.parentElement) {
      const { overflowY } = windowObject.getComputedStyle(node)
      if (/(auto|scroll|overlay)/.test(overflowY) && node.scrollHeight > node.clientHeight + 1) {
        return node
      }
    }
    return documentObject.scrollingElement || root
  }

  function fixedChromeBounds(container) {
    let headerBottom = 0
    let footerTop = Infinity
    documentObject.querySelectorAll('.q-header, .q-footer').forEach((node) => {
      if (container.contains(node) || node.contains(active)) return
      const rect = node.getBoundingClientRect()
      if (!rect.height || windowObject.getComputedStyle(node).display === 'none') return
      if (node.classList.contains('q-header')) headerBottom = Math.max(headerBottom, rect.bottom)
      else footerTop = Math.min(footerTop, rect.top)
    })
    return { headerBottom, footerTop }
  }

  // Scrolls only as far as needed and re-measures; bounded so it can never loop.
  function revealActive() {
    frame = 0
    if (!active || !active.isConnected || !root.classList.contains('app-keyboard-open')) return

    const control = active.closest('.q-field') || active
    const container = scrollContainer(control)
    const isDocument = container === documentObject.scrollingElement || container === root
    const containerRect = isDocument
      ? { top: 0, bottom: windowObject.innerHeight }
      : container.getBoundingClientRect()
    const vv = {
      top: viewport?.offsetTop || 0,
      bottom: (viewport?.offsetTop || 0) + (viewport?.height || windowObject.innerHeight),
    }
    const area = usableArea({
      container: containerRect,
      viewport: vv,
      ...fixedChromeBounds(container),
    })
    const delta = scrollDeltaToReveal(control.getBoundingClientRect(), area)
    if (!delta || passes >= MAX_REVEAL_PASSES) return

    passes += 1
    if (isDocument) windowObject.scrollBy(0, delta)
    else container.scrollTop += delta
    scheduleReveal()
  }

  function scheduleReveal() {
    if (frame) return
    frame = windowObject.requestAnimationFrame(revealActive)
  }

  // The keyboard animates for a while: every resize restarts the pass budget, and a final
  // check once it settles covers platforms that fire a single late resize.
  function onViewportChange() {
    updateViewport()
    passes = 0
    scheduleReveal()
    windowObject.clearTimeout(settleTimer)
    settleTimer = windowObject.setTimeout(() => {
      passes = 0
      scheduleReveal()
    }, SETTLE_MS)
  }

  function onFocusIn(event) {
    const target = editableTarget(event.target)
    if (!target) return
    active = target
    passes = 0
    updateViewport()
    scheduleReveal()
    windowObject.clearTimeout(settleTimer)
    settleTimer = windowObject.setTimeout(onViewportChange, SETTLE_MS)
  }

  function onFocusOut(event) {
    if (event.target !== active) return
    // Focus moving to another field fires focusin right after; only clear when it does not.
    windowObject.setTimeout(() => {
      if (editableTarget(documentObject.activeElement)) return
      active = null
      updateViewport()
    }, 0)
  }

  updateViewport()
  viewport?.addEventListener('resize', onViewportChange)
  viewport?.addEventListener('scroll', onViewportChange)
  windowObject.addEventListener('resize', onViewportChange)
  windowObject.addEventListener('orientationchange', onViewportChange)
  documentObject.addEventListener('focusin', onFocusIn)
  documentObject.addEventListener('focusout', onFocusOut)

  return () => {
    windowObject.cancelAnimationFrame(frame)
    windowObject.clearTimeout(settleTimer)
    viewport?.removeEventListener('resize', onViewportChange)
    viewport?.removeEventListener('scroll', onViewportChange)
    windowObject.removeEventListener('resize', onViewportChange)
    windowObject.removeEventListener('orientationchange', onViewportChange)
    documentObject.removeEventListener('focusin', onFocusIn)
    documentObject.removeEventListener('focusout', onFocusOut)
    root.classList.remove('app-keyboard-open')
    root.style.removeProperty('--app-visual-viewport-height')
    root.style.removeProperty('--app-visual-viewport-offset-top')
    root.style.removeProperty('--app-keyboard-inset')
  }
}

export default boot(() => {
  installMobileViewportTracking()
})
