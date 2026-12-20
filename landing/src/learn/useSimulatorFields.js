import { computed, reactive, unref } from 'vue'
import { defaultValues, parseField } from './simulator.js'

/**
 * Field state for a simulator: the text typed (`raw`), the last usable numbers (`values`) and
 * `errors`. `resolve(values)` returns the fields when some limits depend on other values; a value
 * left above a lowered limit is brought down to it.
 */
export function useSimulatorFields(base, resolve = () => base) {
  const values = reactive(defaultValues(base))
  const raw = reactive(defaultValues(base))
  const errors = reactive({})
  const fields = computed(() => unref(resolve(values)))

  function setField(key, input) {
    raw[key] = input
    const { value, error } = parseField(
      fields.value.find((field) => field.key === key),
      input,
    )
    errors[key] = error
    if (!error) values[key] = value
    applyLimits(key)
  }

  function applyLimits(changedKey) {
    for (const field of fields.value) {
      if (field.key === changedKey) continue
      if (errors[field.key]) {
        const { value, error } = parseField(field, raw[field.key])
        errors[field.key] = error
        if (!error) values[field.key] = value
      } else if (values[field.key] > field.max) {
        values[field.key] = raw[field.key] = field.max
      }
    }
  }

  function reset() {
    Object.assign(values, defaultValues(base))
    Object.assign(raw, defaultValues(base))
    base.forEach(({ key }) => delete errors[key])
  }

  return reactive({ fields, values, raw, errors, setField, reset })
}
