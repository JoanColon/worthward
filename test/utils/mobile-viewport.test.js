import { describe, expect, it } from 'vitest'
import { visualViewportMetrics } from '../../src/boot/mobile-viewport.js'

describe('mobile visual viewport metrics', () => {
  it('uses the visible viewport and detects an open software keyboard', () => {
    expect(visualViewportMetrics({ height: 412.4, offsetTop: 3.6 }, 800)).toEqual({
      height: 412,
      offsetTop: 4,
      keyboardInset: 384,
      keyboardOpen: true,
    })
  })

  it('falls back to the layout viewport without reporting a keyboard', () => {
    expect(visualViewportMetrics(undefined, 800)).toEqual({
      height: 800,
      offsetTop: 0,
      keyboardInset: 0,
      keyboardOpen: false,
    })
  })
})
