<template>
  <div class="retirement-settings">
    <div class="retirement-field">
      <span class="app-body retirement-field__label">
        {{ t('retirement.settings.accumulationScenario') }}
        <q-icon name="info_outline" size="xs" aria-hidden="true" />
        <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
          {{ t('retirement.settings.accumulationHelp') }}
        </q-tooltip>
      </span>
      <q-select
        :model-value="scenarioId"
        :options="scenarioOptions"
        emit-value
        map-options
        outlined
        dense
        options-dense
        :aria-label="t('retirement.settings.accumulationScenario')"
        @update:model-value="emit('select-scenario', $event)"
      />
    </div>

    <div class="retirement-side__divider" />

    <div class="retirement-side__heading">
      <h3 class="app-section-label">{{ t('retirement.parameters') }}</h3>
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        icon="restart_alt"
        :label="t('retirement.reset')"
        @click="emit('reset-all')"
      />
    </div>

    <div class="retirement-row">
      <span class="app-body">{{ t('retirement.year') }}</span>
      <span class="retirement-row__value">
        <InlineValueEdit
          :value="plan.year"
          :label="t('retirement.year')"
          :parse="parseYear"
          :step="1"
          inputmode="numeric"
          @save="emit('update', { retirementYear: $event })"
        >
          <strong class="app-row-title">{{ plan.year }}</strong>
          <q-icon name="edit" aria-hidden="true" />
          <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
            {{ t(`retirement.yearSource.${plan.yearSource}`) }}
          </q-tooltip>
        </InlineValueEdit>
        <q-btn
          v-if="plan.yearSource === 'manual'"
          flat
          round
          dense
          size="sm"
          icon="link"
          :aria-label="t('retirement.useDefault')"
          @click="emit('reset-field', 'retirementYear')"
        >
          <q-tooltip>{{ t('retirement.useDefault') }}</q-tooltip>
        </q-btn>
      </span>
    </div>

    <div class="retirement-row">
      <span class="app-body">{{ t('retirement.duration') }}</span>
      <AppPeriodSwitch
        variant="compact"
        :model-value="state.years"
        :options="durationOptions"
        :aria-label="t('retirement.duration')"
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
          :aria-label="t('retirement.useProjection')"
          @click="emit('reset-field', row.field)"
        >
          <q-tooltip>
            {{ t('retirement.useProjection') }} ·
            {{ formatCurrency(row.reference) }}
          </q-tooltip>
        </q-btn>
      </span>
    </div>

    <div class="retirement-side__divider" />

    <div class="retirement-field">
      <span class="app-body retirement-field__label">
        {{ t('retirement.strategy') }}
        <q-icon name="info_outline" size="xs" aria-hidden="true" />
        <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
          {{ t(`retirement.strategyHelp.${state.strategy}`) }}
        </q-tooltip>
      </span>
      <AppPeriodSwitch
        class="retirement-field__switch"
        variant="compact"
        :model-value="state.strategy"
        :options="strategyOptions"
        :aria-label="t('retirement.strategy')"
        @update:model-value="emit('update', { strategy: $event })"
      />
    </div>

    <div class="retirement-row">
      <span class="app-body">
        {{ t(state.strategy === 'fixed' ? 'retirement.rateInitial' : 'retirement.rateAnnual') }}
      </span>
      <InlineValueEdit
        :value="state.ratePercent"
        :label="t('retirement.rateLabel')"
        :parse="parseRate"
        :min="MIN_WITHDRAWAL_RATE_PERCENT"
        :max="MAX_WITHDRAWAL_RATE_PERCENT"
        :step="WITHDRAWAL_RATE_STEP"
        suffix="%"
        :invalid-message="t('retirement.rateInvalid')"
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
          {{ t(`retirement.warnings.${warning}`) }}
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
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
  // The Your Strategy scenario that projects the accumulation, chosen only on this page.
  scenarioId: { type: String, required: true },
  scenarioOptions: { type: Array, required: true },
})
const emit = defineEmits(['select-scenario', 'update', 'reset-field', 'reset-all'])
const { t } = useI18n()

const showWarnings = ref(false)
const durationOptions = RETIREMENT_DURATIONS.map((years) => ({
  value: years,
  label: `${years}y`,
}))
const strategyOptions = computed(() => [
  { value: 'fixed', label: t('retirement.strategyFixed') },
  { value: 'percentage', label: t('retirement.strategyPercentage') },
])

// Amounts that follow the projection until the user sets them: one row each.
const moneyRows = computed(() => {
  const { plan } = props
  return [
    {
      field: 'startingPortfolio',
      label: t('retirement.startingPortfolio'),
      value: plan.effective.startingPortfolio,
      linked: plan.linked.startingPortfolio,
      reference: plan.reference.startingPortfolio,
      hint: compositionText.value,
    },
    {
      field: 'annualCost',
      label: t('retirement.annualCost'),
      value: plan.effective.annualCost,
      linked: plan.linked.annualCost,
      reference: plan.reference.annualCost,
      hint: t('retirement.annualCostHelp'),
    },
    {
      field: 'otherIncome',
      label: t('retirement.otherIncome'),
      value: props.state.otherIncome,
      linked: null,
      hint: t('retirement.otherIncomeHelp'),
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
  if (!(total > 0)) return t('retirement.compositionEmpty')
  const share = (value) => formatPercentage((value / total) * 100, 0)
  const investments = balances.stockMarket + balances.fixedIncome + balances.crypto + balances.other
  return t('retirement.composition', {
    cash: share(balances.cash),
    investments: share(investments),
    realEstate: share(balances.realEstate),
  })
})

const warningsTitle = computed(() =>
  warnings.value.map((id) => t(`retirement.warningTitles.${id}`)).join(' · '),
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
</script>

<style scoped lang="scss">
.retirement-settings {
  display: grid;
  align-content: start;
  gap: var(--space-4);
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
</style>
