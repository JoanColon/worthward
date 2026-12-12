import { computed, ref } from 'vue'

/**
 * Draft of one Your Strategy scenario edited in the Settings sheet. Edits only touch the draft;
 * nothing is written until `commit` hands the normalised scenario to `save`, which must resolve to
 * `true` on success. A failed save keeps the draft so the user does not lose their edits.
 */
export function useScenarioDraft({ source, normalize, save }) {
  const draft = ref(null)
  const saving = ref(false)

  const scenario = computed(() => draft.value ?? source())
  const isOpen = computed(() => draft.value !== null)

  function begin() {
    draft.value = normalize(structuredClone(toPlain(source())))
  }

  function discard() {
    draft.value = null
  }

  function apply(changes) {
    if (!draft.value) return
    draft.value = normalize({ ...draft.value, ...changes })
  }

  /** Removes optional keys (e.g. the Cash return override) before normalising. */
  function omit(...keys) {
    if (!draft.value) return
    const candidate = { ...draft.value }
    for (const key of keys) delete candidate[key]
    draft.value = normalize(candidate)
  }

  async function commit() {
    if (!draft.value || saving.value) return false
    saving.value = true
    try {
      const saved = await save(normalize(draft.value))
      if (saved) draft.value = null
      return Boolean(saved)
    } finally {
      saving.value = false
    }
  }

  return { scenario, isOpen, saving, begin, discard, apply, omit, commit }
}

function toPlain(value) {
  return JSON.parse(JSON.stringify(value))
}
