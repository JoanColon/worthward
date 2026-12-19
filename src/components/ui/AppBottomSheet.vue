<template>
  <q-dialog
    :model-value="modelValue"
    :position="$q.screen.lt.sm ? 'bottom' : undefined"
    :persistent="persistent"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <q-card
      class="app-bottom-sheet"
      :class="{ 'app-bottom-sheet--dragging': dragging }"
      :style="{
        '--app-bottom-sheet-width': width,
        transform: offset ? `translateY(${offset}px)` : undefined,
      }"
      role="dialog"
      :aria-label="title"
    >
      <div v-touch-pan.vertical.prevent.mouse="drag" class="app-bottom-sheet__grab">
        <span class="app-bottom-sheet__handle" aria-hidden="true" />
        <header class="app-bottom-sheet__header">
          <slot name="leading" />
          <div class="app-bottom-sheet__copy">
            <h2 class="app-card-title">{{ title }}</h2>
            <p v-if="subtitle" class="app-card-subtitle">{{ subtitle }}</p>
          </div>
          <q-btn
            flat
            round
            dense
            icon="close"
            :aria-label="t('common.close')"
            :disable="persistent"
            @click="emit('update:modelValue', false)"
          />
        </header>
      </div>
      <slot name="subheader" />
      <div :key="bodyKey" class="app-bottom-sheet__body">
        <slot />
      </div>
      <footer v-if="$slots.actions" class="app-bottom-sheet__actions">
        <slot name="actions" />
      </footer>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'

// Centered card from `sm` up, bottom sheet below it.
const props = defineProps({
  modelValue: Boolean,
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  width: { type: String, default: '32rem' },
  // Blocks every way of closing while the content is saving.
  persistent: Boolean,
  // A new key starts the body scrolled to the top.
  bodyKey: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const $q = useQuasar()

// Swiping the heading down closes the sheet: far enough, or a short quick flick.
const offset = ref(0)
const dragging = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (open) offset.value = 0
  },
)

function drag({ isFinal, offset: moved, duration }) {
  if (!$q.screen.lt.sm || props.persistent) return
  const distance = Math.max(0, moved.y)
  dragging.value = !isFinal
  offset.value = distance
  if (!isFinal) return
  if (distance > 90 || (distance > 30 && distance / duration > 0.5)) {
    emit('update:modelValue', false)
  } else {
    offset.value = 0
  }
}
</script>
