<template>
  <div class="retirement-panel">
    <div class="retirement-main">
      <div class="result-breakdown four-values retirement-results">
        <span>
          <small class="app-caption">{{ t('whatIf.strategy.retirement.kpi.yearsFunded') }}</small>
          <strong class="app-row-value">
            {{
              t('whatIf.strategy.retirement.kpi.yearsFundedValue', {
                funded: summary.yearsFullyFunded,
                total: summary.totalYears,
              })
            }}
          </strong>
        </span>
        <span class="projected-value-kpi">
          <small class="app-caption">{{ t('whatIf.strategy.retirement.kpi.initialIncome') }}</small>
          <strong class="app-row-value">{{
            formatCurrency(summary.initialAvailableIncome)
          }}</strong>
          <small class="app-caption">{{ coverageText(summary.initialCoverage) }}</small>
        </span>
        <span>
          <small class="app-caption">{{ t('whatIf.strategy.retirement.kpi.firstGap') }}</small>
          <strong class="app-row-value">{{ firstGapText }}</strong>
          <small v-if="summary.firstGapYear != null" class="app-caption">{{ finalGapText }}</small>
        </span>
        <span>
          <small class="app-caption">{{ t('whatIf.strategy.retirement.kpi.closing') }}</small>
          <strong class="app-row-value">{{ formatCurrency(summary.closingPortfolio) }}</strong>
          <small v-if="summary.portfolioDepletedYear != null" class="app-caption">{{
            closingNote
          }}</small>
        </span>
      </div>

      <div class="retirement-chart">
        <AppPeriodSwitch
          v-model="chartView"
          class="retirement-chart__switch"
          variant="compact"
          :options="chartViewOptions"
          :aria-label="t('whatIf.strategy.retirement.chart.view.label')"
        />
        <StrategyRetirementChart
          :rows="plan.result.years"
          :start-year="plan.year"
          :view="chartView"
          :aria-label="chartAria"
        />
      </div>
    </div>

    <aside class="retirement-side" :aria-label="t('whatIf.strategy.retirement.parameters')">
      <div class="retirement-side__heading">
        <h3 class="app-section-label">{{ t('whatIf.strategy.retirement.parameters') }}</h3>
        <q-btn
          flat
          dense
          no-caps
          color="primary"
          icon="restart_alt"
          :label="t('whatIf.strategy.retirement.reset')"
          @click="emit('reset-all')"
        />
      </div>

      <div class="retirement-row">
        <span class="app-body">{{ t('whatIf.strategy.retirement.year') }}</span>
        <span class="retirement-row__value">
          <InlineValueEdit
            :value="plan.year"
            :label="t('whatIf.strategy.retirement.year')"
            :parse="parseYear"
            :step="1"
            inputmode="numeric"
            @save="emit('update', { retirementYear: $event })"
          >
            <strong class="app-row-title">{{ plan.year }}</strong>
            <q-icon name="edit" aria-hidden="true" />
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
              {{ t(`whatIf.strategy.retirement.yearSource.${plan.yearSource}`) }}
            </q-tooltip>
          </InlineValueEdit>
          <q-btn
            v-if="plan.yearSource === 'manual'"
            flat
            round
            dense
            size="sm"
            icon="link"
            :aria-label="t('whatIf.strategy.retirement.useDefault')"
            @click="emit('reset-field', 'retirementYear')"
          >
            <q-tooltip>{{ t('whatIf.strategy.retirement.useDefault') }}</q-tooltip>
          </q-btn>
        </span>
      </div>

      <div class="retirement-row">
        <span class="app-body">{{ t('whatIf.strategy.retirement.duration') }}</span>
        <AppPeriodSwitch
          variant="compact"
          :model-value="state.years"
          :options="durationOptions"
          :aria-label="t('whatIf.strategy.retirement.duration')"
          @update:model-value="emit('update', { years: $event })"
        />
      </div>

      <div v-for="row in moneyRows" :key="row.field" class="retirement-row">
        <span class="app-body">{{ row.label }}</span>
        <span class="retirement-row__value">
          <InlineValueEdit
            :value="row.value"
            :label="row.label"
            :prefix="currencySymbol"
            :step="1"
            @save="emit('update', { [row.field]: $event })"
          >
            <strong class="app-row-title">{{ formatCurrency(row.value) }}</strong>
            <q-icon :name="row.linked ? 'link' : 'edit'" aria-hidden="true" />
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
              {{ row.hint }}
            </q-tooltip>
          </InlineValueEdit>
          <q-btn
            v-if="row.linked === false"
            flat
            round
            dense
            size="sm"
            icon="link"
            :aria-label="t('whatIf.strategy.retirement.useProjection')"
            @click="emit('reset-field', row.field)"
          >
            <q-tooltip>
              {{ t('whatIf.strategy.retirement.useProjection') }} ·
              {{ formatCurrency(row.reference) }}
            </q-tooltip>
          </q-btn>
        </span>
      </div>

      <div class="retirement-side__divider" />

      <div class="retirement-field">
        <span class="app-body retirement-field__label">
          {{ t('whatIf.strategy.retirement.strategy') }}
          <q-icon name="info_outline" size="xs" aria-hidden="true" />
          <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
            {{ t(`whatIf.strategy.retirement.strategyHelp.${state.strategy}`) }}
          </q-tooltip>
        </span>
        <AppPeriodSwitch
          class="retirement-field__switch"
          variant="compact"
          :model-value="state.strategy"
          :options="strategyOptions"
          :aria-label="t('whatIf.strategy.retirement.strategy')"
          @update:model-value="emit('update', { strategy: $event })"
        />
      </div>

      <div class="retirement-row">
        <span class="app-body">
          {{
            t(
              state.strategy === 'fixed'
                ? 'whatIf.strategy.retirement.rateInitial'
                : 'whatIf.strategy.retirement.rateAnnual',
            )
          }}
        </span>
        <InlineValueEdit
          :value="state.ratePercent"
          :label="t('whatIf.strategy.retirement.rateLabel')"
          :parse="parseRate"
          :min="MIN_WITHDRAWAL_RATE_PERCENT"
          :max="MAX_WITHDRAWAL_RATE_PERCENT"
          :step="WITHDRAWAL_RATE_STEP"
          suffix="%"
          :invalid-message="t('whatIf.strategy.retirement.rateInvalid')"
          @save="emit('update', { ratePercent: $event })"
        >
          <strong class="app-row-title">{{ formatPercentage(state.ratePercent, 2) }}</strong>
          <q-icon name="edit" aria-hidden="true" />
        </InlineValueEdit>
      </div>

      <template v-if="warnings.length">
        <button
          type="button"
          class="retirement-warnings projection-warning"
          :aria-expanded="showWarnings"
          @click="showWarnings = !showWarnings"
        >
          <q-icon name="info" size="sm" aria-hidden="true" />
          <span class="app-body">{{ warningsTitle }}</span>
          <q-icon :name="showWarnings ? 'expand_less' : 'chevron_right'" aria-hidden="true" />
        </button>
        <ul v-if="showWarnings" class="retirement-warnings__list app-caption">
          <li v-for="warning in warnings" :key="warning">
            {{ t(`whatIf.strategy.retirement.warnings.${warning}`) }}
          </li>
        </ul>
      </template>
    </aside>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import StrategyRetirementChart from '@/components/what-if/StrategyRetirementChart.vue'
