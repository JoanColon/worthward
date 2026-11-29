/**
 * Scheduled month-close workflow. It refreshes external portfolios before closing each workspace position and reports individual workspace failures for retry.
 */
import { getFirestore } from 'firebase-admin/firestore'
import * as logger from 'firebase-functions/logger'
import { onSchedule } from 'firebase-functions/scheduler'
import { isDemoWorkspaceId } from '../../shared/workspaces/demo.js'
import {
  closePreviousFinancialPositionMonth,
  madridToday,
  previousFinancialPositionMonthIsClosed,
} from './service.js'
import { syncWorkspaceInvestmentPortfolios } from '../investment-portfolios/service.js'

// Portfolios must be synchronized immediately before the month is closed so every persisted
// position uses the latest available external valuation and dividend data.
const closeMonthlyFinancialPositions = onSchedule(
  {
    schedule: '5 0 1 * *',
    timeZone: 'Europe/Madrid',
    region: 'europe-west1',
    timeoutSeconds: 540,
    retryCount: 3,
  },
  async () => {
    const firestore = getFirestore()
    const workspaces = await firestore.collection('workspaces').get()
    const startedAt = Date.now()
    const failures = []
    const eligible = (workspaces.docs || []).filter(
      (workspace) =>
        !isDemoWorkspaceId(workspace.id) && !workspace.data()?.deletionPendingAt,
    )
    logger.info('Monthly financial position close started', {
      workspaceCount: eligible.length,
    })
    await mapWithConcurrency(eligible, 3, async (workspace, index) => {
      logger.info('Monthly financial position workspace started', {
        workspaceId: workspace.id,
        workspaceIndex: index,
        workspacesPending: eligible.length - index - 1,
      })
      try {
        const result = await closeWorkspaceFinancialPosition(firestore, workspace.id, madridToday())
        logger.info('Monthly financial position closed', result)
      } catch (error) {
        failures.push({ workspaceId: workspace.id, error })
        logger.error('Monthly financial position close failed', {
          workspaceId: workspace.id,
          error: error?.message || String(error),
        })
      }
    })
    logger.info('Monthly financial position close finished', {
      workspaceCount: eligible.length,
      completedCount: eligible.length - failures.length,
      failureCount: failures.length,
      durationMs: Date.now() - startedAt,
    })
    if (failures.length) {
      console.error('Failed to close monthly financial positions', failures)
      throw new Error(`Failed to close ${failures.length} monthly financial positions`)
    }
  },
)

async function closeWorkspaceFinancialPosition(
  firestore,
  workspaceId,
  today,
  {
    syncPortfolios = syncWorkspaceInvestmentPortfolios,
    closeMonth = closePreviousFinancialPositionMonth,
    isMonthClosed = previousFinancialPositionMonthIsClosed,
  } = {},
) {
  const startedAt = Date.now()
  if (await isMonthClosed(firestore, workspaceId, today)) {
    return {
      workspaceId,
      status: 'existing',
      portfolioFailureCount: 0,
      durationMs: Date.now() - startedAt,
    }
  }

  let portfolioFailures = []
  let portfolioSyncStatus = 'completed'
  try {
    const synchronization = await syncPortfolios(firestore, {
      workspaceId,
      force: true,
      throwOnError: false,
    })
    portfolioFailures = synchronization.failures || []
    portfolioSyncStatus = synchronization.status || 'completed'
  } catch (error) {
    portfolioFailures = [{ assetId: null, error: error?.message || String(error) }]
    portfolioSyncStatus = 'failed'
  }
  const closeResult = await closeMonth(firestore, workspaceId, today)
  return {
    workspaceId,
    status: closeResult.status,
    period: closeResult.period,
    portfolioSyncStatus,
    portfolioFailureCount: portfolioFailures.length,
    portfolioFailures,
    durationMs: Date.now() - startedAt,
  }
}

async function mapWithConcurrency(items, maximumConcurrency, operation) {
  let nextIndex = 0
  const workers = Array.from(
    { length: Math.min(maximumConcurrency, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const index = nextIndex
        nextIndex += 1
        await operation(items[index], index)
      }
    },
  )
  await Promise.all(workers)
}

export { closeMonthlyFinancialPositions, closeWorkspaceFinancialPosition, mapWithConcurrency }
