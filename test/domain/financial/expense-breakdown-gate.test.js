import { describe, expect, it } from 'vitest'
import {
  BREAKDOWN_GATE,
  expenseBreakdownGate,
  expenseBreakdownGateForSources,
} from '../../../functions/shared/expenses/breakdown-gate.js'

const entry = (itemId) => ({ id: `e-${itemId}`, itemId, amount: 10 })

describe('expense breakdown gate', () => {
  it.each([
    ['no Tracker month', null, 'a', 'allow'],
    ['no decision and no records', { entries: [], reconciliation: {} }, 'a', 'allow'],
    [
      'model without records',
      { entries: [], reconciliation: { a: { decision: 'model' } } },
      'a',
      'allow',
    ],
    ['records without decision', { entries: [entry('a')], reconciliation: {} }, 'a', 'warn'],
    [
      'records under model',
      { entries: [entry('a')], reconciliation: { a: { decision: 'model' } } },
      'a',
      'warn',
    ],
    [
      'tracked',
      { entries: [entry('a')], reconciliation: { a: { decision: 'tracked' } } },
      'a',
      'block',
    ],
    [
      'tracked at explicit zero',
      { entries: [], reconciliation: { a: { decision: 'tracked' } } },
      'a',
      'block',
    ],
    [
      'combined',
      { entries: [entry('a')], reconciliation: { a: { decision: 'combined' } } },
      'a',
      'block',
    ],
    [
      'records of another item',
      { entries: [entry('b')], reconciliation: { b: { decision: 'tracked' } } },
      'a',
      'allow',
    ],
  ])('%s', (_label, month, itemId, expected) => {
    expect(expenseBreakdownGate(itemId, month)).toBe(BREAKDOWN_GATE[expected])
  })

  it('takes the strictest outcome among several sources', () => {
    const month = { entries: [entry('a')], reconciliation: { b: { decision: 'combined' } } }
    expect(expenseBreakdownGateForSources(['a'], month)).toBe('warn')
    expect(expenseBreakdownGateForSources(['a', 'b'], month)).toBe('block')
    expect(expenseBreakdownGateForSources(['c'], month)).toBe('allow')
  })
})
