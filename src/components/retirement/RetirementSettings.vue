<template>
  <div class="retirement-setup">
    <section class="retirement-setup__group" :aria-label="t('retirement.settings.title')">
      <div class="retirement-setup__scenario">
        <span class="app-body">
          {{ t('retirement.settings.accumulationScenario') }}
          <q-icon
            name="info_outline"
            tabindex="0"
            :aria-label="t('retirement.settings.accumulationHelp')"
          >
            <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">
              {{ t('retirement.settings.accumulationHelp') }}
            </q-tooltip>
          </q-icon>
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
      <AssumptionRow
        :label="t('retirement.year')"
        :help="t(`retirement.yearSource.${plan.yearSource}`)"
        :value="plan.year"
        :display="`${plan.year}`"
        :parse="yearAtLeast(plan.minimumYear)"
        :invalid-message="t('retirement.yearMinimum', { year: plan.minimumYear })"
        :min="plan.minimumYear"
        :step="1"
        inputmode="numeric"
        :restorable="plan.yearSource === 'manual'"
        :restore-label="t('retirement.useDefault')"
        @save="emit('update', { retirementYear: $event })"
        @restore="emit('reset-field', 'retirementYear')"
      />
      <div class="retirement-setup__duration">
        <span class="app-body">{{ t('retirement.duration') }}</span>
        <AppPeriodSwitch
          variant="compact"
          size="responsive"
          :model-value="state.years"
          :options="durationOptions"
          :aria-label="t('retirement.duration')"
          @update:model-value="emit('update', { years: $event })"
        />
      </div>
    </section>

    <section class="retirement-setup__group">
      <h3 class="app-row-title">
        {{ t('retirement.settings.startingPosition', { year: plan.year }) }}
      </h3>
      <AssumptionRow v-bind="amountProps(portfolioRow)" />
      <template v-if="allocation.changed">
        <AssumptionRow
          :label="t('retirement.allocation.tax')"
          :display="formatCurrency(-allocation.capitalGainsTax || 0)"
        />
        <AssumptionRow
          total
          :label="t('retirement.allocation.starting')"
          :help="compositionText(allocation.shares)"
          :display="formatCurrency(allocation.startingPortfolio)"
          action="tune"
          :action-label="t('retirement.allocation.edit')"
          @action="emit('manage-allocation')"
        />
      </template>
      <AssumptionRow v-bind="amountProps(cashRow)" />
    </section>

    <section class="retirement-setup__group">
      <h3 class="app-row-title">
        {{ t('retirement.settings.cashFlow', { year: plan.year }) }}
      </h3>
      <AssumptionRow v-bind="amountProps(costRow)" />
      <AssumptionRow
        :label="t('retirement.settings.income')"
        :help="incomeHelp"
        :display="formatCurrency(firstYear.income.total)"
        action="tune"
        :action-label="t('retirement.settings.manageIncome')"
        @action="emit('manage-income')"
      />
      <div
        class="retirement-setup__balance"
        :class="balance.surplus ? 'app-result--positive' : 'app-result--negative'"
      >
        <span class="app-row-title">
          {{ t(`retirement.settings.${balance.surplus ? 'surplus' : 'need'}`) }}
          <q-icon v-if="expensesNote" name="info_outline" tabindex="0" :aria-label="expensesNote">
            <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">
              {{ expensesNote }}
            </q-tooltip>
          </q-icon>
        </span>
        <strong
          class="app-row-value"
          :class="balance.surplus ? 'app-tone-positive' : 'app-tone-negative'"
          >{{ formatCurrency(balance.amount) }}</strong
        >
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AssumptionRow from '@/components/financial/AssumptionRow.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { RETIREMENT_DURATIONS, moneyAtLeast, yearAtLeast } from '@/domain/financial/retirement-plan'
import { currencySymbol, formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  state: { type: Object, required: true },
  // The Your Strategy scenario that projects the accumulation, saved in the Retirement scenario.
  scenarioId: { type: String, required: true },
  scenarioOptions: { type: Array, required: true },
})
const emit = defineEmits([
  'select-scenario',
  'update',
  'reset-field',
  'manage-income',
  'manage-allocation',
])
const { t } = useI18n()

