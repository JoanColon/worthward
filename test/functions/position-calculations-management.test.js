import { describe, expect, it } from 'vitest'
import {
  calculatePositionsAt,
  isLiabilityPaymentDueInMonth,
} from '../../functions/features/financial-years/position-calculations.js'

describe('managed financial positions', () => {
  const freeEntitlement = {
    tier: 'free',
    expiresAt: null,
    lastProEndedAt: '2023-01-01T12:00:00.000Z',
  }

  it('freezes real-estate appreciation at the Pro cutoff', () => {
    const [property] = calculatePositionsAt({
      assets: [
        {
          categoryId: 'real_estate',
          currentValue: 100_000,
          valueSource: 'model',
          detail: {
            realEstate: {
              schemaVersion: 2,
              purchasePrice: 100_000,
              purchaseDate: '2020-01-01',
              annualAppreciationRate: 10,
            },
          },
        },
      ],
      asOfDate: '2026-01-01',
      workspaceEntitlement: freeEntitlement,
    }).assets

    expect(property.currentValue).toBe(133_100)
  })

  it('keeps a preserved model manual after Pro returns', () => {
    const [property] = calculatePositionsAt({
      assets: [
        {
          categoryId: 'real_estate',
          currentValue: 147_500,
          valueSource: 'manual',
          detail: {
            realEstate: {
              schemaVersion: 2,
              purchasePrice: 100_000,
              purchaseDate: '2020-01-01',
              annualAppreciationRate: 10,
            },
          },
        },
      ],
      asOfDate: '2026-01-01',
      workspaceEntitlement: {
        tier: 'pro',
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
    }).assets

    expect(property.currentValue).toBe(147_500)
  })

  it('does not apply the mortgage payment calendar while paused', () => {
    const liability = {
      categoryId: 'mortgage',
      valueSource: 'model',
      detail: {
        mortgage: {
          schemaVersion: 2,
          startDate: '2020-01-01',
          termMonths: 12,
        },
      },
    }

    expect(isLiabilityPaymentDueInMonth(liability, 2026, 0, freeEntitlement)).toBeNull()
  })
})
