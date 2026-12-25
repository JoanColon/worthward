import { computed, ref } from 'vue'
import {
  DEFAULT_RETIREMENT_STATE,
  normalizeRetirementState,
} from '@/domain/financial/retirement-plan'

// Retirement assumptions are hypotheses, not data: they live in memory for the session, one entry per
// workspace, member scope and scenario, and are never written to Firestore.
const store = ref({})

/**
 * Transient state of the Retirement Sustainability hypothesis. `scopeKey()` identifies the
 * workspace, member and scenario it belongs to, so a different scope never sees these edits.
 * `null` in a field that has a source (portfolio, cash, Cost of Life, retirement year, inflation,
 * cash return, dividend growth) means "follow the projection, the model or the scenario".
 */
export function useRetirementPlanState(scopeKey) {
  const state = computed(() => ({ ...DEFAULT_RETIREMENT_STATE, ...store.value[scopeKey()] }))

  function update(patch) {
    const key = scopeKey()
    store.value = { ...store.value, [key]: normalizeRetirementState(patch, state.value) }
  }

  /** Puts one field back to its source (linked) or to its default. */
  function resetField(field) {
    update({ [field]: DEFAULT_RETIREMENT_STATE[field] })
  }

  /** Sets the assumption of one class (`returnPercent`, `dividendYieldPercent`); `null` links it. */
  function setClassValue(field, type, value) {
    update({ [field]: { [type]: value } })
  }

  /** Changes a source of the model (`patch`), or restores it with `null`. */
  function setSourceOverride(id, patch) {
    update({ sourceOverrides: { [id]: patch } })
  }

  /** Adds or replaces a source the user defines. */
  function saveCustomSource(source) {
    const others = state.value.customSources.filter(({ id }) => id !== source.id)
    update({ customSources: [...others, source] })
  }

  function removeCustomSource(id) {
    update({ customSources: state.value.customSources.filter((source) => source.id !== id) })
  }

  /** Restores every default: everything linked, 30 years, surplus to cash and no custom sources. */
  function resetAll() {
    const rest = { ...store.value }
    delete rest[scopeKey()]
    store.value = rest
  }

  return {
    state,
    update,
    resetField,
    setClassValue,
    setSourceOverride,
    saveCustomSource,
    removeCustomSource,
    resetAll,
  }
}

/** Test hook: forgets every scope. */
export function clearRetirementPlanState() {
  store.value = {}
}
