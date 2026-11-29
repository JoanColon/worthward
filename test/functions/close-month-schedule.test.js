import { describe, expect, it, vi } from 'vitest'
import {
  closeWorkspaceFinancialPosition,
  mapWithConcurrency,
} from '../../functions/features/financial-years/close-month.schedule.js'

describe('monthly financial position close', () => {
  it('closes the month with the persisted valuation when an external portfolio fails', async () => {
    const syncPortfolios = vi.fn(async () => ({
      results: [],
      failures: [{ assetId: 'portfolio-a', error: 'Google unavailable' }],
    }))
    const closeMonth = vi.fn(async () => ({ status: 'written', period: '2026-10' }))

    const result = await closeWorkspaceFinancialPosition({}, 'workspace-a', '2026-11-01', {
      syncPortfolios,
      closeMonth,
      isMonthClosed: vi.fn(async () => false),
    })

    expect(closeMonth).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: 'written',
      period: '2026-10',
      portfolioFailureCount: 1,
    })
  })

  it('still closes the month when the portfolio synchronization fails before aggregation', async () => {
    const closeMonth = vi.fn(async () => ({ status: 'written', period: '2026-10' }))

    const result = await closeWorkspaceFinancialPosition({}, 'workspace-a', '2026-11-01', {
      syncPortfolios: vi.fn(async () => {
        throw new Error('sync unavailable')
      }),
      closeMonth,
      isMonthClosed: vi.fn(async () => false),
    })

    expect(closeMonth).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: 'written',
      portfolioSyncStatus: 'failed',
      portfolioFailureCount: 1,
    })
  })

  it('does not repeat external synchronization for an already closed month', async () => {
    const syncPortfolios = vi.fn()
    const closeMonth = vi.fn()

    const result = await closeWorkspaceFinancialPosition({}, 'workspace-a', '2026-11-01', {
      syncPortfolios,
      closeMonth,
      isMonthClosed: vi.fn(async () => true),
    })

    expect(result.status).toBe('existing')
    expect(syncPortfolios).not.toHaveBeenCalled()
    expect(closeMonth).not.toHaveBeenCalled()
  })

  it('bounds concurrent workspace processing', async () => {
    let active = 0
    let maximumActive = 0
    await mapWithConcurrency([1, 2, 3, 4, 5], 2, async () => {
      active += 1
      maximumActive = Math.max(maximumActive, active)
      await Promise.resolve()
      active -= 1
    })

    expect(maximumActive).toBe(2)
  })
})
