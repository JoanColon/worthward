<template>
  <div class="result-breakdown four-values retirement-results">
    <span>
      <small class="app-caption">{{ t('retirement.kpi.yearsFunded') }}</small>
      <strong class="app-row-value">
        {{
          t('retirement.kpi.yearsFundedValue', {
            funded: summary.yearsFullyFunded,
            total: summary.totalYears,
          })
        }}
      </strong>
    </span>
    <span class="projected-value-kpi">
      <small class="app-caption">{{ t('retirement.kpi.initialIncome') }}</small>
      <strong class="app-row-value">{{ formatCurrency(summary.initialAvailableIncome) }}</strong>
      <small class="app-caption">{{ coverageText(summary.initialCoverage) }}</small>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.firstGap') }}</small>
      <strong class="app-row-value">{{ firstGapText }}</strong>
      <small v-if="summary.firstGapYear != null" class="app-caption">{{ finalGapText }}</small>
    </span>
    <span>
      <small class="app-caption">{{ t('retirement.kpi.closing') }}</small>
      <strong class="app-row-value">{{ formatCurrency(summary.closingPortfolio) }}</strong>
      <small v-if="summary.portfolioDepletedYear != null" class="app-caption">{{
        closingNote
      }}</small>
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

const summary = computed(() => props.plan.result.summary)

function coverageText(coverage) {
  return coverage == null
    ? t('retirement.kpi.coverageNotApplicable')
    : t('retirement.kpi.coverage', { value: formatPercentage(coverage * 100, 0) })
}
const firstGapText = computed(() =>
  summary.value.firstGapYear == null
    ? t('retirement.kpi.noGap')
    : `${props.plan.year + summary.value.firstGapYear - 1}`,
)
const finalGapText = computed(() => {
  const { finalShortfall, finalSurplus } = summary.value
  if (finalShortfall > 0) {
    return t('retirement.kpi.finalShortfall', { value: formatCurrency(finalShortfall) })
  }
  return t('retirement.kpi.finalSurplus', { value: formatCurrency(finalSurplus) })
})
const closingNote = computed(() =>
  summary.value.portfolioDepletedYear == null
    ? coverageText(summary.value.finalCoverage)
    : t('retirement.kpi.depleted', {
        year: props.plan.year + summary.value.portfolioDepletedYear - 1,
      }),
)
</script>
