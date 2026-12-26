import { computed } from 'vue'
import {
  DEFAULT_RETIREMENT_STATE,
  normalizeRetirementState,
} from '@/domain/financial/retirement-plan'

/**
 * Edits of one Retirement hypothesis. `source()` returns it and `save` receives the whole next one.
 * `null` in a field that has a source (portfolio, cash, Cost of Life, retirement year, inflation,
 * cash return, dividend growth) means "follow the projection, the model or the scenario".
 */
export function useRetirementPlanState({ source, save }) {
  const state = computed(() => source())

  function update(patch) {
    return save(normalizeRetirementState(patch, state.value))
  }

  /** Puts one field back to its source (linked) or to its default. */
  function resetField(field) {
    return update({ [field]: DEFAULT_RETIREMENT_STATE[field] })
  }

  /** Sets the assumption of one class (`returnPercent`, `volatilityPercent`...); `null` links it. */
  function setClassValue(field, type, value) {
    return update({ [field]: { [type]: value } })
  }

  /** Changes a source of the model (`patch`), or restores it with `null`. */
  function setSourceOverride(id, patch) {
    return update({ sourceOverrides: { [id]: patch } })
  }

  /** Adds or replaces a source the user defines. */
  function saveCustomSource(custom) {
    const others = state.value.customSources.filter(({ id }) => id !== custom.id)
    return update({ customSources: [...others, custom] })
  }

  function removeCustomSource(id) {
    return update({ customSources: state.value.customSources.filter((custom) => custom.id !== id) })
  }

  /** Restores every default: everything linked, 30 years, surplus to cash and no custom sources. */
  function resetAll() {
    return save(normalizeRetirementState(DEFAULT_RETIREMENT_STATE))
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
