<template>
  <div class="result-breakdown four-values retirement-totals">
    <span>
      <small class="app-caption">{{ t('retirement.kpi.grossWithdrawals') }}</small>
      <strong class="app-row-value">{{
        formatCurrency(total((row) => row.investments.withdrawals))
      }}</strong>
      <small class="app-caption">
        {{
          t('retirement.kpi.netWithdrawals', {
            value: formatCurrency(total((row) => row.investments.netWithdrawals)),
          })
        }}
      </small>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.taxesPaid') }}</small>
      <strong class="app-row-value">{{
        formatCurrency(total((row) => row.investments.capitalGainsTax))
      }}</strong>
      <small class="app-caption">
        {{
          t('retirement.kpi.realizedGains', {
            value: formatCurrency(total((row) => row.investments.realizedGains)),
          })
        }}
      </small>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.cashUsed') }}</small>
      <strong class="app-row-value">{{ formatCurrency(total((row) => row.cash.used)) }}</strong>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.firstGap') }}</small>
      <strong class="app-row-value">{{ firstGapText }}</strong>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.initialWithdrawalRate') }}</small>
      <strong class="app-row-value">{{ rateText(summary.initialEffectiveWithdrawalRate) }}</strong>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.maximumWithdrawalRate') }}</small>
      <strong class="app-row-value">{{ rateText(summary.maximumEffectiveWithdrawalRate) }}</strong>
    </span>
  </div>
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

// Sum over the years of a figure of each row.
const total = (read) => props.plan.result.years.reduce((sum, row) => sum + read(row), 0)
const summary = computed(() => props.plan.result.summary)
const rateText = (rate) =>
  rate == null ? t('retirement.kpi.notApplicable') : formatPercentage(rate * 100, 2)
const firstGapText = computed(() => {
  const { firstGapYear } = props.plan.result.summary
  return firstGapYear == null ? t('retirement.kpi.noGap') : `${props.plan.year + firstGapYear - 1}`
})
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.retirement-totals {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

/* Two columns, so that long amounts keep one line. */
@media (max-width: bp.$content-compact-max) {
  .retirement-totals.four-values {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    row-gap: var(--space-2);
  }
}
</style>
