<template>
  <ul v-if="rows.length" class="history-rows">
    <li v-for="row in rows" :key="row.id" class="history-rows__item">
      <component
        :is="row.clickable ? 'button' : 'div'"
        :type="row.clickable ? 'button' : undefined"
        class="history-row"
        :class="{
          'history-row--static': !row.clickable,
          'history-row--selected': row.selected,
        }"
        :style="{ '--history-row-accent': row.color }"
        :aria-pressed="row.clickable && selectable ? row.selected : undefined"
        @click="row.clickable && $emit('open', row)"
      >
        <span class="financial-list__icon"><q-icon :name="row.icon" /></span>
        <span class="history-row__copy">
          <strong class="app-row-title">{{ row.label }}</strong>
          <span class="financial-progress" aria-hidden="true">
            <i :style="{ width: `${row.share}%` }" />
          </span>
        </span>
        <b class="app-row-value">{{ row.valueText }}</b>
        <span class="history-row__arrow" aria-hidden="true">
          <q-icon v-if="row.clickable" :name="row.selected ? 'expand_more' : 'chevron_right'" />
        </span>
      </component>
    </li>
  </ul>
  <p v-else class="app-caption history-rows__note">{{ emptyText }}</p>
</template>

<script setup>
defineProps({
  rows: { type: Array, default: () => [] },
  emptyText: { type: String, default: '' },
  // Rows toggle a selection (level 1) instead of opening something.
  selectable: { type: Boolean, default: false },
})
defineEmits(['open'])
</script>

<style scoped lang="scss">
.history-rows__note {
  margin: var(--space-3) 0 0;
}

.history-rows {
  margin: var(--space-3) 0 0;
  padding: 0;
  list-style: none;
}

.history-rows__item + .history-rows__item {
  border-top: 1px solid var(--color-line);
}

.history-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto 1.25rem;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: 3.5rem;
  padding: var(--space-2) 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.history-row--static {
  cursor: default;
}

.history-row--selected {
  background: var(--color-surface-soft);
  box-shadow:
    -0.5rem 0 0 var(--color-surface-soft),
    0.5rem 0 0 var(--color-surface-soft);
}

.history-row:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

.history-row .financial-list__icon {
  --icon-accent: var(--history-row-accent);
}

.history-row__copy {
  display: grid;
  gap: 0.375rem;
  min-width: 0;
}

.history-row__copy strong {
  overflow-wrap: anywhere;
}

.history-row__copy .financial-progress > i {
  min-width: 2px;
  background: var(--history-row-accent);
}

.history-row b {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.history-row__arrow {
  color: var(--color-muted);
}
</style>
