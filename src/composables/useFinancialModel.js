import { computed, effectScope } from 'vue'
import { dateInFinancialTimeZone } from '../../functions/shared/core/dates.js'
import { buildAnnualPlan } from '../../functions/shared/positions/annual-plan.js'
import { DEMO_REFERENCE_DATE, isDemoWorkspaceId } from '../../functions/shared/workspaces/demo.js'
import { useAssetsStore } from '@/stores/assets-store'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { useExpensesStore } from '@/stores/expenses-store'
import { useIncomeStore } from '@/stores/income-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

let shared = null

/**
 * Reactive Financial Model context derived from the four model stores. It holds no copy of the
 * source documents: `plan` is one shared computed over them, so it is calculated once for all
 * consumers and recalculated only when a source document, config, entitlement or date changes.
 *
 * `status` is `idle` (never requested), `loading`, `ready` or `error`. `plan` is `null` unless the
 * whole model of one workspace is loaded, so a partially loaded model never produces zeros.
 */
export function useFinancialModel() {
  if (!shared) shared = effectScope(true).run(createFinancialModel)
  return shared
}

/** Drops the shared context (tests, or when the Pinia instance is replaced). */
export function disposeFinancialModel() {
  shared = null
}

function createFinancialModel() {
  const assets = useAssetsStore()
  const liabilities = useLiabilitiesStore()
  const income = useIncomeStore()
  const expenses = useExpensesStore()
  const workspaceStore = useWorkspaceStore()
  const entitlementsStore = useEntitlementsStore()
  const stores = [assets, liabilities, income, expenses]

  const workspaceId = computed(() => {
    const [first, ...others] = stores.map((store) => store.watchedWorkspaceId)
    return first && others.every((id) => id === first) ? first : null
  })
  const workspace = computed(
    () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
  )
  const error = computed(() => stores.find((store) => store.modelStatus === 'error')?.error || null)
  const status = computed(() => {
    const statuses = stores.map((store) => store.modelStatus)
    if (statuses.includes('error')) return 'error'
    if (statuses.every((value) => value === 'idle')) return 'idle'
    if (statuses.every((value) => value === 'ready') && workspaceId.value && workspace.value) {
      return 'ready'
    }
    return 'loading'
  })
  // Pages show their loading state while the model is not complete and their error/retry state
  // when it failed; `plan === null` never means an empty model.
  const isPending = computed(() => status.value === 'idle' || status.value === 'loading')
  const hasError = computed(() => status.value === 'error')
  const asOfDate = computed(() =>
    isDemoWorkspaceId(workspaceId.value)
      ? DEMO_REFERENCE_DATE
      : dateInFinancialTimeZone(new Date(entitlementsStore.now)),
  )
  const year = computed(() => Number(asOfDate.value.slice(0, 4)))
  const plan = computed(() => {
    if (status.value !== 'ready') return null
    return buildAnnualPlan({
      year: year.value,
      asOfDate: asOfDate.value,
      config: {
        assets: assets.config,
        liabilities: liabilities.config,
        income: income.config,
        expenses: expenses.config,
      },
      assets: assets.allItems,
      liabilities: liabilities.allItems,
      income: income.allItems,
      expenses: expenses.allItems,
      workspaceEntitlement: workspace.value.entitlement,
    })
  })

  /** Starts (or reuses) the live loading of the whole model of a workspace. */
  function ensureLoaded(id, { force = false } = {}) {
    return Promise.all(stores.map((store) => store.watchModel(id, force)))
  }

  function stop() {
    stores.forEach((store) => store.stopModelWatch())
  }

  return {
    workspaceId,
    status,
    isPending,
    hasError,
    error,
    asOfDate,
    year,
    plan,
    ensureLoaded,
    stop,
  }
}
