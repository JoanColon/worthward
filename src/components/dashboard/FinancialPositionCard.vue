<template>
  <DashboardCard
    class="financial-position-card"
    :title="t('dashboard.financialPosition.title')"
    icon="bar_chart"
    icon-tone="green"
  >
    <div class="position-layout">
      <div class="position-summary">
        <div class="net-worth">
          <strong>{{ money(data.netWorth) }}</strong>
          <span>{{ t('dashboard.financialPosition.netWorth') }}</span>
          <span v-if="data.netWorthPartial" class="net-worth-partial">{{
            t('dashboard.financialPosition.partial')
          }}</span>
        </div>

        <div class="position-breakdown">
          <button class="breakdown-row" type="button" @click="$emit('open-assets')">
            <span class="metric-dot assets" />
            <span class="breakdown-copy">
              <strong>{{ money(data.assets) }}</strong>
              <small>{{ t('dashboard.financialPosition.assets') }}</small>
            </span>
          </button>

          <span class="metric-divider" aria-hidden="true" />

          <button class="breakdown-row" type="button" @click="$emit('open-liabilities')">
            <span class="metric-dot liabilities" />
            <span class="breakdown-copy">
              <strong>{{ money(data.liabilities) }}</strong>
              <small>{{ t('dashboard.financialPosition.liabilities') }}</small>
            </span>
          </button>
        </div>
      </div>

      <NetWorthHistoryChart
        :points="historyPoints"
        :loading="historyLoading"
        :error="historyError"
      />
    </div>
  </DashboardCard>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import DashboardCard from './DashboardCard.vue'
import NetWorthHistoryChart from './NetWorthHistoryChart.vue'
import { formatCurrency } from '@/utils/formatters'

defineProps({
  data: { type: Object, required: true },
  historyPoints: { type: Array, required: true },
  historyLoading: { type: Boolean, default: false },
  historyError: { type: Boolean, default: false },
})
defineEmits(['open-assets', 'open-liabilities'])
const { t } = useI18n()

function money(value) {
  return value == null ? '—' : formatCurrency(value)
}
</script>

<style lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.financial-position-card {
  .position-layout {
    display: grid;
    grid-template-columns: minmax(18rem, 0.8fr) minmax(25rem, 1.2fr);
    align-items: stretch;
    gap: clamp(2rem, 5vw, 5rem);
  }

  .position-summary {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding-left: 4.5rem;
  }

  .net-worth strong,
  .net-worth span {
    display: block;
  }

  .net-worth strong {
    color: var(--color-ink);
    font-size: clamp(3rem, 5.5vw, 5rem);
    font-weight: var(--font-weight-bold);
    line-height: 0.95;
    letter-spacing: var(--letter-spacing-hero-kpi);
    white-space: nowrap;
  }

  .net-worth span {
    margin-top: 0.55rem;
    color: var(--color-copy);
    font-size: 1.08rem;
  }

  .net-worth .net-worth-partial {
    margin-top: 0.25rem;
    font-size: var(--font-size-caption);
  }

  .position-breakdown {
    display: flex;
    align-items: center;
    gap: 1.35rem;
    margin-top: 1.75rem;
  }

  .breakdown-row {
    display: grid;
    grid-template-columns: auto auto;
    grid-template-areas:
      'dot value'
      '. label';
    align-items: center;
    column-gap: 0.8rem;
    row-gap: 0.2rem;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-ink);
    text-align: left;
    cursor: pointer;
  }

  .breakdown-row:focus-visible {
    border-radius: 0.5rem;
    @include focus-ring;
  }

  .breakdown-row:hover strong {
    color: var(--color-primary);
  }

  .metric-dot {
    grid-area: dot;
    width: 1.15rem;
    height: 1.15rem;
    border-radius: 50%;
  }

  .metric-dot.assets {
    background: var(--color-success);
  }

  .metric-dot.liabilities {
    background: var(--color-danger);
  }

  .breakdown-copy {
    display: contents;
  }

  .breakdown-copy strong {
    grid-area: value;
    font-size: 1.18rem;
    line-height: 1;
    white-space: nowrap;
  }

  .breakdown-copy small {
    grid-area: label;
    color: var(--color-copy);
    font-size: 0.82rem;
  }

  .metric-divider {
    width: 1px;
    height: 3rem;
    background: var(--color-line);
  }

  @media (min-width: bp.$desktop-min) {
    .position-layout {
      grid-template-columns: minmax(15rem, 0.78fr) minmax(24rem, 1.22fr);
      height: calc(100% - 3.7rem);
      gap: clamp(1.5rem, 4vw, 3.5rem);
    }

    .position-summary {
      padding-left: clamp(1.5rem, 4vw, 3.5rem);
    }

    .net-worth strong {
      font-size: var(--font-size-hero-kpi-wide);
    }

    .net-worth span {
      margin-top: 0.3rem;
      font-size: var(--font-size-hero-kpi-label-wide);
    }

    .position-breakdown {
      gap: 1rem;
      margin-top: clamp(0.75rem, 2vh, 1.25rem);
    }

    .breakdown-row {
      column-gap: 0.6rem;
    }

    .breakdown-copy strong {
      font-size: var(--font-size-hero-kpi-secondary-wide);
      letter-spacing: -0.025em;
    }

    .breakdown-copy small {
      font-size: var(--font-size-hero-kpi-secondary-label-wide);
    }

    .metric-dot {
      width: 1.1rem;
      height: 1.1rem;
    }

    .metric-divider {
      height: 2.5rem;
    }

    .chart-shell,
    .net-worth-chart {
      min-height: 9.5rem;
      height: 100%;
    }

    .chart-shell--empty,
    .chart-shell--empty .net-worth-chart {
      min-height: 8.5rem;
      height: 8.5rem;
    }
  }

  @media (max-width: 800px) {
    .position-layout {
      grid-template-columns: 1fr;
      gap: 1.5rem;
    }

    .position-summary {
      padding-left: 0;
    }
  }

  @media (max-width: bp.$xs-max) {
    .app-card__header {
      margin-bottom: var(--space-4);
    }

    .app-card__icon {
      font-size: 1.5rem;
    }

    .position-layout {
      gap: var(--space-3);
    }

    .net-worth {
      text-align: center;
    }

    .net-worth strong {
      font-size: var(--font-size-hero-kpi);
      line-height: 1;
    }

    .net-worth span {
      margin-top: var(--space-1);
      font-size: var(--font-size-hero-kpi-label);
    }

    .position-breakdown {
      width: 100%;
      gap: 0;
      margin: var(--space-3) 0 0;
    }

    .breakdown-row {
      justify-content: center;
      flex: 1 1 50%;
      column-gap: 0.55rem;
      padding: 0.3rem 0.45rem;
    }

    .breakdown-copy strong {
      font-size: var(--font-size-hero-kpi-secondary);
      font-weight: var(--font-weight-bold);
    }

    .breakdown-copy small {
      font-size: var(--font-size-hero-kpi-secondary-label);
    }

    .metric-dot {
      width: 0.625rem;
      height: 0.625rem;
    }

    .metric-divider {
      height: 2.6rem;
    }

    .chart-shell,
    .net-worth-chart {
      min-height: 8.5rem;
      height: 8.5rem;
    }
  }
}
</style>
