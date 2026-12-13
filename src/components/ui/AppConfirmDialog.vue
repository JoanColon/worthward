<template>
  <q-dialog
    :model-value="modelValue"
    :persistent="persistent"
    @update:model-value="emit('update:modelValue', $event)"
    @hide="emit('hide')"
  >
    <q-card class="app-confirm-dialog" :style="{ '--app-confirm-dialog-width': width }">
      <q-btn
        v-close-popup
        flat
        round
        dense
        icon="close"
        class="dialog-close"
        :aria-label="cancelLabel"
        :disable="loading || disabled"
        @click="emit('cancel')"
      />

      <q-card-section>
        <h2>{{ title }}</h2>
        <slot>
          <p>{{ message }}</p>
        </slot>
      </q-card-section>

      <q-card-actions :align="actionsAlign">
        <q-btn
          v-if="confirmFirst"
          :flat="confirmFlat"
          :unelevated="!confirmFlat"
          no-caps
          :color="confirmColor"
          :icon="confirmIcon || undefined"
          :label="confirmLabel"
          :loading="loading"
          :disable="disabled"
          @click="emit('confirm')"
        />
        <q-btn
          v-close-popup
          flat
          no-caps
          :label="cancelLabel"
          :disable="loading || disabled"
          @click="emit('cancel')"
        />
        <q-btn
          v-if="!confirmFirst"
          :flat="confirmFlat"
          :unelevated="!confirmFlat"
          no-caps
          :color="confirmColor"
          :icon="confirmIcon || undefined"
          :label="confirmLabel"
          :loading="loading"
          :disable="disabled"
          @click="emit('confirm')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
defineProps({
  modelValue: { type: Boolean, required: true },
  title: { type: String, required: true },
  message: { type: String, default: '' },
  confirmLabel: { type: String, required: true },
  cancelLabel: { type: String, required: true },
  confirmColor: { type: String, default: 'primary' },
  confirmIcon: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  persistent: { type: Boolean, default: false },
  confirmFirst: { type: Boolean, default: false },
  confirmFlat: { type: Boolean, default: false },
  actionsAlign: {
    type: String,
    default: 'right',
    validator: (value) =>
      ['left', 'center', 'right', 'between', 'around', 'evenly', 'stretch'].includes(value),
  },
  width: { type: String, default: '28rem' },
})

const emit = defineEmits(['update:modelValue', 'confirm', 'cancel', 'hide'])
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.app-confirm-dialog {
  @include financial-simple-dialog(var(--app-confirm-dialog-width));
}
</style>
