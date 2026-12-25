<template>
  <section class="retirement-outcomes" :aria-label="t('retirement.outcomes.title')">
    <div class="retirement-outcomes__grid">
      <div class="retirement-outcomes__kpi">
        <span class="app-kpi-label">{{ t('retirement.kpi.yearsFunded') }}</span>
        <strong class="app-kpi-value-secondary" :class="fundedTone">
          {{ summary.yearsFullyFunded }} / {{ summary.totalYears }}
        </strong>
        <span v-if="summary.totalFundingShortfall > 0" class="app-kpi-supporting">
          {{ t('retirement.kpi.totalShortfall', { value: formatCurrency(shortfall) }) }}
        </span>
      </div>
      <div class="retirement-outcomes__kpi">
        <span class="app-kpi-label app-kpi-hint" :title="t('retirement.kpi.withdrawalRateHelp')">
          {{ t('retirement.kpi.withdrawalRate') }}
        </span>
        <strong class="app-kpi-value-secondary">{{ withdrawalRate }}</strong>
      </div>
      <div class="retirement-outcomes__kpi">
        <span class="app-kpi-label">{{ t('retirement.kpi.closing') }}</span>
        <strong class="app-kpi-value-secondary">{{
          money(summary.finalInvestmentPortfolio)
        }}</strong>
        <span v-if="summary.investmentsDepletedYear != null" class="app-kpi-supporting">
          {{
            t('retirement.kpi.depleted', { year: plan.year + summary.investmentsDepletedYear - 1 })
          }}
        </span>
      </div>
      <div class="retirement-outcomes__kpi">
        <span class="app-kpi-label">{{ t('retirement.kpi.finalCash') }}</span>
        <strong class="app-kpi-value-secondary">{{ money(summary.finalCashReserve) }}</strong>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const { t } = useI18n()

const summary = computed(() => props.plan.result.summary)
const fundedTone = computed(() =>
  summary.value.yearsFullyFunded === summary.value.totalYears
    ? 'app-tone-positive'
    : 'app-tone-negative',
)
const money = (value) => formatCurrency(value)
const shortfall = computed(() => summary.value.totalFundingShortfall)
const withdrawalRate = computed(() =>
  summary.value.averageEffectiveWithdrawalRate == null
    ? t('retirement.kpi.notApplicable')
    : formatPercentage(summary.value.averageEffectiveWithdrawalRate * 100, 2),
)
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.retirement-outcomes__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.retirement-outcomes__kpi {
  display: grid;
  align-content: start;
  gap: var(--space-2);
  padding: 0 var(--space-5);
  border-left: 1px solid var(--color-line);
}
.retirement-outcomes__kpi:first-child {
  padding-left: 0;
  border-left: 0;
}

@media (max-width: bp.$md-max) {
  .retirement-outcomes__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: var(--space-4);
  }
  .retirement-outcomes__kpi:nth-child(odd) {
    padding-left: 0;
    border-left: 0;
  }
}
</style>
