<template>
  <AppCard :padded="false" class="history-card history-chart-card">
    <span class="app-caption history-chart-card__label">{{ label }}</span>
    <strong class="app-kpi-value history-chart-card__value">{{ value }}</strong>

    <HistoryMonthChart
      :year="year"
      :months="months"
      :selected-month="selectedMonth"
      :mode="mode"
      :aria-label="ariaLabel"
      @select="$emit('select-month', $event)"
    />

    <ul class="history-chart-card__legend app-caption" aria-hidden="true">
      <li><i class="history-chart-card__dot" />{{ t('progress.history.chart.legendClosed') }}</li>
      <li>
        <i class="history-chart-card__dot history-chart-card__dot--open" />{{
          t('progress.history.chart.legendOpen')
        }}
      </li>
      <li>
        <i class="history-chart-card__dot history-chart-card__dot--none" />{{
          t('progress.history.chart.legendNone')
        }}
      </li>
    </ul>

    <AppPeriodSwitch
      v-if="canAggregate"
      class="history-chart-card__period"
      :model-value="mode"
      :aria-label="t('progress.history.period.label')"
      :options="periodOptions"
      variant="light"
      size="responsive"
      @update:model-value="$emit('update:mode', $event)"
    />
    <p class="app-caption history-chart-card__note">{{ note }}</p>
  </AppCard>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import HistoryMonthChart from '@/components/progress/HistoryMonthChart.vue'

const props = defineProps({
  label: { type: String, required: true },
  value: { type: String, required: true },
  year: { type: Number, required: true },
  months: { type: Array, required: true },
  selectedMonth: { type: String, default: null },
  mode: { type: String, default: 'month' },
  canAggregate: { type: Boolean, default: false },
  monthLabel: { type: String, default: '' },
  note: { type: String, default: '' },
  ariaLabel: { type: String, required: true },
})
defineEmits(['select-month', 'update:mode'])

const { t } = useI18n()
const periodOptions = computed(() => [
  { value: 'month', label: props.monthLabel },
  { value: 'year', label: t('progress.history.period.fullYear') },
])
</script>

<style scoped lang="scss">
.history-card {
  min-width: 0;
  padding: var(--card-padding);
}

.history-chart-card__label,
.history-chart-card__value {
  display: block;
}

.history-chart-card__value {
  margin: var(--space-1) 0 var(--space-3);
}

.history-chart-card__legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
}

.history-chart-card__dot {
  display: inline-block;
  width: 0.5625rem;
  height: 0.5625rem;
  margin-right: var(--space-1);
  border-radius: 2px;
  background: color-mix(in srgb, var(--color-primary) 35%, transparent);
}

.history-chart-card__dot--open {
  background: color-mix(in srgb, var(--color-warning) 35%, transparent);
  outline: 1px dashed var(--color-warning);
}

.history-chart-card__dot--none {
  background: var(--color-chart-track);
}

.history-chart-card__period {
  margin-top: var(--space-4);
}

.history-chart-card__note {
  margin: var(--space-3) 0 0;
}
</style>
