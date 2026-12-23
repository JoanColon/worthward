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
    <span v-if="showSubmit" class="submit-action" :class="{ 'is-blocked': blockedReason }">
      <q-btn
        type="submit"
        unelevated
        no-caps
        color="primary"
        :label="submitLabel"
        :loading="saving"
        :disable="submitDisabled"
      />
      <q-tooltip v-if="blockedReason" anchor="top middle" self="bottom middle" max-width="18rem">
        {{ blockedReason }}
      </q-tooltip>
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  menuName: { type: String, default: '' },
  submitLabel: { type: String, required: true },
  saving: Boolean,
  submitDisabled: Boolean,
  // Tells the user why the submit action is unavailable; shown as a tooltip while it is blocked.
  submitDisabledReason: { type: String, default: '' },
  showSubmit: { type: Boolean, default: true },
})
const emit = defineEmits(['cancel'])
const { t } = useI18n()
const blockedReason = computed(() => (props.submitDisabled ? props.submitDisabledReason : ''))
</script>

<style scoped lang="scss">
.submit-action {
  display: inline-flex;
}

// The disabled button swallows pointer events: the wrapper receives them for the tooltip.
.submit-action.is-blocked :deep(.q-btn) {
  pointer-events: none;
}

.submit-action.is-blocked {
  cursor: not-allowed;
}
</style>
