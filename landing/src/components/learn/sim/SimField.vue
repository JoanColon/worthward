<template>
  <div class="sim-field">
    <div class="sim-field-head">
      <label :for="id">{{ field.label }}</label>
      <span class="sim-number">
        <input
          :id="id"
          type="number"
          inputmode="decimal"
          :min="field.min"
          :max="field.max"
          :step="field.inputStep"
          :value="raw"
          :aria-invalid="Boolean(error)"
          :aria-describedby="error ? `${id}-error` : undefined"
          @input="$emit('change', $event.target.value)"
        />
        <span v-if="field.unit" aria-hidden="true">{{ field.unit }}</span>
      </span>
    </div>
    <input
      type="range"
      :aria-label="`${field.label} slider`"
      :min="field.min"
      :max="field.max"
      :step="field.sliderStep"
      :value="value"
      @input="$emit('change', $event.target.value)"
    />
    <p v-if="error" :id="`${id}-error`" class="sim-error" role="alert">
      {{ error }} Results use the last valid value.
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  field: { type: Object, required: true },
  raw: { type: [String, Number], required: true },
  value: { type: Number, required: true },
  error: { type: String, default: undefined },
})
defineEmits(['change'])
const id = computed(() => `sim-${props.field.key}`)
</script>
