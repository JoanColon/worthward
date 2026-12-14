// Pure helpers for the global mobile keyboard handling (see src/boot/mobile-viewport.js).
// Kept free of DOM globals so the geometry can be unit tested.

// Smallest viewport shrink treated as a software keyboard (below this: URL bar, rounding).
export const KEYBOARD_MIN_INSET = 80
// Breathing room kept between the active field and the edge of the usable area (--space-3).
export const VISIBILITY_MARGIN = 12
export const EDITABLE_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="file"]), textarea, [contenteditable=""], [contenteditable="true"]'

/**
 * Derives the keyboard state from the layout and visual viewports.
 *
 * `baselineHeight` is the tallest layout height seen at the current width, i.e. the
 * viewport without keyboard. It covers both platform behaviours:
 *  - overlay (iOS, Chrome): innerHeight stays, visualViewport shrinks;
 *  - resize (Android WebView, adjustResize): innerHeight and visualViewport shrink together.
 * `layoutResized` tells the CSS whether the OS already made room, so the page is never
 * compensated twice.
 */
export function keyboardMetrics({ viewport, layoutHeight, baselineHeight, editableFocused }) {
  const baseline = Math.max(baselineHeight || 0, layoutHeight || 0)
  const height = Math.max(0, Math.round(viewport?.height || layoutHeight || 0))
  const offsetTop = Math.max(0, Math.round(viewport?.offsetTop || 0))
  const visibleBottom = height + offsetTop
  const keyboardInset = Math.max(0, Math.round(baseline - visibleBottom))
  const layoutResized = Math.round(baseline - (layoutHeight || baseline)) >= KEYBOARD_MIN_INSET
  // A shrink only counts as keyboard while an editable control has focus, so browser chrome
  // changes or split-screen resizes do not hide the footer.
  const keyboardOpen = Boolean(editableFocused) && keyboardInset >= KEYBOARD_MIN_INSET

  return { height, offsetTop, keyboardInset, keyboardOpen, layoutResized }
}

/** Tracks the keyboard-free layout height, resetting when the width (orientation) changes. */
export function nextBaseline(previous, { width, layoutHeight, keyboardOpen }) {
  if (!previous || previous.width !== width) return { width, height: layoutHeight }
  if (keyboardOpen) return previous
  return { width, height: Math.max(previous.height, layoutHeight) }
}

/** Returns the scroll delta that makes `rect` fit inside `area`, or 0 if it already does. */
export function scrollDeltaToReveal(rect, area, margin = VISIBILITY_MARGIN) {
  const top = area.top + margin
  const bottom = area.bottom - margin
  if (bottom - top < rect.bottom - rect.top) return Math.round(rect.top - top)
  if (rect.top < top) return Math.round(rect.top - top)
  if (rect.bottom > bottom) return Math.round(rect.bottom - bottom)
  return 0
}

/** Intersects the scroll container, the visual viewport and fixed chrome into the usable area. */
export function usableArea({ container, viewport, headerBottom = 0, footerTop = Infinity }) {
  const top = Math.max(container.top, viewport.top, headerBottom)
  const bottom = Math.min(container.bottom, viewport.bottom, footerTop)
  return { top, bottom }
}
