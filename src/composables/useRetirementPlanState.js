import { computed, ref } from 'vue'
import {
  DEFAULT_RETIREMENT_STATE,
  normalizeRetirementState,
} from '@/domain/financial/retirement-plan'

// Retirement assumptions are hypotheses, not data: they live in memory for the session, one entry per
// workspace, member scope and scenario, and are never written to Firestore.
const store = ref({})

/**
 * Transient state of the Retirement sustainability hypothesis. `scopeKey()` identifies the
 * workspace, member and scenario it belongs to, so a different scope never sees these edits.
 * `null` in `startingPortfolio`, `annualCost` and `retirementYear` means "follow the projection".
 */
export function useRetirementPlanState(scopeKey) {
  const state = computed(() => ({ ...DEFAULT_RETIREMENT_STATE, ...store.value[scopeKey()] }))

  function update(patch) {
    const key = scopeKey()
    store.value = { ...store.value, [key]: normalizeRetirementState(patch, state.value) }
  }

  /** Puts one field back to the projection (linked) or to its default. */
  function resetField(field) {
    update({ [field]: DEFAULT_RETIREMENT_STATE[field] })
  }

  /** Restores every default: linked values, fixed withdrawal and a 4% rate. */
  function resetAll() {
    const rest = { ...store.value }
    delete rest[scopeKey()]
    store.value = rest
  }

  return { state, update, resetField, resetAll }
}

/** Test hook: forgets every scope. */
export function clearRetirementPlanState() {
  store.value = {}
}
