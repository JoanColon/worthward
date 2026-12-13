import { describe, expect, it } from 'vitest'
import { resolveLearnContext } from '../../src/learn/registry.js'

describe('Worthward Learn registry', () => {
  it('resolves the detailed mortgage context', () => {
    const context = resolveLearnContext({ name: 'mortgage-detail' })
    const categoryContext = resolveLearnContext({
      name: 'liability-category',
      params: { category: 'mortgage' },
    })

    expect(context.id).toBe('mortgage-detail')
    expect(context.topics.map(({ id }) => id)).toEqual([
      'frenchAmortization',
      'principalVsInterest',
      'earlyRepayment',
    ])
    expect(categoryContext.id).toBe('mortgages')
    expect(categoryContext.topics.map(({ id }) => id)).toEqual(context.topics.map(({ id }) => id))
  })

  it('does not expose Learn on unrelated routes', () => {
    for (const name of ['login', 'home', 'assets', 'plan', 'investment-portfolio']) {
      expect(resolveLearnContext({ name })).toBeNull()
    }
  })

  it('exposes the interactive cash lesson for the category and individual model', () => {
    const cash = resolveLearnContext({ name: 'asset-category', params: { category: 'cash' } })

    expect(cash.id).toBe('cash')
    expect(cash.topics.map(({ id }) => id)).toEqual(['inflationPurchasingPower'])
    const cashModel = resolveLearnContext({ name: 'cash-model', params: { assetId: 'cash-1' } })
    expect(cashModel.id).toBe('cash-model')
    expect(cashModel.topics.map(({ id }) => id)).toEqual(['inflationPurchasingPower'])
    expect(
      resolveLearnContext({ name: 'asset-category', params: { category: 'vehicles' } }),
    ).toBeNull()
  })

  it('exposes the detailed investment lesson only on the general Investments page', () => {
    const investments = resolveLearnContext({
      name: 'asset-category',
      params: { category: 'investment' },
    })

    expect(investments.id).toBe('investments')
    expect(investments.topics.map(({ id }) => id)).toEqual(['understandingBondsStocks'])
    expect(resolveLearnContext({ name: 'investment-portfolio' })).toBeNull()
  })
})
