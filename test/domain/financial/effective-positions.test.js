import { describe, expect, it } from 'vitest'
import {
  effectivePositionContext,
  withEffectiveAsset,
  withEffectiveLiability,
} from '../../../src/domain/financial/effective-positions.js'
import { calculatePositionsAt } from '../../../functions/shared/positions/position-calculations.js'

const realEstate = {
  schemaVersion: 2,
  purchasePrice: 100_000,
  purchaseDate: '2020-01-01',
  annualAppreciationRate: 10,
}
const asset = (valueSource) => ({
  id: 'a',
  categoryId: 'real_estate',
  currentValue: 100_000,
  valueSource,
  detail: { realEstate },
})
const mortgage = {
  schemaVersion: 2,
  originalPrincipal: 200_000,
  annualInterestRate: 3,
  monthlyPayment: 843.21,
  startDate: '2022-01-01',
  termMonths: 360,
  amortizationType: 'french',
  fixedRate: true,
  balanceAnchor: { amount: 200_000, date: '2022-01-01' },
}
const free = { tier: 'free', expiresAt: null, lastProEndedAt: '2023-01-01T12:00:00.000Z' }
const pro = { tier: 'pro', expiresAt: '2099-01-01T00:00:00.000Z' }

describe('client effective positions', () => {
  it('matches the shared engine for active, paused and manual real estate', () => {
    for (const [source, entitlement] of [
      ['model', pro],
      ['model', free],
      ['manual', pro],
      ['manual', free],
    ]) {
      const context = { asOfDate: '2026-01-01', workspaceEntitlement: entitlement }
      expect(withEffectiveAsset(asset(source), context).currentValue).toBe(
        calculatePositionsAt({ assets: [asset(source)], ...context }).assets[0].currentValue,
      )
    }
    const paused = withEffectiveAsset(asset('model'), {
      asOfDate: '2026-01-01',
      workspaceEntitlement: free,
    })
    expect(paused.currentValue).toBe(133_100)
    const manual = withEffectiveAsset(asset('manual'), {
      asOfDate: '2026-01-01',
      workspaceEntitlement: pro,
    })
    expect(manual.currentValue).toBe(100_000)
  })

  it('derives the mortgage balance without persisting it and keeps manual balances', () => {
    const liability = {
      id: 'm',
      categoryId: 'mortgage',
      balance: 1,
      valueSource: 'model',
      detail: { mortgage },
    }
    const context = { asOfDate: '2026-01-01', workspaceEntitlement: pro }
    const effective = withEffectiveLiability(liability, context)
    expect(effective.balance).toBe(
      calculatePositionsAt({ liabilities: [liability], ...context }).liabilities[0].balance,
    )
    expect(effective.balance).not.toBe(1)
    expect(liability.balance).toBe(1)
    expect(withEffectiveLiability({ ...liability, valueSource: 'manual' }, context).balance).toBe(1)
  })

  it('leaves items without a model untouched and uses the demo reference date', () => {
    const plain = { id: 'x', currentValue: 5 }
    expect(withEffectiveAsset(plain, {})).toBe(plain)
    expect(withEffectiveLiability(plain, {})).toBe(plain)
    expect(effectivePositionContext({ workspaceId: 'worthward_demo' }).asOfDate).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )
  })
})
