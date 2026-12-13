import { describe, expect, it, vi } from 'vitest'
import {
  rolloverWorkspace,
} from '../../functions/features/financial-years/close-month.schedule.js'

describe('monthly financial position close', () => {
  const rolled = { status: 'rolled', period: '2026-11', closed: ['2026-10'], opened: true }

  it('rolls the month over before synchronizing portfolios into the new month', async () => {
    const order = []
    const rollover = vi.fn(async () => {
      order.push('rollover')
      return rolled
    })
    const syncPortfolios = vi.fn(async () => {
      order.push('portfolios')
      return { results: [], failures: [{ assetId: 'portfolio-a', error: 'Google unavailable' }] }
    })

    const result = await rolloverWorkspace({}, 'workspace-a', '2026-11-01', {
      syncPortfolios,
      rollover,
    })

    expect(order).toEqual(['rollover', 'portfolios'])
    expect(rollover).toHaveBeenCalledWith({}, 'workspace-a', '2026-11-01')
    expect(result).toMatchObject({
      status: 'rolled',
      period: '2026-11',
      closed: ['2026-10'],
      portfolioFailureCount: 1,
    })
  })

  it('keeps the rollover when the portfolio synchronization fails before aggregation', async () => {
    const result = await rolloverWorkspace({}, 'workspace-a', '2026-11-01', {
      syncPortfolios: vi.fn(async () => {
        throw new Error('sync unavailable')
      }),
      rollover: vi.fn(async () => rolled),
    })

    expect(result).toMatchObject({
      status: 'rolled',
      portfolioSyncStatus: 'failed',
      portfolioFailureCount: 1,
    })
  })

  it('retries the portfolio synchronization when the rollover was already applied', async () => {
    const syncPortfolios = vi.fn(async () => ({ results: [], failures: [] }))

    const result = await rolloverWorkspace({}, 'workspace-a', '2026-11-01', {
      syncPortfolios,
      rollover: vi.fn(async () => ({ ...rolled, status: 'existing', closed: [], opened: false })),
    })

    expect(result.status).toBe('existing')
    expect(syncPortfolios).toHaveBeenCalledOnce()
  })

  it('does not synchronize portfolios when the rollover itself fails, so the run is retried', async () => {
    const syncPortfolios = vi.fn()
    await expect(
      rolloverWorkspace({}, 'workspace-a', '2026-11-01', {
        syncPortfolios,
        rollover: vi.fn(async () => {
          throw new Error('transaction failed')
        }),
      }),
    ).rejects.toThrow('transaction failed')
    expect(syncPortfolios).not.toHaveBeenCalled()
  })

})
