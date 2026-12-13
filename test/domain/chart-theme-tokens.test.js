import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CHART_COLORS } from '@/config/chart-theme'

// ECharts needs literal colours, so chart-theme.js repeats the palette. `_tokens.scss` is the source
// of truth: this test fails when the two drift apart.
const tokens = Object.fromEntries(
  [
    ...readFileSync('src/css/foundation/_tokens.scss', 'utf8').matchAll(
      /--(color-[\w-]+):\s*(#[0-9a-f]{6})/gi,
    ),
  ].map(([, name, value]) => [name, value.toLowerCase()]),
)

describe('chart palette', () => {
  it.each([
    ['ink', 'color-ink'],
    ['copy', 'color-copy'],
    ['muted', 'color-muted'],
    ['axis', 'color-line-strong'],
    ['axisSoft', 'color-line'],
    ['grid', 'color-chart-track'],
    ['primary', 'color-primary'],
    ['success', 'color-success'],
    ['successDark', 'color-success-dark'],
    ['danger', 'color-danger'],
    ['purple', 'color-purple'],
    ['warning', 'color-warning'],
  ])('%s matches the %s token', (key, token) => {
    expect(CHART_COLORS[key].toLowerCase()).toBe(tokens[token])
  })
})
