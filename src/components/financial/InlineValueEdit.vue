<template>
  <span v-if="editing" class="inline-value-edit" @click.stop @keydown.esc.stop="cancel">
    <q-input
      ref="input"
      v-model="draft"
      dense
      outlined
      type="number"
      :inputmode="inputmode"
      :min="min"
      :max="max"
      :step="step"
      :prefix="prefix"
      :suffix="suffix"
      :aria-label="label"
      :error="invalid"
      :error-message="invalidMessage || t('assets.form.valueInvalid')"
      hide-bottom-space
      class="inline-value-edit__input"
      @keydown.enter.prevent="commit"
    />
    <q-btn
      flat
      round
      dense
      size="sm"
      icon="check"
      color="primary"
      :aria-label="t('common.save')"
      :disable="invalid"
      @click="commit"
    />
    <q-btn
      flat
      round
      dense
      size="sm"
      icon="close"
      :aria-label="t('common.cancel')"
      @click="cancel"
    />
  </span>
  <span
    v-else
    v-bind="$attrs"
    class="inline-value-trigger"
    :class="{ 'is-disabled': disabled }"
    role="button"
    :aria-label="ariaLabel || label"
    :aria-disabled="disabled"
    :tabindex="disabled ? -1 : 0"
    @click="start"
    @keydown.enter.prevent="start"
    @keydown.space.prevent="start"
  >
    <slot />
  </span>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  value: { type: Number, default: 0 },
  label: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  prefix: { type: String, default: '' },
  suffix: { type: String, default: '' },
  min: { type: Number, default: 0 },
  max: { type: Number, default: undefined },
  step: { type: Number, default: 0.01 },
  inputmode: { type: String, default: 'decimal' },
  invalidMessage: { type: String, default: '' },
  // Saving the untouched value confirms it, for a template placeholder nobody has provided yet.
  confirmUnchanged: { type: Boolean, default: false },
  // Maps the raw input to the value to save, or null when invalid. Defaults to money.
  parse: { type: Function, default: normalizeNonNegativeMoneyOrNull },
})

const emit = defineEmits(['save'])
const { t } = useI18n()
const editing = ref(false)
const draft = ref('')
const input = ref(null)
const parsed = computed(() => props.parse(draft.value))
const invalid = computed(() => parsed.value === null)

function start() {
  if (props.disabled) return
  draft.value = String(props.value)
  editing.value = true
  nextTick(() => {
    input.value?.focus()
    input.value?.select()
  })
}

// Editing is independent of focus: blur, a closed keyboard or opening another editor keep the
// draft. Only commit (button/Enter) or cancel (button/Escape) end it, and nothing autosaves.
function cancel() {
  editing.value = false
}

function commit() {
  if (invalid.value) return
  // An unchanged value is not a write: saving the untouched input must never replace the stored one.
  if (props.confirmUnchanged || parsed.value !== props.parse(props.value)) {
    emit('save', parsed.value)
  }
  editing.value = false
}
</script>
