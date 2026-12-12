import { computed, ref } from 'vue'
import { resolveDiscretionarySelection } from '../../functions/shared/plan/discretionary-expenses.js'

/**
 * Local draft of the expenses ticked in the What If "Reduce discretionary spending" dialog. Nothing
 * is persisted here: `begin` seeds it from the saved ids on every opening (dropping expenses that are
 * no longer discretionary), and the caller saves `ids` only on Apply. Dismissing the dialog needs no
 * cleanup because the next `begin` starts again from the saved selection.
 */
export function useDiscretionarySelection({ entries }) {
  const selected = ref(new Set())

  const ids = computed(() => [...selected.value])
  const resolved = computed(() => resolveDiscretionarySelection(entries(), ids.value))
  const totalMonthly = computed(() => resolved.value.monthly)

  function begin(savedIds = []) {
    const known = new Set(entries().map(({ id }) => id))
    selected.value = new Set(savedIds.filter((id) => known.has(id)))
  }

  function has(id) {
    return selected.value.has(id)
  }

  function set(targetIds, checked) {
    const next = new Set(selected.value)
    for (const id of targetIds) {
      if (checked) next.add(id)
      else next.delete(id)
    }
    selected.value = next
  }

  function toggle(id, checked) {
    set([id], checked)
  }

  /** true when every id is selected, null when only some are, false when none. */
  function stateOf(targetIds) {
    const count = targetIds.filter((id) => selected.value.has(id)).length
    if (!count) return false
    return count === targetIds.length ? true : null
  }

  function toggleMany(targetIds) {
    set(targetIds, stateOf(targetIds) !== true)
  }

  function selectAll() {
    selected.value = new Set(entries().map(({ id }) => id))
  }

  function clearAll() {
    selected.value = new Set()
  }

  return { ids, totalMonthly, begin, has, toggle, toggleMany, stateOf, selectAll, clearAll }
}
