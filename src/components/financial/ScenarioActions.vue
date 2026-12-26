<template>
  <div class="scenario-actions">
    <q-select
      :model-value="activeScenarioId"
      :options="scenarioOptions"
      emit-value
      map-options
      outlined
      dense
      options-dense
      class="scenario-select"
      :label="t('whatIf.strategy.scenario')"
      @update:model-value="emit('select', $event)"
    />
    <q-btn flat round icon="more_horiz" :aria-label="t('whatIf.strategy.scenarioActions')">
      <q-menu auto-close>
        <q-list dense style="min-width: 11rem">
          <q-item
            v-for="{ name, icon, label, color, disable } in menuItems"
            :key="name"
            clickable
            :disable="disable"
            @click="emit(name)"
          >
            <q-item-section avatar><q-icon :name="icon" :color="color" /></q-item-section>
            <q-item-section>{{ label }}</q-item-section>
          </q-item>
        </q-list>
      </q-menu>
    </q-btn>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

/** Selector and management of the saved scenarios of Your Strategy or Retirement. */
const props = defineProps({
  activeScenarioId: { type: String, required: true },
  scenarioOptions: { type: Array, required: true },
  scenarioCount: { type: Number, required: true },
  // What the menu offers after a new scenario, in order: `rename`, `duplicate`, `reset` and `delete`.
  actions: { type: Array, default: () => ['reset', 'delete'] },
})

const emit = defineEmits(['select', 'add', 'rename', 'duplicate', 'reset', 'delete'])
const { t } = useI18n()

const MAX_SCENARIOS = 10
const isFull = computed(() => props.scenarioCount >= MAX_SCENARIOS)
const menuItems = computed(() => {
  const items = {
    add: { icon: 'add', label: t('whatIf.strategy.newScenario'), disable: isFull.value },
    rename: { icon: 'edit', label: t('whatIf.strategy.rename') },
    duplicate: {
      icon: 'content_copy',
      label: t('whatIf.strategy.duplicate'),
      disable: isFull.value,
    },
    reset: { icon: 'restart_alt', label: t('whatIf.strategy.reset') },
    delete: {
      icon: 'delete_outline',
      color: 'negative',
      label: t('whatIf.strategy.delete'),
      disable: props.scenarioCount === 1,
    },
  }
  return ['add', ...props.actions].map((name) => ({ name, ...items[name] }))
})
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.scenario-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.scenario-select {
  width: 13rem;
}

.scenario-select :deep(.q-field__control) {
  background: var(--color-surface);
}

@media (max-width: bp.$content-compact-max) {
  .scenario-actions {
    width: 100%;
  }

  .scenario-select {
    flex: 1 1 auto;
    width: auto;
    min-width: 0;
  }
}
</style>
