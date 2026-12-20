<template>
  <section id="simulator" class="sim">
    <p class="eyebrow">TRY IT YOURSELF</p>
    <h2>{{ title }}</h2>
    <p v-for="paragraph in lead" :key="paragraph" class="sim-lead">{{ paragraph }}</p>
    <p class="sim-about">
      <strong>{{ simulator.name }}.</strong> {{ simulator.purpose }} You can change:
      {{ changeable }}. It calculates {{ results }}.
    </p>
    <noscript><p class="sim-lead">Enable JavaScript to change the assumptions.</p></noscript>

    <div class="sim-card">
      <form class="sim-controls" novalidate @submit.prevent>
        <template v-for="field in form.fields" :key="field.key">
          <h3 v-if="field.heading" class="sim-group">{{ field.heading }}</h3>
          <SimField
            v-show="!field.hidden"
            :field="field"
            :raw="form.raw[field.key]"
            :value="form.values[field.key]"
            :error="form.errors[field.key]"
            @change="form.setField(field.key, $event)"
          />
          <slot name="after-field" :field="field" />
        </template>
        <slot name="actions" />
        <button type="button" class="button secondary small" @click="reset">Reset example</button>
      </form>

      <div class="sim-results">
        <slot />
        <p class="sim-disclaimer">{{ disclaimer }}</p>
      </div>
    </div>

    <div class="sim-try">
      <h3>Try this</h3>
      <ul>
        <li v-for="idea in tries" :key="idea">{{ idea }}</li>
      </ul>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import SimField from './SimField.vue'

const props = defineProps({
  title: { type: String, required: true },
  lead: { type: Array, required: true },
  tries: { type: Array, required: true },
  disclaimer: { type: String, required: true },
  form: { type: Object, required: true },
  simulator: { type: Object, required: true },
})

const changeable = computed(() =>
  props.form.fields.map(({ label }) => label.toLowerCase()).join(', '),
)
const results = computed(() => {
  const { outputs } = props.simulator
  return outputs.length > 1
    ? `${outputs.slice(0, -1).join(', ')} and ${outputs.at(-1)}`
    : outputs[0]
})
const emit = defineEmits(['reset'])

function reset() {
  props.form.reset()
  emit('reset')
}
</script>
