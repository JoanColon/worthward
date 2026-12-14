import { ref } from 'vue'
import { defineStore } from 'pinia'
import {
  currentFinancialMonth,
  currentFinancialYear,
} from '../../functions/shared/positions/annual-projection.js'
import {
  ensureFinancialYear,
  subscribeFinancialYear,
} from '@/services/firebase/financial-years.service'
import { watchDocument } from '@/stores/live-document'
import { financialYearForWorkspace, isDemoWorkspaceId } from '@/domain/access/demo-workspace'

/**
 * Live FinancialYear documents of one workspace: each year is loaded and kept current by a single
 * subscription. The backend is only asked to create the open month when the server says it is
 * missing.
 */
export const useFinancialYearsStore = defineStore('financial-years', () => {
  const documents = ref({})
  const watches = new Map()
  const serverConfirmed = new Set()
  const requestedMonths = new Set()

  async function load(workspaceId, year = currentFinancialYear()) {
    year = financialYearForWorkspace(workspaceId, year)
    const key = `${workspaceId}:${year}`
    stopWatching((watched) => !watched.startsWith(`${workspaceId}:`))
    let watch = watches.get(key)
    if (watch) {
      // The calendar month may have changed since the last snapshot.
      ensureOpenMonth(workspaceId, year)
    } else {
      watch = watchDocument((next, fail) => subscribeFinancialYear(workspaceId, year, next, fail), {
        onValue: (value, { fromCache }) => {
          documents.value = { ...documents.value, [key]: value }
          if (fromCache) return
          serverConfirmed.add(key)
          ensureOpenMonth(workspaceId, year)
        },
        onError: () => watches.delete(key),
      })
      watches.set(key, watch)
    }
    await watch.ready
    return documents.value[key] ?? null
  }

  function ensureOpenMonth(workspaceId, year) {
    const key = `${workspaceId}:${year}`
    const month = currentFinancialMonth()
    const request = `${key}:${month}`
    if (
      isDemoWorkspaceId(workspaceId) ||
      year !== currentFinancialYear() ||
      !serverConfirmed.has(key) ||
      documents.value[key]?.months?.[month] ||
      requestedMonths.has(request)
    ) {
      return
    }
    requestedMonths.add(request)
    // The subscription delivers the created month; a failure is retried by the next load.
    ensureFinancialYear(workspaceId, year).catch(() => requestedMonths.delete(request))
  }

  function get(workspaceId, year = currentFinancialYear()) {
    year = financialYearForWorkspace(workspaceId, year)
    return documents.value[`${workspaceId}:${year}`] || null
  }

  function stopWatching(matches = () => true) {
    for (const [key, watch] of watches) {
      if (!matches(key)) continue
      watch.stop()
      watches.delete(key)
      serverConfirmed.delete(key)
    }
  }

  function clearWorkspace(workspaceId) {
    const prefix = `${workspaceId}:`
    stopWatching((key) => key.startsWith(prefix))
    documents.value = Object.fromEntries(
      Object.entries(documents.value).filter(([key]) => !key.startsWith(prefix)),
    )
  }

  function reset() {
    stopWatching()
    requestedMonths.clear()
    documents.value = {}
  }

  return { documents, load, get, clearWorkspace, reset }
})
