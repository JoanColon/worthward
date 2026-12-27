<template>
  <section class="milestone-summary" :aria-label="t('achievements.summaryLabel')">
    <div class="summary-icon"><q-icon name="workspace_premium" /></div>
    <div class="summary-copy">
      <small class="app-caption">{{ t('achievements.yourProgress') }}</small>
      <strong class="app-row-value">{{ achievedCount }} / {{ totalCount }}</strong>
    </div>
    <div class="summary-progress">
      <span class="summary-progress-track">
        <span :style="{ width: `${percentage}%` }" />
      </span>
      <b class="app-row-value">{{ percentage }}%</b>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  totalCount: { type: Number, required: true },
  achievedCount: { type: Number, required: true },
})

const { t } = useI18n()
const percentage = computed(() =>
  props.totalCount ? Math.round((props.achievedCount / props.totalCount) * 100) : 0,
)
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.milestone-summary {
  @include dashboard-card;
  position: relative;
  display: grid;
  grid-template-columns: auto auto minmax(9rem, 1fr);
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
}

.summary-icon {
  display: grid;
  place-items: center;
  width: var(--icon-size-card);
  height: var(--icon-size-card);
  border-radius: var(--radius-md);
  background: var(--color-green-soft);
  color: var(--color-success);
  font-size: 1.5rem;
}

.summary-copy {
  display: grid;
  min-width: 6.5rem;

  strong {
    font-size: var(--font-size-hero-kpi-secondary);
  }
}

.summary-progress {
  display: grid;
  grid-template-columns: minmax(5rem, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
}

.summary-progress-track {
  display: block;
  height: var(--financial-distribution-bar-height);
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-chart-track);

  > span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--color-success), #49bd8c);
  }
}

@media (max-width: bp.$content-compact-max) {
  .milestone-summary {
    grid-template-columns: auto minmax(0, 1fr) auto;
    padding-bottom: var(--space-6);
  }

  .summary-progress {
    display: block;
  }

  .summary-progress-track {
    position: absolute;
    right: var(--space-4);
    bottom: var(--space-2);
    left: var(--space-4);
  }
}
</style>
