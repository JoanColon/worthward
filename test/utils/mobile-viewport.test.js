import { describe, expect, it } from 'vitest'
import {
  keyboardMetrics,
  nextBaseline,
  scrollDeltaToReveal,
  usableArea,
} from '../../src/utils/keyboard-viewport.js'

describe('keyboardMetrics', () => {
  it('detects an overlay keyboard (visualViewport shrinks, layout does not)', () => {
    expect(
      keyboardMetrics({
        viewport: { height: 412.4, offsetTop: 3.6 },
        layoutHeight: 800,
        baselineHeight: 800,
        editableFocused: true,
      }),
    ).toEqual({
      height: 412,
      offsetTop: 4,
      keyboardInset: 384,
      keyboardOpen: true,
      layoutResized: false,
    })
  })

  it('detects a resized WebView (Android adjustResize) without compensating twice', () => {
    const metrics = keyboardMetrics({
      viewport: { height: 450, offsetTop: 0 },
      layoutHeight: 450,
      baselineHeight: 800,
      editableFocused: true,
    })
    expect(metrics.keyboardOpen).toBe(true)
    expect(metrics.layoutResized).toBe(true)
    expect(metrics.keyboardInset).toBe(350)
  })

  it('ignores shrinks without a focused editable control or below the minimum', () => {
    const base = { viewport: { height: 450, offsetTop: 0 }, layoutHeight: 450, baselineHeight: 800 }
    expect(keyboardMetrics({ ...base, editableFocused: false }).keyboardOpen).toBe(false)
    expect(
      keyboardMetrics({
        viewport: { height: 760, offsetTop: 0 },
        layoutHeight: 800,
        baselineHeight: 800,
        editableFocused: true,
      }).keyboardOpen,
    ).toBe(false)
  })

  it('falls back to the layout viewport', () => {
    expect(
      keyboardMetrics({
        viewport: undefined,
        layoutHeight: 800,
        baselineHeight: 0,
        editableFocused: true,
      }),
    ).toMatchObject({ height: 800, keyboardInset: 0, keyboardOpen: false })
  })
})

describe('nextBaseline', () => {
  it('keeps the tallest keyboard-free height and freezes while the keyboard is open', () => {
    let b = nextBaseline(null, { width: 400, layoutHeight: 800, keyboardOpen: false })
    b = nextBaseline(b, { width: 400, layoutHeight: 450, keyboardOpen: true })
    expect(b.height).toBe(800)
    b = nextBaseline(b, { width: 400, layoutHeight: 820, keyboardOpen: false })
    expect(b.height).toBe(820)
  })

  it('resets on width change (rotation)', () => {
    const b = nextBaseline(
      { width: 400, height: 800 },
      { width: 800, layoutHeight: 380, keyboardOpen: false },
    )
    expect(b).toEqual({ width: 800, height: 380 })
  })
})

describe('scrollDeltaToReveal', () => {
  const area = { top: 56, bottom: 400 }
  it('returns 0 when the field is fully visible with margin', () => {
    expect(scrollDeltaToReveal({ top: 200, bottom: 250 }, area)).toBe(0)
  })
  it('scrolls down only as much as needed when hidden below', () => {
    expect(scrollDeltaToReveal({ top: 380, bottom: 430 }, area)).toBe(42)
  })
  it('scrolls up when hidden under the header', () => {
    expect(scrollDeltaToReveal({ top: 40, bottom: 90 }, area)).toBe(-28)
  })
  it('aligns the top when the field is taller than the area', () => {
    expect(scrollDeltaToReveal({ top: 100, bottom: 600 }, area)).toBe(32)
  })
})

describe('usableArea', () => {
  it('intersects container, visual viewport, header and footer', () => {
    expect(
      usableArea({
        container: { top: 0, bottom: 800 },
        viewport: { top: 0, bottom: 450 },
        headerBottom: 56,
        footerTop: 700,
      }),
    ).toEqual({ top: 56, bottom: 450 })
  })
})
