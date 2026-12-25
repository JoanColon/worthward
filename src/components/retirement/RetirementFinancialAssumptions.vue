<template>
  <section
    class="financial-assumptions"
    :aria-label="t('retirement.settings.financialAssumptions')"
  >
    <div class="financial-assumptions__heading">
      <h3 class="app-section-label">{{ t('retirement.settings.financialAssumptions') }}</h3>
      <p class="app-caption">{{ t('retirement.settings.financialAssumptionsHelp') }}</p>
    </div>

    <dl>
      <div>
        <dt class="app-body">{{ t('whatIf.strategy.inflation') }}</dt>
        <dd class="app-row-title">{{ percent(scenario.inflationAnnualPercent) }}</dd>
      </div>
      <div>
        <dt class="app-body">{{ t('whatIf.strategy.cashReturn') }}</dt>
        <dd class="app-row-title">{{ percent(cashAnnualReturnPercent) }}</dd>
      </div>
      <div>
        <dt class="app-body">{{ t('retirement.settings.savingsAllocation') }}</dt>
        <dd class="app-row-title">{{ allocationText }}</dd>
      </div>
      <div>
        <dt class="app-body">{{ t('retirement.settings.debtPayments') }}</dt>
        <dd class="app-row-title">
          {{ t(`whatIf.strategy.freedDebtPayments.${scenario.freedDebtPayments}.label`) }}
        </dd>
      </div>
    </dl>

    <table class="financial-assumptions__mix">
      <caption class="app-section-label">
        {{
          t('retirement.settings.investmentMix')
        }}
      </caption>
      <thead>
        <tr class="app-caption">
          <th scope="col">{{ t('whatIf.strategy.investmentMix') }}</th>
          <th scope="col">{{ t('retirement.settings.investmentReturns') }}</th>
          <th scope="col">{{ t('retirement.settings.investmentVolatility') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="entry in mixEntries" :key="entry.id">
          <th scope="row" class="app-body">
            {{ entry.label }} <span class="app-caption">{{ entry.share }}%</span>
          </th>
          <td class="app-row-title">{{ percent(entry.returnPercent) }}</td>
          <td class="app-row-title">{{ percent(entry.volatilityPercent) }}</td>
        </tr>
      </tbody>
    </table>

    <router-link class="text-link" :to="strategyRoute">
      <q-icon name="edit" /> {{ t('retirement.settings.editInStrategy') }}
    </router-link>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  investmentTypeDefinitions,
  usesModelReturn,
} from '../../../functions/shared/plan/what-if.js'

const props = defineProps({
  // The Your Strategy scenario the retirement is projected from. Read only.
  scenario: { type: Object, required: true },
  // `buildStrategySimulation()` result of that scenario.
  strategySimulation: { type: Object, required: true },
  strategyRoute: { type: Object, required: true },
})
const { t } = useI18n()

const percent = (value) => `${Number(value).toFixed(1)}%`
const cashAnnualReturnPercent = computed(
  () => props.strategySimulation.input.scenario.cashAnnualReturnPercent,
)
const allocationText = computed(() => {
  const { cash, invest, debt } = props.strategySimulation.allocation
  const parts = [
    `${t('whatIf.cash.title')} ${cash}%`,
    `${t('whatIf.strategy.investments')} ${invest}%`,
  ]
  if (debt > 0) parts.push(`${t('whatIf.debt.title')} ${debt}%`)
  return parts.join(' · ')
})
const mixEntries = computed(() =>
  investmentTypeDefinitions
    .filter(({ id }) => props.scenario.investmentMix[id])
    .map(({ id, returnPercent, volatilityPercent }) => {
      const modelReturn =
        id === 'realEstate' ? props.strategySimulation.realEstateModelReturnPercent : null
      const useModel = modelReturn != null && usesModelReturn(props.scenario, id)
      return {
        id,
        label: t(`plan.investments.${id}`),
        share: props.scenario.investmentMix[id],
        returnPercent: useModel
          ? modelReturn
          : (props.scenario.investmentReturns?.[id] ?? returnPercent),
        volatilityPercent: props.scenario.investmentVolatilities?.[id] ?? volatilityPercent,
      }
    }),
)
</script>

<style scoped lang="scss">
.financial-assumptions {
  display: grid;
  align-content: start;
  gap: var(--space-3);
}
.financial-assumptions h3,
.financial-assumptions p {
  margin: 0;
}
.financial-assumptions dl {
  display: grid;
  gap: var(--space-2);
  margin: 0;
}
.financial-assumptions dl > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
}
.financial-assumptions dt,
.financial-assumptions dd {
  margin: 0;
}
.financial-assumptions__mix {
  width: 100%;
  border-collapse: collapse;
  text-align: right;
}
.financial-assumptions__mix caption {
  padding-bottom: var(--space-2);
  text-align: left;
}
.financial-assumptions__mix th:first-child {
  text-align: left;
  font-weight: inherit;
}
.financial-assumptions__mix :is(th, td) {
  padding: var(--space-1) 0;
}
.text-link {
  display: inline-flex;
  align-items: center;
  justify-self: end;
  gap: 0.3rem;
  padding: 0.25rem 0;
  color: var(--color-primary);
  font-size: 0.78rem;
  font-weight: 700;
  text-decoration: none;
}
</style>
