<template>
  <q-expansion-item
    class="strategy-yearly"
    expand-icon="expand_more"
    header-class="strategy-yearly__header"
  >
    <template #header>
      <span class="strategy-yearly__title">
        <strong class="app-row-title">{{ label('title') }}</strong>
        <small class="app-caption">{{ label('description') }}</small>
      </span>
    </template>
    <YearlyBreakdown
      v-model:year="selectedYear"
      class="strategy-yearly__body"
      :year-options="yearOptions"
      :select-label="label('pickYear')"
      :note="label('note')"
      :groups="groups"
    />
  </q-expansion-item>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import YearlyBreakdown from '@/components/financial/YearlyBreakdown.vue'
import { projectionMonthDate } from '@/utils/chart-time-axis'
import { formatCurrency, formatMonthYear } from '@/utils/formatters'

const props = defineProps({
  // The result of `projectStrategy`, viable in its first month at least.
  projection: { type: Object, required: true },
  // Valuation date (YYYY-MM-DD): the flows of month 1 happen in the following month.
  asOfDate: { type: String, required: true },
})
const { t } = useI18n()
const label = (key) => t(`whatIf.strategy.yearly.${key}`)

const chosenYear = ref(1)
// A shorter horizon can leave the chosen year out.
const selectedYear = computed({
  get: () => Math.min(chosenYear.value, props.projection.years.length),
  set: (value) => (chosenYear.value = value),
})
const monthLabel = (month) => formatMonthYear(projectionMonthDate(props.asOfDate, month))
const yearOptions = computed(() =>
  props.projection.years.map(({ year, months }) => ({
    value: year,
    label: `${monthLabel((year - 1) * 12 + 1)} – ${monthLabel((year - 1) * 12 + months)}`,
  })),
)

// Every figure is an output of the engine, in the money of that year.
const groups = computed(() => {
  const { flow } = props.projection.years[selectedYear.value - 1]
  const closing = props.projection.points[selectedYear.value]
  const line = (key, value, sub = false) => ({
    label: label(key),
    value: formatCurrency(value),
    sub,
  })
  const optional = (key, value) => (value ? [line(key, value, true)] : [])
  return [
    {
      id: 'income',
      title: label('income'),
      lines: [
        line('ordinaryIncome', flow.ordinaryIncome),
        line('investmentIncome', flow.investmentIncome),
        line('cashIncome', flow.cashIncome),
        ...(flow.unlinkedIncome ? [line('unlinkedIncome', flow.unlinkedIncome)] : []),
        line('totalNetIncome', flow.totalNetIncome),
        ...optional('incomeTax', flow.incomeTax),
      ],
    },
    {
      id: 'savings',
      title: label('savings'),
      lines: [
        line('directReinvestment', -flow.directReinvestment),
        line('availableIncome', flow.availableIncome),
        line('livingExpenses', -flow.livingExpenses),
        line('debtPayments', -flow.debtPayments),
        line('savingsCapacity', flow.savingsCapacity),
        line('toCash', flow.toCash, true),
        line('toInvestments', flow.toInvestments, true),
        line('toDebt', flow.toDebt, true),
      ],
    },
    {
      id: 'closing',
      title: label('closing'),
      lines: [
        line('appreciation', flow.appreciation),
        line('cash', closing.cash),
        line('investments', closing.investmentValue),
        line('debt', closing.debt),
        line('netWorth', closing.netWorth),
      ],
    },
  ]
})
</script>

<style scoped lang="scss">
.strategy-yearly {
  margin-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.strategy-yearly :deep(.strategy-yearly__header) {
  padding: var(--space-3) 0;
}
.strategy-yearly__title {
  display: grid;
  flex: 1;
  gap: var(--space-1);
}
.strategy-yearly__body {
  padding-bottom: var(--space-3);
}
</style>
