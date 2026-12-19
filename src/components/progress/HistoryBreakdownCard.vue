<template>
  <AppCard
    :padded="false"
    class="history-card history-breakdown-card"
    :class="{ 'history-breakdown-card--fill': fill }"
  >
    <header class="history-breakdown-card__header">
      <h2 class="app-card-title">{{ title }}</h2>
      <p class="app-card-subtitle">{{ subtitle }}</p>
    </header>

    <div class="history-breakdown-card__body">
      <HistoryBreakdownRows
        :rows="rows"
        :empty-text="emptyText"
        :selectable="selectable"
        @open="$emit('open', $event)"
      />
    </div>
  </AppCard>
</template>

<script setup>
import AppCard from '@/components/ui/AppCard.vue'
import HistoryBreakdownRows from '@/components/progress/HistoryBreakdownRows.vue'

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  rows: { type: Array, default: () => [] },
  emptyText: { type: String, default: '' },
  selectable: { type: Boolean, default: false },
  // Desktop: take the height of the neighbouring card and scroll the rows.
  fill: { type: Boolean, default: false },
})
defineEmits(['open'])
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.history-card {
  min-width: 0;
  padding: var(--card-padding);
}

.history-breakdown-card__header {
  display: grid;
  gap: var(--space-1);
}

@media (min-width: bp.$md-max + 1px) {
  .history-breakdown-card--fill {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .history-breakdown-card--fill .history-breakdown-card__body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }
}
</style>
