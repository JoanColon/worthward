<template>
  <section v-if="state" class="model-management-status" :class="`is-${state}`">
    <q-icon :name="icon" size="1.35rem" />
    <div>
      <strong>{{ t(`modelManagement.${state}.title`) }}</strong>
      <p>{{ t(`modelManagement.${state}.description`) }}</p>
      <div v-if="state === 'paused' || (state === 'manual' && canResume)" class="actions">
        <q-btn
          v-if="state === 'paused'"
          flat
          dense
          no-caps
          color="primary"
          :label="t('modelManagement.resubscribe')"
          :to="{ name: 'pro' }"
        />
        <q-btn
          v-if="state === 'paused'"
          outline
          dense
          no-caps
          color="primary"
          :label="t('modelManagement.switchManual')"
          :loading="loading"
          @click="$emit('switch-manual')"
        />
        <q-btn
          v-if="state === 'manual' && canResume"
          outline
          dense
          no-caps
          color="primary"
          :label="t('modelManagement.resume')"
          :loading="loading"
          @click="$emit('resume-model')"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  state: { type: String, default: '' },
  canResume: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
})

defineEmits(['switch-manual', 'resume-model'])

const { t } = useI18n()
const icon = computed(() =>
  props.state === 'active' ? 'sync' : props.state === 'paused' ? 'pause_circle' : 'edit_note',
)
</script>

<style scoped lang="scss">
.model-management-status {
  display: flex;
  gap: var(--space-3);
  align-items: flex-start;
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-surface-soft);
  color: var(--color-copy);
}

.model-management-status strong {
  color: var(--color-ink);
}

.model-management-status p {
  margin: var(--space-1) 0 0;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
</style>