const durationOptions = RETIREMENT_DURATIONS.map((years) => ({ value: years, label: `${years}y` }))
const parseMoney = moneyAtLeast(0)
const allocation = computed(() => props.plan.allocation)
function compositionText(shares) {
  if (!(allocation.value.originalPortfolio > 0)) return t('retirement.compositionEmpty')
  const share = (type) => formatPercentage(shares[type], 0)
  return t('retirement.composition', {
    stock: share('stockMarket'),
    fixed: share('fixedIncome'),
    crypto: share('crypto'),
    other: share('other'),
  })
}

// Amounts at retirement that follow the projection until the user sets them.
const portfolioRow = computed(() => {
  const { effective, linked, reference } = props.plan
  return {
    field: 'startingPortfolio',
    // With a redistribution, this is the portfolio before it; the one it leaves is shown below.
    label: t(
      allocation.value.changed ? 'retirement.allocation.original' : 'retirement.startingPortfolio',
    ),
    help: `${t('retirement.startingPortfolioHelp')} ${compositionText(allocation.value.originalShares)}`,
    value: effective.investmentPortfolio,
    linked: linked.startingPortfolio,
    reference: reference.investmentPortfolio,
  }
})
const cashRow = computed(() => {
  const { effective, linked, reference } = props.plan
  return {
    field: 'startingCash',
    label: t('retirement.startingCash'),
    help: t('retirement.startingCashHelp'),
    value: effective.cash,
    linked: linked.startingCash,
    reference: reference.cash,
  }
})
const costRow = computed(() => {
  const { effective, linked, reference, minimumAnnualCost } = props.plan
  return {
    field: 'annualCost',
    label: t('retirement.settings.costOfLife'),
    help: costHelp.value,
    value: effective.annualCost,
    linked: linked.annualCost,
    reference: reference.annualCost,
    parse: moneyAtLeast(minimumAnnualCost),
    invalidMessage:
      minimumAnnualCost > 0
        ? t('retirement.settings.costOfLifeMinimum', {
            minimum: formatCurrency(minimumAnnualCost),
          })
        : '',
  }
})
function amountProps({ field, reference, ...row }) {
  return {
    parse: parseMoney,
    ...row,
    prefix: currencySymbol.value,
    step: 1,
    display: formatCurrency(row.value),
    restorable: !row.linked,
    restoreLabel: `${t('retirement.useProjection')} · ${formatCurrency(reference)}`,
    onSave: (value) => emit('update', { [field]: value }),
    onRestore: () => emit('reset-field', field),
  }
}

const firstYear = computed(() => props.plan.result.years[0])
// The balance the engine funds: what the income leaves over, or what the wealth has to cover.
const balance = computed(() => {
  const { surplus, need } = firstYear.value.funding
  return need > 0 ? { surplus: false, amount: need } : { surplus: true, amount: surplus }
})
// A debt that ends within the year makes its expenses differ from the annual Cost of Life.
const expensesNote = computed(() => {
  const { total } = firstYear.value.expenses
  return Math.abs(total - props.plan.effective.annualCost) < 1
    ? ''
    : t('retirement.settings.expensesNote', {
        year: props.plan.year,
        amount: formatCurrency(total),
      })
})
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
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.retirement-setup {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-4);
}
.retirement-setup__group {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.retirement-setup__group + .retirement-setup__group {
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.retirement-setup__group h3 {
  margin: 0 0 var(--space-2);
}
.retirement-setup__scenario {
  display: grid;
  gap: var(--space-2);
}
.retirement-setup__duration,
.retirement-setup__balance {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--touch-target-min);
}
/* In a narrow card the options go below their label and shrink to its width. */
@media (min-width: bp.$content-compact-max + 1px) {
  .retirement-setup__duration {
    flex-wrap: wrap;
  }
  .retirement-setup__duration .app-period-switch {
    flex: 0 1 14.5rem;
    min-width: 0;
  }
  .retirement-setup__duration .app-period-switch :deep(button) {
    min-width: 0;
  }
}
.retirement-setup__balance {
  margin-top: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-button);
}
</style>