import {
  MAX_WITHDRAWAL_RATE_PERCENT,
  MIN_WITHDRAWAL_RATE_PERCENT,
  RETIREMENT_DURATIONS,
  WITHDRAWAL_RATE_STEP,
} from '@/domain/financial/retirement-plan'
import { currencySymbol, formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  state: { type: Object, required: true },
})
const emit = defineEmits(['update', 'reset-field', 'reset-all'])
const { t } = useI18n()

const showWarnings = ref(false)
// Only changes what is drawn: the projection and the Monte Carlo do not depend on it.
const chartView = ref('income')
const chartViewOptions = computed(() => [
  { value: 'income', label: t('whatIf.strategy.retirement.chart.view.income') },
  { value: 'coverage', label: t('whatIf.strategy.retirement.chart.view.coverage') },
  { value: 'portfolio', label: t('whatIf.strategy.retirement.chart.view.portfolio') },
])
const summary = computed(() => props.plan.result.summary)
const durationOptions = RETIREMENT_DURATIONS.map((years) => ({
  value: years,
  label: `${years}y`,
}))
const strategyOptions = computed(() => [
  { value: 'fixed', label: t('whatIf.strategy.retirement.strategyFixed') },
  { value: 'percentage', label: t('whatIf.strategy.retirement.strategyPercentage') },
])

// Amounts that follow the projection until the user sets them: one row each.
const moneyRows = computed(() => {
  const { plan } = props
  return [
    {
      field: 'startingPortfolio',
      label: t('whatIf.strategy.retirement.startingPortfolio'),
      value: plan.effective.startingPortfolio,
      linked: plan.linked.startingPortfolio,
      reference: plan.reference.startingPortfolio,
      hint: compositionText.value,
    },
    {
      field: 'annualCost',
      label: t('whatIf.strategy.retirement.annualCost'),
      value: plan.effective.annualCost,
      linked: plan.linked.annualCost,
      reference: plan.reference.annualCost,
      hint: t('whatIf.strategy.retirement.annualCostHelp'),
    },
    {
      field: 'otherIncome',
      label: t('whatIf.strategy.retirement.otherIncome'),
      value: props.state.otherIncome,
      linked: null,
      hint: t('whatIf.strategy.retirement.otherIncomeHelp'),
    },
  ]
})

