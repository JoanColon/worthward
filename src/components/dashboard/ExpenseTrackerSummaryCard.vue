<template>
  <AppCard
    class="tracker-summary"
    :class="{ 'tracker-summary--no-progress': !showProgress }"
    tone="primary"
    compact
    :aria-label="t('dashboard.tracker.title')"
  >
    <div class="tracker-summary__head">
      <div class="app-card__heading">
        <span class="app-card__icon"><q-icon name="add_card" /></span>
        <h2 class="app-card-title">{{ t('dashboard.tracker.title') }}</h2>
      </div>
      <span class="tracker-summary__month">{{ monthLabel }}</span>
    </div>

    <div class="tracker-summary__kpis">
      <div class="tracker-summary__kpi">
        <span class="tracker-summary__kpi-label">{{ t('dashboard.tracker.tracked') }}</span>
        <strong class="tracker-summary__kpi-value" :class="{ 'is-over': progress.over }">
          {{ trackedValue }}
        </strong>
      </div>
      <div class="tracker-summary__kpi">
        <span class="tracker-summary__kpi-label">{{ t('dashboard.tracker.planned') }}</span>
        <strong class="tracker-summary__kpi-value">{{ plannedValue }}</strong>
      </div>
    </div>

    <div
      v-if="showProgress"
      class="tracker-summary__progress"
      :class="{ 'tracker-summary__progress--text-only': state !== 'active' }"
    >
      <div
        class="financial-progress"
        :class="{
          'financial-progress--over': progress.over,
          'financial-progress--none': !showBar,
        }"
        :style="{ '--financial-progress-value': showBar ? progress.fill : 0 }"
        role="img"
        :aria-label="progressLabel"
      >
        <i />
      </div>
      <span
        class="financial-progress__label"
        :class="{ 'financial-progress__label--over': progress.over }"
      >
        {{ progressLabel }}
      </span>
    </div>

    <div class="tracker-summary__actions">
      <template v-if="canRecord">
        <q-btn
          v-if="recordOptions.length === 1"
          flat
          no-caps
          dense
          color="primary"
          icon="add_circle_outline"
          class="tracker-summary__action"
          :label="t('dashboard.tracker.record')"
          @click="emit('record', recordOptions[0].id)"
        />
        <q-btn
          v-else
          flat
          no-caps
          dense
          color="primary"
          icon="add_circle_outline"
          class="tracker-summary__action"
          :label="t('dashboard.tracker.record')"
        >
          <q-menu auto-close>
            <q-list>
              <q-item
                v-for="option in recordOptions"
                :key="option.id"
                clickable
                @click="emit('record', option.id)"
              >
                <q-item-section avatar><q-icon :name="option.icon" /></q-item-section>
                <q-item-section>{{ option.label }}</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </template>
      <q-btn
        flat
        no-caps
        dense
        color="primary"
        icon-right="arrow_forward"
        class="tracker-summary__action tracker-summary__action--link"
        :to="trackerRoute"
        :label="t('dashboard.tracker.view')"
      />
    </div>
  </AppCard>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  // Result of `trackerMonthOverview`, or null while it is loading or failed.
  overview: { type: Object, default: null },
  period: { type: String, required: true },
  error: Boolean,
  readOnly: Boolean,
  recordOptions: { type: Array, default: () => [] },
  trackerRoute: { type: Object, required: true },
})
const emit = defineEmits(['record'])
const { t, locale } = useI18n()

const state = computed(() => (props.error ? 'error' : props.overview?.state || 'loading'))
const progress = computed(
  () => props.overview?.progress || { hasBudget: false, fill: 0, over: false },
)
// Without records there is nothing to report: the KPIs already show it.
const showProgress = computed(() => state.value !== 'empty')
const showBar = computed(() => state.value === 'active' && progress.value.hasBudget)
const canRecord = computed(
  () =>
    !props.readOnly && props.recordOptions.length > 0 && ['active', 'empty'].includes(state.value),
)
// Absence of records is not a confirmed zero: it renders as unknown until something is recorded.
const trackedValue = computed(() =>
  state.value === 'active' ? formatCurrency(props.overview.recorded) : '—',
)
const plannedValue = computed(() =>
  ['active', 'empty'].includes(state.value) ? formatCurrency(props.overview.planned) : '—',
)
const monthLabel = computed(() => {
  const [year, month] = props.period.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
})
const progressLabel = computed(() => {
  if (state.value === 'unconfigured') return t('dashboard.tracker.unconfigured')
  if (state.value === 'error') return t('dashboard.tracker.error')
  if (state.value !== 'active') return t('dashboard.tracker.loading')
  if (!progress.value.hasBudget) return t('dashboard.tracker.noBudget')
  return t(progress.value.over ? 'dashboard.tracker.over' : 'dashboard.tracker.progress', {
    percent: progress.value.percent,
  })
})
</script>

