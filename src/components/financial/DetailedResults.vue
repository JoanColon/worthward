<template>
  <q-expansion-item
    v-model="open"
    class="detailed-results"
    expand-icon="expand_more"
    header-class="app-card__expansion-header"
  >
    <template #header>
      <h2 class="app-card-title">{{ t('detailedResults.title') }}</h2>
      <span v-if="!compact" class="detailed-results__tabs">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="detailed-results__tab app-body"
          :class="{ 'is-active': open && active === tab.id }"
          :aria-pressed="open && active === tab.id"
          @click.stop="choose(tab.id)"
        >
          <q-icon :name="tab.icon" size="sm" aria-hidden="true" />
          {{ tab.label }}
        </button>
      </span>
    </template>
    <div class="detailed-results__body">
      <AppPeriodSwitch
        v-if="compact"
        v-model="active"
        variant="compact"
        :options="tabs.map(({ id, label }) => ({ value: id, label }))"
        :aria-label="t('detailedResults.title')"
      />
      <slot v-if="active === 'yearly'" />
      <dl v-else class="detailed-results__topics">
        <div v-for="topic in topics" :key="topic.title">
          <dt class="app-row-title">{{ topic.title }}</dt>
          <dd v-for="text in [topic.body].flat()" :key="text" class="app-body">{{ text }}</dd>
        </div>
      </dl>
    </div>
  </q-expansion-item>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { useCompactLayout } from '@/composables/useCompactLayout'

/** Folded card of a projection: its year by year (default slot) and how it works. */
defineProps({
  // How it works: `{ title, body }`, where `body` is a text or a list of paragraphs.
  topics: { type: Array, required: true },
})
const { t } = useI18n()

const compact = useCompactLayout()
const open = ref(false)
const active = ref('yearly')
const tabs = computed(() => [
  { id: 'yearly', icon: 'table_rows', label: t('detailedResults.yearly') },
  { id: 'how', icon: 'help_outline', label: t('detailedResults.howItWorks') },
])
// Choosing a section opens the card on it.
function choose(id) {
  active.value = id
  open.value = true
}
</script>

<style scoped>
.detailed-results :deep(.q-item__section--main) {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-5);
}
.detailed-results__tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  padding-left: var(--space-5);
  border-left: 1px solid var(--color-line);
}
.detailed-results__tab {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-copy);
  font: inherit;
  cursor: pointer;
}
.detailed-results__tab.is-active {
  color: var(--color-ink);
  font-weight: var(--font-weight-semibold);
}
.detailed-results__body {
  display: grid;
  gap: var(--space-4);
  padding-top: var(--space-4);
}
.detailed-results__topics {
  display: grid;
  gap: var(--space-3);
  margin: 0;
}
.detailed-results__topics dd {
  margin: var(--space-1) 0 0;
}
</style>