function parseYear(raw) {
  return raw === '' || raw === null || !Number.isInteger(Number(raw)) ? null : Number(raw)
}
function parseRate(raw) {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  return value >= MIN_WITHDRAWAL_RATE_PERCENT && value <= MAX_WITHDRAWAL_RATE_PERCENT ? value : null
}

// Cash, investments and real estate shares of the starting portfolio, as it is invested.
const compositionText = computed(() => {
  const { balances } = props.plan.composition
  const total = Object.values(balances).reduce((sum, value) => sum + value, 0)
  if (!(total > 0)) return t('whatIf.strategy.retirement.compositionEmpty')
  const share = (value) => formatPercentage((value / total) * 100, 0)
  const investments = balances.stockMarket + balances.fixedIncome + balances.crypto + balances.other
  return t('whatIf.strategy.retirement.composition', {
    cash: share(balances.cash),
    investments: share(investments),
    realEstate: share(balances.realEstate),
  })
})

const warningsTitle = computed(() =>
  warnings.value.map((id) => t(`whatIf.strategy.retirement.warningTitles.${id}`)).join(' · '),
)
const warnings = computed(() => {
  const { debtPending, realEstate, highCash, zeroPortfolio, zeroCost } = props.plan.warnings
  return [
    debtPending && 'debtPending',
    realEstate && 'realEstate',
    highCash && 'highCash',
    zeroPortfolio && 'zeroPortfolio',
    zeroCost && 'zeroCost',
  ].filter(Boolean)
})

function coverageText(coverage) {
  return coverage == null
    ? t('whatIf.strategy.retirement.kpi.coverageNotApplicable')
    : t('whatIf.strategy.retirement.kpi.coverage', { value: formatPercentage(coverage * 100, 0) })
}
const firstGapText = computed(() =>
  summary.value.firstGapYear == null
    ? t('whatIf.strategy.retirement.kpi.noGap')
    : `${props.plan.year + summary.value.firstGapYear - 1}`,
)
const finalGapText = computed(() => {
  const { finalShortfall, finalSurplus } = summary.value
  if (finalShortfall > 0) {
    return t('whatIf.strategy.retirement.kpi.finalShortfall', {
      value: formatCurrency(finalShortfall),
    })
  }
  return t('whatIf.strategy.retirement.kpi.finalSurplus', { value: formatCurrency(finalSurplus) })
})
const closingNote = computed(() =>
  summary.value.portfolioDepletedYear == null
    ? coverageText(summary.value.finalCoverage)
    : t('whatIf.strategy.retirement.kpi.depleted', {
        year: props.plan.year + summary.value.portfolioDepletedYear - 1,
      }),
)
const chartAria = computed(() =>
  t('whatIf.strategy.retirement.chart.ariaSummary', {
    start: props.plan.year,
    years: props.plan.result.inputs.years,
    funded: summary.value.yearsFullyFunded,
  }),
)
</script>
<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.retirement-panel {
  margin-top: var(--space-4);
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem);
  gap: var(--space-6);
}
.retirement-main {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--space-3);
  min-width: 0;
}
// The figures lead the view: no divider or gap above them.
.retirement-results {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}
.retirement-chart {
  position: relative;
  display: grid;
}
.retirement-chart__switch {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
}
.retirement-side {
  display: grid;
  align-content: start;
  gap: var(--space-4);
  padding-left: var(--space-6);
  border-left: 1px solid var(--color-line);
}
.retirement-side__heading,
.retirement-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.retirement-side__heading h3 {
  margin: 0;
}
.retirement-row :deep(.inline-value-trigger) {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.retirement-row__value {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.retirement-side__divider {
  border-top: 1px solid var(--color-line);
}
.retirement-field {
  display: grid;
  gap: var(--space-2);
}
.retirement-field__label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.retirement-field__switch {
  width: 100%;
}
.retirement-warnings {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-3);
  border: 0;
  border-radius: var(--radius-sm);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.retirement-warnings > span {
  flex: 1;
}
.retirement-warnings__list {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding-left: var(--space-4);
}

@media (max-width: bp.$desktop-min - 1px) {
  // Narrow cards: the switch sits above the chart instead of over its legend.
  .retirement-chart {
    grid-auto-flow: row;
    gap: var(--space-2);
  }
  .retirement-chart__switch {
    position: static;
    justify-self: end;
  }
  .retirement-panel {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
  }
  .retirement-side {
    padding-left: 0;
    border-left: 0;
  }
}
</style>