<style lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

// One responsive card: a single row when wide, a vertical composition when narrow.
.tracker-summary {
  grid-column: 1 / -1;

  > .q-card__section,
  & {
    min-width: 0;
  }

  display: grid;
  grid-template-areas:
    'head head'
    'kpis kpis'
    'progress progress'
    'actions actions';
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-4);

  &.tracker-summary--no-progress {
    grid-template-areas:
      'head head'
      'kpis kpis'
      'actions actions';
  }

  .tracker-summary__head {
    grid-area: head;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-width: 0;
  }

  .tracker-summary__month {
    padding: var(--space-1) var(--space-3);
    border-radius: 999px;
    background: var(--color-surface-muted);
    color: var(--color-ink);
    font-size: var(--font-size-caption);
    font-weight: 600;
    line-height: 1.25rem;
  }

  .tracker-summary__kpis {
    grid-area: kpis;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .tracker-summary__kpi {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding-inline: var(--space-1);
    text-align: center;
  }

  .tracker-summary__kpi + .tracker-summary__kpi {
    border-left: 1px solid var(--color-line);
  }

  .tracker-summary__kpi-label {
    color: var(--color-copy);
    font-size: 0.75rem;
    line-height: 1rem;
  }

  // Same KPI value scale as the Cost of Life card.
  .tracker-summary__kpi-value {
    color: var(--color-ink);
    font-size: 1.4375rem;
    letter-spacing: -0.04375rem;
    line-height: 1;
    overflow-wrap: anywhere;
  }

  .tracker-summary__kpi-value.is-over {
    color: var(--color-danger-dark);
  }

  .tracker-summary__progress {
    grid-area: progress;
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .tracker-summary__actions {
    grid-area: actions;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--color-line);
  }

  .tracker-summary__action {
    font-weight: 700;
  }

  .tracker-summary__action--link {
    margin-left: auto;
  }

  // Desktop (same breakpoint as the Home grid): a single centered row.
  @media (min-width: bp.$desktop-min) {
    grid-template-areas: 'head kpis progress actions';
    grid-template-columns: auto auto minmax(10rem, 1fr) auto;
    align-items: center;
    gap: 0 var(--space-5);

    // The KPIs take the free space and sit centered in it.
    &.tracker-summary--no-progress {
      grid-template-areas: 'head kpis actions';
      grid-template-columns: auto minmax(0, 1fr) auto;

      .tracker-summary__kpis {
        justify-self: center;
      }
    }

    // The month reads as the title's subtitle.
    .tracker-summary__head {
      display: grid;
      grid-template-columns: auto auto;
      justify-content: start;
      align-content: center;
      column-gap: var(--card-header-gap);
    }

    .app-card__heading {
      display: contents;
    }

    .app-card__icon {
      grid-row: span 2;
      align-self: center;
    }

    .tracker-summary__month {
      grid-column: 2;
      padding: 0;
      background: none;
      color: var(--color-copy);
      font-size: var(--font-size-card-subtitle);
      font-weight: 400;
    }

    .tracker-summary__kpi {
      min-width: 8rem;
      padding-inline: var(--space-4);
    }

    .tracker-summary__progress {
      align-self: center;
      padding-inline: var(--space-5);
      border-left: 1px solid var(--color-line);
    }

    // Without records the status text stands alone: no empty track.
    .tracker-summary__progress--text-only {
      text-align: center;

      .financial-progress {
        display: none;
      }
    }

    .tracker-summary__actions {
      gap: 0;
      padding-top: 0;
      border-top: 0;
      border-left: 1px solid var(--color-line);
      padding-left: var(--space-3);
    }

    .tracker-summary__action--link {
      margin-left: 0;
    }

    .tracker-summary__action + .tracker-summary__action {
      margin-left: var(--space-3);
      padding-left: var(--space-4);
      border-left: 1px solid var(--color-line);
      border-radius: 0;
    }
  }
}
</style>
