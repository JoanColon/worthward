<template>
  <div class="retirement-settings">
    <section class="retirement-group" :aria-label="t('retirement.settings.title')">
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
        <span class="retirement-row__label">
          <span class="app-body">{{ row.label }}</span>
          <small
            class="app-caption"
            :title="t('retirement.startingValueHelp', { year: plan.year })"
            >{{ t('retirement.startingValueCaption', { year: plan.year }) }}</small
          >
        </span>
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
            v-if="!row.linked"
            flat
            round
            dense
            size="sm"
            icon="link"
            :aria-label="t('retirement.useProjection')"
            @click="emit('reset-field', row.field)"
          >
            <q-tooltip>
              {{ t('retirement.useProjection') }} · {{ formatCurrency(row.reference) }}
            </q-tooltip>
          </q-btn>
        </span>
      </div>

      <div class="retirement-row">
        <span class="retirement-row__label">
          <span class="app-body">{{ t('retirement.settings.costOfLife') }}</span>
          <small class="app-caption">{{
            t('retirement.startingValueCaption', { year: plan.year })
          }}</small>
        </span>
        <span class="retirement-row__value">
          <InlineValueEdit
            :value="plan.effective.annualCost"
            :label="t('retirement.settings.costOfLife')"
            :prefix="currencySymbol"
            :step="1"
            @save="emit('update', { annualCost: $event })"
          >
            <strong class="app-row-title">{{ formatCurrency(plan.effective.annualCost) }}</strong>
            <q-icon :name="plan.linked.annualCost ? 'link' : 'edit'" aria-hidden="true" />
            <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">
              {{ costHelp }}
            </q-tooltip>
          </InlineValueEdit>
          <q-btn
            v-if="!plan.linked.annualCost"
            flat
            round
            dense
            size="sm"
            icon="link"
            :aria-label="t('retirement.useProjection')"
            @click="emit('reset-field', 'annualCost')"
          >
            <q-tooltip>
              {{ t('retirement.useProjection') }} · {{ formatCurrency(plan.reference.annualCost) }}
            </q-tooltip>
          </q-btn>
        </span>
      </div>

      <div class="retirement-row">
        <span class="retirement-row__label">
          <span class="app-body">{{ t('retirement.settings.income') }}</span>
          <small class="app-caption">{{
            t('retirement.startingValueCaption', { year: plan.year })
          }}</small>
        </span>
        <span class="retirement-row__value">
          <strong class="app-row-title">{{ formatCurrency(firstYear.income.total) }}</strong>
          <q-icon name="info_outline" size="xs" tabindex="0" :aria-label="incomeHelp">
            <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">
              {{ incomeHelp }}
            </q-tooltip>
          </q-icon>
          <q-btn
            flat
            round
            dense
            size="sm"
            icon="tune"
            :aria-label="t('retirement.settings.manageIncome')"
            @click="emit('manage-income')"
          >
            <q-tooltip>{{ t('retirement.settings.manageIncome') }}</q-tooltip>
          </q-btn>
        </span>
      </div>

      <div class="retirement-divider" />

      <div class="retirement-field">
        <span class="retirement-row">
          <span class="app-body retirement-field__label">
            {{ t('retirement.targetRate.label') }}
            <q-icon name="info_outline" size="xs" aria-hidden="true" />
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
              {{ t('retirement.targetRate.help') }}
            </q-tooltip>
          </span>
          <span class="retirement-row__value">
            <strong class="app-row-title">{{ targetRateText }}</strong>
            <q-btn
              v-if="state.targetWithdrawalRatePercent !== defaults.targetWithdrawalRatePercent"
              flat
              round
              dense
              size="sm"
              icon="link"
              :aria-label="t('retirement.targetRate.useDefault')"
              @click="emit('reset-field', 'targetWithdrawalRatePercent')"
            >
              <q-tooltip>{{ t('retirement.targetRate.useDefault') }}</q-tooltip>
            </q-btn>
          </span>
        </span>
        <q-slider
          :model-value="state.targetWithdrawalRatePercent"
          :min="rateRange.min"
          :max="rateRange.max"
          :step="rateRange.step"
          color="primary"
          :aria-label="t('retirement.targetRate.label')"
          @update:model-value="emit('update', { targetWithdrawalRatePercent: $event })"
        />
      </div>
    </section>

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
  DEFAULT_RETIREMENT_STATE,
  RETIREMENT_DURATIONS,
  TARGET_WITHDRAWAL_RATE_RANGE,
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
const emit = defineEmits(['select-scenario', 'update', 'reset-field', 'manage-income'])
const { t } = useI18n()

