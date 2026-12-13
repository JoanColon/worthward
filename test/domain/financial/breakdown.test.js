import { describe, expect, it } from 'vitest'
import {
  calculateBreakdownVectors,
  breakdownBlockReason,
  categoryStructureViolations,
  residualStructureViolation,
} from '../../../functions/shared/core/breakdown.js'

describe('calculateBreakdownVectors', () => {
  it('keeps the difference as residual when less than the original is assigned', () => {
    const result = calculateBreakdownVectors([60000], [[30000], [20000]])
    expect(result.allocated).toEqual([50000])
    expect(result.remaining).toEqual([10000])
    expect(result.total).toEqual([60000])
    expect(result.annual.delta).toBe(0)
  })

  it('leaves no residual when the assignment matches or exceeds the original', () => {
    expect(calculateBreakdownVectors([60000], [[30000], [30000]]).remaining).toEqual([0])
    const exceeded = calculateBreakdownVectors([60000], [[40000], [30000]])
    expect(exceeded.remaining).toEqual([0])
    expect(exceeded.total).toEqual([70000])
    expect(exceeded.annual.delta).toBe(10000)
  })

  it('works from a zero estimate and applies the rule period by period', () => {
    expect(calculateBreakdownVectors([0], [[500]]).total).toEqual([500])
    const result = calculateBreakdownVectors([100, 100, 200], [[40, 150, 50]])
    expect(result.remaining).toEqual([60, 0, 150])
    expect(result.delta).toEqual([0, 50, 0])
  })

  it('rounds monetary amounts', () => {
    expect(calculateBreakdownVectors([0.3], [[0.1], [0.2]]).remaining).toEqual([0])
    expect(calculateBreakdownVectors([0.3], [[0.1], [0.1]]).remaining).toEqual([0.1])
  })
})

describe('categoryStructureViolations', () => {
  it('accepts a lone simple estimate or any set of detailed items', () => {
    expect(categoryStructureViolations([{ entryMode: 'simple' }])).toEqual([])
    expect(
      categoryStructureViolations([{ entryMode: 'detailed' }, { entryMode: 'detailed' }]),
    ).toEqual([])
    expect(categoryStructureViolations([])).toEqual([])
  })

  it('rejects a simple estimate next to other items', () => {
    expect(
      categoryStructureViolations([{ entryMode: 'simple' }, { entryMode: 'detailed' }])[0],
    ).toMatch(/only active/)
    expect(
      categoryStructureViolations([{ entryMode: 'simple' }, { entryMode: 'simple' }])[0],
    ).toMatch(/only active/)
  })

  it('allows several item residuals but a single category Unclassified', () => {
    const residual = (level) => ({
      entryMode: 'detailed',
      isUnclassified: true,
      unclassifiedLevel: level,
    })
    expect(
      categoryStructureViolations([
        residual('subcategory'),
        residual('subcategory'),
        residual('category'),
      ]),
    ).toEqual([])
    expect(categoryStructureViolations([residual('category'), residual('category')])[0]).toMatch(
      /more than one/,
    )
  })
})

describe('residualStructureViolation', () => {
  const residual = {
    entryMode: 'detailed',
    isUnclassified: true,
    unclassifiedLevel: 'category',
    subcategoryId: 'salary',
  }

  it('requires a detailed residual with a level, and no level on ordinary items', () => {
    expect(residualStructureViolation(residual)).toBeNull()
    expect(residualStructureViolation({ ...residual, entryMode: 'simple' })).toMatch(/detailed/)
    expect(residualStructureViolation({ ...residual, unclassifiedLevel: undefined })).toMatch(
      /level/,
    )
    expect(
      residualStructureViolation({ entryMode: 'detailed', unclassifiedLevel: 'category' }),
    ).toMatch(/without isUnclassified/)
  })

  it('checks placement only when the section keeps its category residual in a dedicated subcategory', () => {
    const options = { categoryResidualSubcategoryId: 'food_unclassified' }
    expect(residualStructureViolation(residual)).toBeNull()
    expect(residualStructureViolation(residual, options)).toMatch(/outside/)
    const inside = {
      ...residual,
      unclassifiedLevel: 'subcategory',
      subcategoryId: 'food_unclassified',
    }
    expect(residualStructureViolation(inside, options)).toMatch(/inside/)
  })
})

describe('breakdownBlockReason', () => {
  it('separates removable relations from specialized models', () => {
    expect(breakdownBlockReason({ portfolioAssetId: 'a' })).toBe('linked')
    expect(breakdownBlockReason({ propertyAssetId: 'a' })).toBe('linked')
    expect(breakdownBlockReason({ liabilityId: 'l' })).toBe('linked')
    expect(breakdownBlockReason({ detail: { mortgage: {} } })).toBe('specialized')
    expect(breakdownBlockReason({ detail: {}, portfolioAssetId: null })).toBeNull()
    expect(breakdownBlockReason({ itemName: 'Salary' })).toBeNull()
  })

  it('sees references stored by other sections through the link table', () => {
    const model = {
      income: [{ id: 'i', portfolioAssetId: 'fund', propertyAssetId: 'flat' }],
      assets: [{ id: 'home', mortgageLiabilityId: 'loan' }],
      expenses: [{ id: 'e', liabilityId: 'card' }],
    }
    const blocked = (section, id) => breakdownBlockReason({ id }, { section, model })
    expect(blocked('assets', 'fund')).toBe('linked')
    expect(blocked('assets', 'flat')).toBe('linked')
    expect(blocked('liabilities', 'loan')).toBe('linked')
    expect(blocked('liabilities', 'card')).toBe('linked')
    expect(blocked('assets', 'free')).toBeNull()
    expect(blocked('income', 'fund')).toBeNull()
  })
})
