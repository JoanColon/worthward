<template>
  <section
    v-if="issues.length"
    class="simulation-issues"
    :class="{ 'simulation-issues--error': hasErrors }"
    :aria-label="t('simulationIssues.title')"
  >
    <button
      type="button"
      class="simulation-issues__toggle"
      :aria-expanded="open"
      @click="open = !open"
    >
      <q-icon :name="hasErrors ? 'error_outline' : 'warning_amber'" size="sm" aria-hidden="true" />
      <strong class="app-row-title" role="status">{{ countText }}</strong>
      <q-icon :name="open ? 'expand_less' : 'expand_more'" size="sm" aria-hidden="true" />
    </button>
    <ul v-if="open" class="simulation-issues__list">
      <li v-for="issue in issues" :key="issue.id">
        <strong class="app-row-title">
          {{ t(`simulationIssues.issues.${issue.id}.title`, textParams(issue.params)) }}
        </strong>
        <p class="app-body">
          {{ t(`simulationIssues.issues.${issue.id}.description`, textParams(issue.params)) }}
          <template v-if="issue.note">
            {{ t(`simulationIssues.notes.${issue.note.id}`, textParams(issue.note.params)) }}
          </template>
        </p>
        <div
          v-if="issue.items.length || issue.sections.length || issue.action"
          class="simulation-issues__links"
        >
          <q-btn
            v-for="{ key, label, to } in links(issue)"
            :key="key"
            flat
            dense
            no-caps
            color="primary"
            :label="label"
            :to="to"
          />
          <q-btn
            v-if="issue.action"
            flat
            dense
            no-caps
            color="primary"
            :label="t(`simulationIssues.review.${issue.action}`)"
            @click="emit('action', issue.action)"
          />
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { linkedItemLocation } from '@/utils/financial-link-routes'
import { formatCurrency, formatMonthYear } from '@/utils/formatters'

const props = defineProps({
  // The result of `strategyIssues` or `retirementIssues`.
  issues: { type: Array, required: true },
})
const emit = defineEmits(['action'])
const { t } = useI18n()
const { workspaceId } = useWorkspaceContext()

const hasErrors = computed(() => props.issues.some(({ level }) => level === 'error'))
const countText = computed(() => {
  const errors = props.issues.filter(({ level }) => level === 'error').length
  const warnings = props.issues.length - errors
  return [
    ...(errors ? [t('simulationIssues.errors', { count: errors }, errors)] : []),
    ...(warnings ? [t('simulationIssues.warnings', { count: warnings }, warnings)] : []),
  ].join(' · ')
})
// What stops the projection explains itself; warnings stay folded so they do not cover the page.
const open = ref(hasErrors.value)
watch(hasErrors, (value) => {
  if (value) open.value = true
})
const links = ({ items, sections }) => [
  ...items.map((item) => ({
    key: item.id,
    label: item.name || t(`simulationIssues.review.${item.section}`),
    to: linkedItemLocation(workspaceId.value, item.section, item),
  })),
  ...sections.map((section) => ({
    key: section,
    label: t(`simulationIssues.review.${section}`),
    to: { name: section, params: { workspaceId: workspaceId.value } },
  })),
]
const textParams = ({ amount, date, year }) => ({
  amount: amount == null ? '' : formatCurrency(amount),
  date: date ? formatMonthYear(date) : '',
  year: year ?? '',
})
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.simulation-issues {
  position: sticky;
  z-index: 10;
  // Below the fixed app header.
  top: calc(64px + var(--space-2));
  margin-top: var(--space-3);
  border-radius: var(--radius-button);
  background: var(--color-warning-soft);
  box-shadow: var(--shadow-card);
  color: var(--color-ink);
}
.simulation-issues--error {
  background: var(--color-red-soft);
}
.simulation-issues__toggle {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: 2.75rem;
  padding: var(--space-2) var(--space-4);
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.simulation-issues__toggle:focus-visible {
  outline: 2px solid var(--color-primary-focus);
  outline-offset: 1px;
}
.simulation-issues__list {
  display: grid;
  gap: var(--space-4);
  max-height: 45dvh;
  margin: 0;
  padding: var(--space-2) var(--space-4) var(--space-4);
  overflow-y: auto;
  list-style: none;
}
.simulation-issues__list p {
  margin: var(--space-1) 0 0;
}
.simulation-issues__links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  margin: var(--space-1) 0 0 calc(-1 * var(--space-3));
}

@media (max-width: bp.$sm-max) {
  .simulation-issues {
    top: calc(56px + env(safe-area-inset-top) + var(--space-2));
  }
}
</style>
