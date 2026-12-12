import { describe, expect, it } from 'vitest'
import {
  investableWealthAt,
  primaryHomeMortgageLiabilityIds,
} from '../../../src/domain/financial/investable-wealth.js'
import { buildFinancialYearFixture } from '../../support/financial-year-fixture.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const asset = (id, subcategoryId, currentValue, extra = {}) => ({
  id,
  categoryId: 'real_estate',
  subcategoryId,
  itemName: id,
  notes: '',
  currentValue,
  ownership,
  ...extra,
})
const mortgage = (id, balance, extra = {}) => ({
  id,
  categoryId: 'mortgage',
  subcategoryId: 'mortgage',
  itemName: id,
  notes: '',
  balance,
  ownership,
  ...extra,
})

function yearWith(assets, liabilities) {
  return buildFinancialYearFixture(
    {},
    {
      year: 2026,
      config: {
        assets: { categories: { real_estate: { enabled: true } } },
        liabilities: { categories: { mortgage: { enabled: true } } },
      },
      assets,
      liabilities,
      sections: ['assets', 'liabilities'],
    },
  )
}

describe('investable wealth and mortgage links', () => {
  const home = asset('home', 'primary_home', 300_000, { mortgageLiabilityId: 'm-home' })
  const rental = asset('rental', 'rental_property', 200_000, { mortgageLiabilityId: 'm-rental' })

  it('excludes only the mortgage linked to the primary home', () => {
    expect([...primaryHomeMortgageLiabilityIds([home, rental])]).toEqual(['m-home'])
    const excludedLiabilityIds = primaryHomeMortgageLiabilityIds([home, rental])
    const year = yearWith(
      [home, rental],
      [mortgage('m-home', 250_000), mortgage('m-rental', 120_000)],
    )
    // The home is not investable; its mortgage is excluded; the rental's mortgage reduces wealth.
    expect(investableWealthAt(year, '01', { excludedLiabilityIds })).toBe(80_000)
  })

  it('depends on the link alone, not on a model, sync flag or entitlement', () => {
    const modeled = mortgage('m-home', 250_000, {
      valueSource: 'model',
      detail: { mortgage: { schemaVersion: 2 } },
    })
    const manual = mortgage('m-home', 250_000, { valueSource: 'manual' })
    for (const liability of [modeled, manual, mortgage('m-home', 250_000)]) {
      expect([...primaryHomeMortgageLiabilityIds([home])]).toEqual([liability.id])
    }
  })

  it('does not exclude an unlinked mortgage or an unlinked home', () => {
    expect(primaryHomeMortgageLiabilityIds([asset('home', 'primary_home', 1)]).size).toBe(0)
    const year = yearWith([rental], [mortgage('m-home', 250_000)])
    expect(
      investableWealthAt(year, '01', {
        excludedLiabilityIds: primaryHomeMortgageLiabilityIds([rental]),
      }),
    ).toBe(200_000 - 250_000)
  })
})
