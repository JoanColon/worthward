<template>
  <section
    class="category-breakdown"
    :aria-label="title"
    :style="{ '--category-accent': barColor }"
  >
    <h2 class="app-card-title breakdown-title">{{ title }}</h2>

    <div v-if="visibleEntries.length" class="breakdown-bars">
      <article v-for="entry in visibleEntries" :key="entry.id || entry.name" class="breakdown-row">
        <div class="breakdown-row__copy">
          <span>{{ entry.name }}</span>
          <strong>{{ formatCurrency(entry.value) }}</strong>
        </div>
        <span class="breakdown-track" aria-hidden="true">
          <i :style="{ width: `${entryPercentage(entry)}%` }" />
        </span>
      </article>
    </div>

    <div v-else class="empty-copy">
      <q-icon name="bar_chart" />
      <span>{{ emptyLabel }}</span>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { CHART_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  tone: {
    type: String,
    required: true,
    validator: (value) => ['assets', 'liabilities', 'income', 'expenses'].includes(value),
  },
  title: { type: String, required: true },
  emptyLabel: { type: String, required: true },
  entries: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  maxEntries: { type: Number, default: 6 },
  accentColor: { type: String, default: '' },
})

const barColor = computed(
  () =>
    props.accentColor ||
    (props.tone === 'liabilities'
      ? CHART_COLORS.danger
      : props.tone === 'expenses'
        ? CHART_COLORS.danger
        : CHART_COLORS.success),
)
const visibleEntries = computed(() => props.entries.slice(0, props.maxEntries))

function entryPercentage(entry) {
  if (props.total <= 0) return 0
  return Math.min(100, Math.max(0, (Number(entry.value || 0) / props.total) * 100))
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.category-breakdown {
  display: grid;
  align-content: center;
  min-width: 0;
  padding: var(--space-5);
}

.breakdown-title {
  margin-bottom: var(--space-4);
  font-size: 1rem;
}

.breakdown-bars {
  display: grid;
  gap: var(--space-3);
}

.breakdown-row {
  display: grid;
  gap: var(--space-2);
}

.breakdown-row__copy {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  color: var(--color-ink-soft);
  font-size: var(--font-size-caption);
  line-height: 1.25;
}

.breakdown-row__copy span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.breakdown-row__copy strong {
  flex: 0 0 auto;
  color: var(--color-ink);
  font-weight: var(--font-weight-semibold);
  font-variant-numeric: tabular-nums;
}

.breakdown-track {
  display: block;
  height: var(--financial-chart-bar-height);
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-surface-muted);
}

.breakdown-track i {
  display: block;
  min-width: 0.25rem;
  height: 100%;
  border-radius: inherit;
  background: var(--category-accent);
}

.empty-copy {
  display: grid;
  min-height: 8rem;
  place-content: center;
  justify-items: center;
  gap: var(--space-2);
  color: var(--color-muted);
  font-size: var(--font-size-caption);
}

.empty-copy .q-icon {
  font-size: 2rem;
}

@media (max-width: bp.$content-compact-max) {
  .category-breakdown {
    padding: var(--space-4) 0 0;
    border-top: 1px solid var(--color-line);
  }

  .breakdown-title {
    margin-bottom: var(--space-3);
  }
}
</style>
