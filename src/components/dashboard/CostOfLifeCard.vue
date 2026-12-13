<template>
  <DashboardCard
    class="cost-card"
    :title="t('dashboard.costOfLife.title')"
    icon="account_balance_wallet"
    icon-tone="blue"
  >
    <template #action>
      <AppPeriodSwitch
        v-model="period"
        class="period-switch desktop-period-switch"
        :aria-label="t('dashboard.costOfLife.period')"
        :options="periodOptions"
        variant="light"
        size="large"
      />
    </template>

    <AppPeriodSwitch
      v-model="period"
      class="period-switch body-period-switch"
      :aria-label="t('dashboard.costOfLife.period')"
      :options="periodOptions"
      variant="light"
      size="large"
    />

    <div class="cost-equation">
      <button type="button" class="equation-kpi income" @click="emit('open-income')">
        <svg class="equation-icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <strong>{{ money(values.income) }}</strong>
        <span>{{ t('dashboard.costOfLife.income') }}</span>
      </button>

      <button type="button" class="equation-kpi costs" @click="emit('open-expenses')">
        <svg class="equation-icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M2 9h20M5 15h5" />
        </svg>
        <strong>{{ money(values.cost) }}</strong>
        <span>{{ t('dashboard.costOfLife.lifeCosts') }}</span>
      </button>

      <div class="equation-kpi available">
        <svg class="equation-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 9c2-5 12-5 14 0l3 1v6h-3l-1 4h-3v-3H9v3H6l-1-4H2v-5zM10 7h5" />
        </svg>
        <strong :class="{ 'app-tone-negative': values.savingsCapacity < 0 }">
          {{ money(values.savingsCapacity) }}
        </strong>
        <span>{{ t('dashboard.costOfLife.savingsCapacity') }}</span>
      </div>
    </div>

    <div class="cash-flow-composition">
      <div class="cash-flow-bar" role="img" :aria-label="`${spentLabel}. ${savingsLabel}`">
        <i class="cash-flow-bar__cost" :style="{ width: `${barCostPercentage}%` }" />
        <i class="cash-flow-bar__savings" :style="{ width: `${barSavingsPercentage}%` }" />
      </div>
      <div class="cash-flow-legend">
        <span>{{ spentLabel }}</span>
        <span>{{ savingsLabel }}</span>
      </div>
    </div>
  </DashboardCard>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import DashboardCard from './DashboardCard.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({ data: { type: Object, required: true } })
const emit = defineEmits(['open-expenses', 'open-income'])
const { t, locale } = useI18n()
const $q = useQuasar()
const period = ref($q.screen.lt.md ? 'monthly' : 'annual')
const periodOptions = computed(() => [
  { value: 'annual', label: t('dashboard.costOfLife.annual') },
  { value: 'monthly', label: t('dashboard.costOfLife.monthly') },
])

const values = computed(() =>
  period.value === 'monthly'
    ? {
        income: props.data.monthlyIncome,
        cost: props.data.monthlyCost,
        savingsCapacity: props.data.monthlySavingsCapacity,
      }
    : {
        income: props.data.income,
        cost: props.data.annualCost,
        savingsCapacity: props.data.savingsCapacity,
      },
)
// A null ratio is "not calculable" (unknown or zero income), never 0 %: it shows "—" and no bar.
const costPercentage = computed(() => props.data.costRatio ?? null)
const savingsPercentage = computed(() => props.data.savingsRate ?? null)
const barCostPercentage = computed(() =>
  costPercentage.value == null ? 0 : Math.min(100, Math.max(0, costPercentage.value)),
)
const barSavingsPercentage = computed(() =>
  savingsPercentage.value == null ? 0 : Math.min(100, Math.max(0, savingsPercentage.value)),
)
const spentLabel = computed(() =>
  t('dashboard.costOfLife.spent', { percentage: formatPercentage(costPercentage.value) }),
)
const savingsLabel = computed(() =>
  t('dashboard.costOfLife.savingsRateValue', {
    percentage: formatPercentage(savingsPercentage.value),
  }),
)

function money(value) {
  return value == null ? '—' : formatCurrency(value)
}

function formatPercentage(value) {
  if (value == null) return '—'
  return new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value)
}
</script>

<style lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.cost-card {
  position: relative;

  .period-switch {
    position: static;
    width: 100%;
    margin: 0 0 var(--space-4);
  }

  .desktop-period-switch {
    display: none;
  }

  .cost-equation {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: stretch;
  }

  .equation-kpi {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    min-height: 0;
    padding: 0 var(--space-1);
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--color-ink);
    text-align: center;
  }

  .equation-kpi + .equation-kpi {
    border-left: 1px solid var(--color-line);
  }

  button.equation-kpi {
    cursor: pointer;
  }

  button.equation-kpi:focus-visible {
    @include focus-ring;
  }

  .equation-icon {
    flex: 0 0 1.5rem;
    width: 1.5rem;
    height: 1.5rem;
    margin-bottom: var(--space-2);
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 1.8;
  }

  .income .equation-icon {
    color: var(--color-success);
  }

  .costs .equation-icon {
    color: var(--color-danger);
  }

  .available .equation-icon {
    color: var(--color-primary);
  }

  .equation-kpi strong {
    max-width: 100%;
    color: var(--color-ink);
    font-size: 1.4375rem;
    line-height: 1;
    letter-spacing: -0.04375rem;
    overflow-wrap: anywhere;
  }

  .equation-kpi strong.app-tone-negative {
    color: var(--color-danger-dark);
  }

  .equation-kpi span {
    max-width: 8rem;
    min-height: 2rem;
    margin-top: var(--space-1);
    color: var(--color-copy);
    font-size: 0.75rem;
    line-height: 1rem;
  }

  .cash-flow-composition {
    margin-top: var(--space-3);
  }

  .cash-flow-bar {
    display: flex;
    height: 0.625rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--color-surface-muted);
  }

  .cash-flow-bar i {
    display: block;
    min-width: 0;
  }

  .cash-flow-bar__cost {
    flex: 0 0 auto;
    background: var(--color-danger);
  }

  .cash-flow-bar__savings {
    flex: 0 0 auto;
    border-left: 2px solid var(--color-surface);
    background: var(--color-primary);
  }

  .cash-flow-legend {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
    margin-top: var(--space-2);
    font-size: var(--font-size-caption);
  }

  .cash-flow-legend span:first-child {
    color: var(--color-danger-dark);
  }

  .cash-flow-legend span:last-child {
    color: var(--color-primary-dark);
    text-align: right;
  }

  @media (min-width: bp.$desktop-min) {
    display: flex;
    flex-direction: column;

    .desktop-period-switch {
      display: flex;
      width: auto;
      margin: 0;
    }

    .body-period-switch {
      display: none;
    }
  }

  @media (max-width: bp.$xs-max) {
    .app-card__header {
      margin-bottom: var(--space-4);
    }

    .desktop-period-switch {
      display: none;
    }

    .body-period-switch {
      display: flex;
    }

    .equation-kpi {
      padding-inline: var(--space-1);
    }
  }
}
</style>
