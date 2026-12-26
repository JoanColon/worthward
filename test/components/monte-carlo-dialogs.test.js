import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/en-US'

const read = (path) =>
  readFileSync(new URL(`../../src/components/${path}`, import.meta.url), 'utf8')
const strategy = read('what-if/StrategyMonteCarloDialog.vue')
const retirement = read('retirement/RetirementMonteCarloDialog.vue')
const frame = read('financial/MonteCarloDialog.vue')
const slot = (source, name) =>
  source.slice(
    source.indexOf(`<template #${name}>`),
    name === 'details'
      ? source.indexOf('<template #assumptions>')
      : source.indexOf('<script setup>'),
  )
const summary = (source) => source.slice(0, source.indexOf('<template #details>'))

describe('Monte Carlo dialogs of Your Strategy and Retirement', () => {
  it.each([
    ['Your Strategy', strategy],
    ['Retirement', retirement],
  ])('%s shares the frame, the outcomes, the probability and the table', (_, source) => {
    expect(source).toMatch(/<MonteCarloDialog\b/)
    expect(source).toMatch(/@run-again="runAgain"/)
    expect(summary(source)).toMatch(/<MonteCarloOutcomes\s+v-model:basis="basis"/)
    expect(summary(source)).toMatch(/<MonteCarloProbability/)
    expect(slot(source, 'details')).toMatch(/<MonteCarloPercentileTable/)
  })

  it('keeps the advanced sections closed by default', () => {
    expect(frame).toMatch(/reactive\(\{ details: false, assumptions: false \}\)/)
  })

  it('leaves the chance of reaching Freedom at any point to the detailed results', () => {
    expect(summary(strategy)).toMatch(/freedom\.metAtEndProbability/)
    expect(summary(strategy)).not.toMatch(/reachedProbability/)
    expect(strategy).toMatch(/id: 'freedomReached', value: formatProbability\(freedom\.reached/)
  })

  it('moves a flat funding probability out of the summary', () => {
    expect(summary(retirement)).toMatch(
      /<section v-if="hasShortfalls"[\s\S]*<RetirementFundingProbabilityChart/,
    )
    expect(slot(retirement, 'details')).toMatch(
      /<template v-if="!hasShortfalls">[\s\S]*<RetirementFundingProbabilityChart/,
    )
  })

  it('has every text it asks for', () => {
    const resolve = (key) => key.split('.').reduce((node, part) => node?.[part], en)
    const files = [
      'financial/MonteCarloDialog.vue',
      'financial/MonteCarloFanChart.vue',
      'financial/MonteCarloOutcomes.vue',
      'financial/MonteCarloPercentileTable.vue',
      'financial/MonteCarloStatus.vue',
      'what-if/StrategyMonteCarloDialog.vue',
      'retirement/RetirementMonteCarloDialog.vue',
    ]
    for (const file of files) {
      const source = read(file)
      for (const [, key] of source.matchAll(/\bt\(\s*'([\w.]+)'/g)) {
        expect(resolve(key), `${file}: ${key}`).toBeTypeOf('string')
      }
      for (const [, prefix] of source.matchAll(/\bt\(\s*`([\w.]+)\.\$\{/g)) {
        expect(resolve(prefix), `${file}: ${prefix}`).toBeTypeOf('object')
      }
    }
  })
})
