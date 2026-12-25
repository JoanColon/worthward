<template>
  <div class="retirement-yearly">
    <div class="retirement-yearly__body">
      <q-select
        v-model="selectedYear"
        :options="yearOptions"
        emit-value
        map-options
        outlined
        dense
        options-dense
        :label="t('retirement.details.yearly.pickYear')"
      />
      <p class="app-caption">{{ t('retirement.details.yearly.valuesNote') }}</p>
      <section v-for="group in groups" :key="group.id" class="retirement-yearly__group">
        <h4 class="app-section-label">{{ group.title }}</h4>
        <div v-for="line in group.lines" :key="line.label" class="retirement-yearly__line">
          <span :class="['app-body', { 'retirement-yearly__sub': line.sub }]">{{
            line.label
          }}</span>
          <strong class="app-row-value">{{ line.value }}</strong>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const { t } = useI18n()

const selectedYear = ref(1)
const rows = computed(() => props.plan.result.years)
const yearOptions = computed(() =>
  rows.value.map(({ year }) => ({ value: year, label: `${props.plan.year + year - 1}` })),
)
const index = computed(() => Math.min(Math.max(selectedYear.value, 1), rows.value.length) - 1)
const row = computed(() => rows.value[index.value])
// Every figure is an output of the engine, in the money of that year.
const money = (value) => formatCurrency(value)
const label = (key) => t(`retirement.details.yearly.${key}`)

const groups = computed(() => {
  const { investments, cash, income, expenses, funding } = row.value
  const portfolioDividends = Object.values(investments.classes).reduce(
    (sum, entry) => sum + entry.dividends,
    0,
  )
  const sourceName = (id) => props.plan.sources.find((source) => source.id === id)?.name || id
  const sourceLines = income.sources
    .filter(({ amount }) => amount > 0)
    .map(({ id, amount }) => ({ label: sourceName(id), value: money(amount), sub: true }))
  return [
    {
      id: 'opening',
      title: t('retirement.details.yearly.portfolio'),
      lines: [
        { label: label('portfolioOpening'), value: money(investments.opening) },
        { label: label('costBasisOpening'), value: money(investments.costBasisOpening) },
        { label: label('cashOpening'), value: money(cash.opening) },
      ],
    },
    {
      id: 'income',
      title: label('income'),
      lines: [
        { label: label('income'), value: money(income.total) },
        { label: label('dividendsPortfolio'), value: money(portfolioDividends), sub: true },
        ...sourceLines,
      ],
    },
    {
      id: 'expenses',
      title: label('expenses'),
      lines: [
        { label: label('expenses'), value: money(expenses.total) },
        { label: label('costOfLife'), value: money(expenses.costOfLife), sub: true },
        { label: label('debtPayments'), value: money(expenses.debtPayments), sub: true },
      ],
    },
    {
      id: 'funding',
      title: label('funding'),
      lines: [
        { label: label('need'), value: money(funding.need) },
        { label: label('targetCeiling'), value: money(investments.targetCeiling) },
        { label: label('grossSales'), value: money(investments.withdrawals) },
        { label: label('grossAboveTarget'), value: money(investments.grossAboveTarget), sub: true },
        { label: label('costBasisSold'), value: money(investments.costBasisSold) },
        { label: label('realizedGains'), value: money(investments.realizedGains) },
        { label: label('taxes'), value: money(investments.capitalGainsTax) },
        { label: label('netSales'), value: money(investments.netWithdrawals) },
        { label: label('cashUsed'), value: money(cash.used) },
        { label: label('shortfall'), value: money(funding.shortfall) },
        {
          label: label('rate'),
          value:
            funding.effectiveWithdrawalRate == null
              ? t('retirement.kpi.notApplicable')
              : formatPercentage(funding.effectiveWithdrawalRate * 100, 2),
        },
      ],
    },
    {
      id: 'closing',
      title: label('closing'),
      lines: [
        { label: label('surplus'), value: money(funding.surplus) },
        { label: label('surplusCash'), value: money(cash.surplusAdded), sub: true },
        { label: label('surplusInvested'), value: money(investments.surplusInvested), sub: true },
        { label: label('appreciation'), value: money(investments.capitalAppreciation) },
        { label: label('cashReturn'), value: money(cash.returns) },
        { label: label('closingPortfolio'), value: money(investments.closing) },
        { label: label('closingCostBasis'), value: money(investments.costBasisClosing) },
        { label: label('closingCash'), value: money(cash.closing) },
      ],
    },
  ]
})
</script>

<style scoped>
.retirement-yearly__body {
  display: grid;
  gap: var(--space-4);
}
.retirement-yearly__body p,
.retirement-yearly__group h4 {
  margin: 0;
}
.retirement-yearly__group {
  display: grid;
  gap: var(--space-2);
}
.retirement-yearly__line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}
.retirement-yearly__sub {
  padding-left: var(--space-4);
  color: var(--color-copy);
}
</style>