const showWarnings = ref(false)
const defaults = DEFAULT_RETIREMENT_STATE
const rateRange = TARGET_WITHDRAWAL_RATE_RANGE
const targetRateText = computed(() =>
  props.state.targetWithdrawalRatePercent === 0
    ? `${formatPercentage(0, 2)} · ${t('retirement.targetRate.zero')}`
    : formatPercentage(props.state.targetWithdrawalRatePercent, 2),
)
const durationOptions = RETIREMENT_DURATIONS.map((years) => ({ value: years, label: `${years}y` }))
const compositionText = computed(() => {
  const { balances } = props.plan.composition
  const total = Object.values(balances).reduce((sum, value) => sum + value, 0)
  if (!(total > 0)) return t('retirement.compositionEmpty')
  const share = (type) => formatPercentage((balances[type] / total) * 100, 0)
  return t('retirement.composition', {
    stock: share('stockMarket'),
    fixed: share('fixedIncome'),
    crypto: share('crypto'),
    other: share('other'),
  })
})

// Amounts at retirement that follow the projection until the user sets them: one row each.
const moneyRows = computed(() => {
  const { plan } = props
  return [
    {
      field: 'startingPortfolio',
      label: t('retirement.startingPortfolio'),
      value: plan.effective.investmentPortfolio,
      linked: plan.linked.startingPortfolio,
      reference: plan.reference.investmentPortfolio,
      hint: `${t('retirement.startingPortfolioHelp')} ${compositionText.value}`,
    },
    {
      field: 'startingCash',
      label: t('retirement.startingCash'),
      value: plan.effective.cash,
      linked: plan.linked.startingCash,
      reference: plan.reference.cash,
      hint: t('retirement.startingCashHelp'),
    },
  ]
})

const firstYear = computed(() => props.plan.result.years[0])
const costHelp = computed(() => {
  const { today, effective, year } = props.plan
  const base = t('retirement.settings.costOfLifeHelp', {
    year,
    today: formatCurrency(today.annualCost),
    inflated: formatCurrency(today.inflatedAnnualCost),
    inflation: formatPercentage(effective.inflationPercent, 1),
  })
  if (today.repaidDebtPayments < 1) return base
  return (
    base +
    t('retirement.settings.costOfLifeRepaidHelp', {
      adjusted: formatCurrency(effective.annualCost),
      repaid: formatCurrency(today.repaidDebtPayments),
    })
  )
})
const incomeHelp = computed(() =>
  t('retirement.settings.incomeHelp', {
    year: props.plan.year,
    today: formatCurrency(props.plan.today.income),
    adjusted: formatCurrency(firstYear.value.income.total),
  }),
)

function parseYear(raw) {
  return raw === '' || raw === null || !Number.isInteger(Number(raw)) ? null : Number(raw)
}

const warnings = computed(() =>
  Object.entries(props.plan.warnings)
    .filter(([, active]) => active === true)
    .map(([id]) => id),
)
const warningsTitle = computed(() =>
  warnings.value.map((id) => t(`retirement.warningTitles.${id}`)).join(' · '),
)
</script>

<style scoped lang="scss">
.retirement-settings {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: var(--space-4);
}
/* The warnings sit at the bottom of the card, which is as tall as the projection beside it. */
.retirement-warnings {
  margin-top: auto;
}
.retirement-group {
  display: grid;
  gap: var(--space-4);
}
.retirement-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.retirement-row :deep(.inline-value-trigger) {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.retirement-row__label {
  display: grid;
}
.retirement-row__value {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.retirement-divider {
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
