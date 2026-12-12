<template>
  <q-btn
    v-if="$slots.menu"
    flat
    round
    icon="more_vert"
    :aria-label="t('common.moreActions', { name: menuName })"
    :disable="saving"
  >
    <q-menu>
      <q-list dense><slot name="menu" /></q-list>
    </q-menu>
  </q-btn>
  <div class="primary-actions">
    <q-btn outline no-caps :label="t('common.cancel')" :disable="saving" @click="emit('cancel')" />
    <q-btn
      v-if="showSubmit"
      type="submit"
      unelevated
      no-caps
      color="primary"
      :label="submitLabel"
      :loading="saving"
      :disable="submitDisabled"
    />
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

defineProps({
  menuName: { type: String, default: '' },
  submitLabel: { type: String, required: true },
  saving: Boolean,
  submitDisabled: Boolean,
  showSubmit: { type: Boolean, default: true },
})
const emit = defineEmits(['cancel'])
const { t } = useI18n()
</script>
