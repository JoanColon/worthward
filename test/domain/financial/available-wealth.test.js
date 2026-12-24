import { describe, expect, it } from 'vitest'
import {
  AVAILABLE_WEALTH_CATEGORY_IDS,
  INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS,
  availableWealthAt,
} from '../../../functions/shared/positions/available-wealth.js'
import { buildFinancialYearFixture } from '../../support/financial-year-fixture.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const asset = (id, categoryId, subcategoryId, currentValue, extra = {}) => ({
  id,
  categoryId,
  subcategoryId,
  itemName: id,
  notes: '',
  currentValue,
  ownership,
  ...extra,
})
const realEstate = (id, subcategoryId, value, extra = {}) =>
  asset(id, 'real_estate', subcategoryId, value, extra)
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

function yearWith(assets, liabilities = []) {
  return buildFinancialYearFixture(
    {},
    {
      year: 2026,
      config: {
        assets: {
          categories: {
            cash: { enabled: true },
            investment: { enabled: true },
            real_estate: { enabled: true },
          },
        },
        liabilities: { categories: { mortgage: { enabled: true } } },
      },
      assets,
      liabilities,
      sections: ['assets', 'liabilities'],
    },
  )
}

describe('Available Wealth', () => {
  const home = realEstate('home', 'primary_home', 300_000, { mortgageLiabilityId: 'm-home' })
  const rental = realEstate('rental', 'rental_property', 200_000, {
    mortgageLiabilityId: 'm-rental',
  })

  it('is defined by one classifier: cash, investments and three real estate subcategories', () => {
    expect(AVAILABLE_WEALTH_CATEGORY_IDS).toEqual(['cash', 'investment'])
    expect(INVESTMENT_REAL_ESTATE_SUBCATEGORY_IDS).toEqual([
      'rental_property',
      'land',
      'real_estate_other',
    ])
  })

  it('counts investment real estate and leaves out the primary home', () => {
    expect(availableWealthAt(yearWith([home, rental]), '01')).toBe(200_000)
  })

  it('does not subtract any liability, the primary-home mortgage or the rental one', () => {
    const year = yearWith(
      [home, rental],
      [mortgage('m-home', 250_000), mortgage('m-rental', 120_000)],
    )
    expect(availableWealthAt(year, '01')).toBe(200_000)
  })

  it('does not depend on the link, the model, the sync flag or the entitlement of a mortgage', () => {
    const modeled = mortgage('m-home', 250_000, {
      valueSource: 'model',
      detail: { mortgage: { schemaVersion: 2 } },
    })
    const manual = mortgage('m-home', 250_000, { valueSource: 'manual' })
    const unlinkedHome = realEstate('home', 'primary_home', 300_000)
    for (const liability of [modeled, manual, mortgage('m-home', 250_000)]) {
      expect(availableWealthAt(yearWith([home, rental], [liability]), '01')).toBe(200_000)
      expect(availableWealthAt(yearWith([unlinkedHome, rental], [liability]), '01')).toBe(200_000)
    }
  })

  it('stays positive when the debts exceed the assets: it is not a net figure', () => {
    const year = yearWith(
      [asset('cash', 'cash', 'savings_account', 1_000)],
      [mortgage('m', 50_000)],
    )
    expect(availableWealthAt(year, '01')).toBe(1_000)
  })

  it('is zero without assets', () => {
    expect(availableWealthAt(yearWith([]), '01')).toBe(0)
    expect(availableWealthAt(null, '01')).toBe(0)
  })
})
