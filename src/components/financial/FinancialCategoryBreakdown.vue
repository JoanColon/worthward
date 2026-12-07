<template>
  <section class="category-breakdown" :class="`category-breakdown--${tone}`" :aria-label="title">
    <!-- The title names the section for assistive tech; it is not repeated visually. -->
    <ul v-if="shares.length" :id="listId" class="category-breakdown__bars">
      <li
        v-for="entry in visibleShares"
        :key="entry.id || entry.name"
        class="category-breakdown__row"
      >
        <div class="category-breakdown__label">
          <span>{{ entry.name }}</span>
          <span class="category-breakdown__share">{{ formatShare(entry.percentage) }}</span>
        </div>
        <span class="category-breakdown__track" aria-hidden="true">
          <i
            v-if="entry.percentage > 0"
            :class="{ 'category-breakdown__fill--neutral': entry.neutral }"
            :style="{ width: `${entry.percentage}%` }"
          />
        </span>
      </li>
    </ul>
    <button
      v-if="hiddenCount"
      type="button"
      class="category-breakdown__toggle"
      :aria-expanded="expanded"
      :aria-controls="listId"
      @click="expanded = !expanded"
    >
      {{ expanded ? t(fewerLabelKey) : t(moreLabelKey, { count: hiddenCount }) }}
    </button>

    <div v-if="!shares.length" class="category-breakdown__empty">
      <q-icon name="bar_chart" />
      <span>{{ emptyLabel }}</span>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { distributionShares } from '@/utils/flow-period'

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
  // 0 shows every entry; a positive limit collapses the rest behind a toggle.
  initialLimit: { type: Number, default: 0 },
  moreLabelKey: { type: String, default: 'common.showMoreRows' },
  fewerLabelKey: { type: String, default: 'common.showFewerRows' },
})

const { t, locale } = useI18n()
const listId = useId()
const expanded = ref(false)
// Shares always use the engine total, also for entries hidden behind the toggle.
const shares = computed(() => distributionShares(props.entries, props.total))
const hiddenCount = computed(() =>
  props.initialLimit > 0 ? Math.max(0, shares.value.length - props.initialLimit) : 0,
)
const visibleShares = computed(() =>
  hiddenCount.value && !expanded.value ? shares.value.slice(0, props.initialLimit) : shares.value,
)

function formatShare(value) {
  return `${new Intl.NumberFormat(locale.value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)}%`
}
</script>

<style scoped lang="scss">
.category-breakdown {
  --distribution-color: var(--color-success);
  min-width: 0;
}

.category-breakdown--liabilities,
.category-breakdown--expenses {
  --distribution-color: var(--color-danger);
}

.category-breakdown__bars {
  display: grid;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.category-breakdown__label {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: 0.3125rem;
  color: var(--color-ink);
  font-size: 0.8125rem;
  line-height: 1.35;
}

.category-breakdown__label span:first-child {
  min-width: 0;
  overflow-wrap: anywhere;
}

.category-breakdown__share {
  flex: 0 0 auto;
  color: var(--color-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.category-breakdown__track {
  display: block;
  height: var(--financial-distribution-bar-height);
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-chart-track);
}

.category-breakdown__track i {
  display: block;
  min-width: 2px;
  height: 100%;
  border-radius: inherit;
  background: var(--distribution-color);
}

.category-breakdown__track i.category-breakdown__fill--neutral {
  background: var(--color-muted);
}

.category-breakdown__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--touch-target-min);
  margin-top: var(--space-1);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 400;
  cursor: pointer;
}

.category-breakdown__toggle:hover {
  text-decoration: underline;
}

.category-breakdown__toggle:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.category-breakdown__empty {
  display: grid;
  justify-items: center;
  gap: var(--space-2);
  padding: var(--space-4) 0;
  color: var(--color-muted);
  font-size: var(--font-size-caption);
  text-align: center;
}

.category-breakdown__empty .q-icon {
  font-size: 2rem;
}

// Narrow cards: a compact one-line empty state instead of a tall centred block.
@container financial-overview (max-width: 39.99rem) {
  .category-breakdown__empty {
    display: flex;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-1) 0;
  }

  .category-breakdown__empty .q-icon {
    font-size: 1.25rem;
  }
}

@container financial-overview (min-width: 40rem) {
  .category-breakdown__bars {
    gap: 0.875rem;
  }

  .category-breakdown__label {
    font-size: 0.875rem;
  }
}
</style>
