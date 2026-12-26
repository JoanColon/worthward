import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('Your Strategy page', () => {
  const page = readFileSync('src/pages/WhatIfStrategyPage.vue', 'utf8')

  it('starts with the savings allocation, even when there is nothing to project', () => {
    const card = page.slice(page.indexOf('<StrategySavingsCard'))
    expect(page.indexOf('<StrategySavingsCard')).toBeLessThan(page.indexOf('v-if="!hasProjection"'))
    expect(card.slice(0, card.indexOf('/>'))).not.toMatch(/v-if/)
  })

  it('opens the settings on the allocation or on the assumptions', () => {
    expect(page).toMatch(/@edit="openSettings\('allocation'\)"/)
    expect(page).toMatch(/@click="openSettings\('financial'\)"/)
  })
})
