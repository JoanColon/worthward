import { describe, expect, it } from 'vitest'
import { calculatePositionBreakdown } from '../../../functions/shared/positions/breakdown.js'
import { buildSimplePositionItem } from '../../../functions/shared/positions/simple-estimate.js'

const ownership = { mode: 'single', shares: [{ memberId: 'a', percentage: 100 }] }
const asset = (value) => ({ currentValue: value })
const liability = (value) => ({ balance: value })

describe('position breakdown (common vector rule with one value)', () => {
  it('keeps what the known items do not explain', () => {
    expect(calculatePositionBreakdown('assets', asset(1000), [asset(300)])).toMatchObject({
      original: 1000,
      allocated: 300,
      remaining: 700,
      total: 1000,
      delta: 0,
    })
  })

  it('leaves no remainder when everything is assigned', () => {
    const result = calculatePositionBreakdown('assets', asset(1000), [asset(600), asset(400)])
    expect(result).toMatchObject({ remaining: 0, total: 1000, delta: 0 })
  })

  it('raises the total instead of going negative when more is assigned', () => {
    const result = calculatePositionBreakdown('liabilities', liability(1000), [liability(1500)])
    expect(result).toMatchObject({ remaining: 0, total: 1500, delta: 500, valueField: 'balance' })
  })

  it('rounds to cents and needs at least one item', () => {
    expect(calculatePositionBreakdown('assets', asset(10.1), [asset(0.2)]).remaining).toBe(9.9)
    expect(() => calculatePositionBreakdown('assets', asset(10), [])).toThrow()
    expect(() => calculatePositionBreakdown('nope', asset(10), [asset(1)])).toThrow()
  })
})

describe('simple position estimate document', () => {
  it('carries a detail only for assets', () => {
    expect(buildSimplePositionItem('assets', 'cash', { value: 5, ownership })).toMatchObject({
      subcategoryId: 'cash_other',
      detail: {},
      entryMode: 'simple',
    })
    const loan = buildSimplePositionItem('liabilities', 'car_loan', { value: 5, ownership })
    expect(loan).toMatchObject({ balance: 5, subcategoryId: 'car_loan', entryMode: 'simple' })
    expect(loan).not.toHaveProperty('detail')
  })
})
