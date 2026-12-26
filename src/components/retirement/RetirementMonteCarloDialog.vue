<template>
  <MonteCarloDialog
    :model-value="modelValue"
    :title="t('retirement.monteCarlo.title')"
    :start-year="plan.year"
    :end-year="endYear"
    :status="status"
    :ready="ready"
    :stale-message="t('retirement.monteCarlo.stale')"
    @update:model-value="emit('update:modelValue', $event)"
    @run-again="runAgain"
  >
    <MonteCarloProbability
      hero
      class="retirement-monte-carlo__success"
      :title="t('retirement.monteCarlo.successRate')"
      :caption="
        t('retirement.monteCarlo.fundedCount', {
          funded: formatCount(result.fundedCount),
          count: formatCount(result.simulations),
        })
      "
      :probability="result.fundedProbability"
      :tone="successTone"
    />

    <MonteCarloOutcomes
      v-model:basis="basis"
      :title="t('retirement.monteCarlo.wealth', { year: endYear })"
      :points="outcomes.points"
      :deterministic-values="outcomes.deterministic"
      :point-titles="pointTitles"
      :chart-label="t('retirement.monteCarlo.wealthAria')"
      :caption="t('retirement.monteCarlo.wealthCaption')"
    />

    <section v-if="hasShortfalls" class="monte-carlo__section">
      <h3 class="app-card-title">{{ t('retirement.monteCarlo.overTime') }}</h3>
      <RetirementFundingProbabilityChart v-bind="fundingChart" />
      <p class="app-caption">{{ t('retirement.monteCarlo.overTimeNote') }}</p>
    </section>

    <template #details>
      <MonteCarloPercentileTable
        :caption="
          t('monteCarlo.details.caption', { year: endYear, basis: t(`monteCarlo.basis.${basis}`) })
        "
        :columns="finalColumns"
      />
      <dl v-if="hasShortfalls" class="monte-carlo__rows">
        <div v-for="row in shortfallRows" :key="row.id">
          <dt class="app-body">{{ t(`retirement.monteCarlo.${row.id}`) }}</dt>
          <dd class="app-row-title">{{ row.value }}</dd>
        </div>
      </dl>
      <div class="monte-carlo__limitations app-caption">
        <p>{{ t('monteCarlo.details.percentileNote') }}</p>
        <p>{{ t('retirement.monteCarlo.columnsNote') }}</p>
        <p>{{ t('monteCarlo.details.medianNote') }}</p>
      </div>
      <!-- A flat line at 100% says nothing in the summary. -->
      <template v-if="!hasShortfalls">
        <h4 class="app-row-title">{{ t('retirement.monteCarlo.overTime') }}</h4>
        <RetirementFundingProbabilityChart v-bind="fundingChart" />
        <p class="app-caption">{{ t('retirement.monteCarlo.overTimeNote') }}</p>
      </template>
    </template>

    <template #assumptions>
      <p class="app-caption">
        {{
          heldClasses.length
            ? t('retirement.monteCarlo.assumptions.help')
            : t('retirement.monteCarlo.assumptions.empty')
        }}
      </p>
      <div v-if="heldClasses.length" class="monte-carlo__scroll">
        <table class="monte-carlo__table">
          <thead>
            <tr>
              <th scope="col" class="app-table-header">
                {{ t('retirement.monteCarlo.assumptions.assetClass') }}
              </th>
              <th scope="col" class="app-table-header">
                {{ t('retirement.monteCarlo.assumptions.appreciation') }}
              </th>
              <th scope="col" class="app-table-header">
                {{ t('retirement.monteCarlo.assumptions.volatility') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in heldClasses" :key="row.type">
              <th scope="row" class="app-body">{{ classLabel(row.type) }}</th>
              <td class="app-row-title">
                {{ formatPercentage(row.capitalAppreciationPercent) }}
              </td>
              <td>
                <span class="retirement-monte-carlo__edit">
                  <q-btn
                    v-if="!row.linked.volatility"
                    flat
                    round
                    dense
                    size="sm"
                    icon="restart_alt"
                    :aria-label="`${classLabel(row.type)} · ${t('retirement.useScenario')}`"
                    @click="emit('set-class', 'volatilityPercent', row.type, null)"
                  >
                    <q-tooltip>
                      {{ t('retirement.useScenario') }} ·
                      {{ formatPercentage(row.reference.volatilityPercent) }}
                    </q-tooltip>
                  </q-btn>
                  <InlineValueEdit
                    :value="row.volatilityPercent"
                    :label="`${classLabel(row.type)} · ${t('retirement.monteCarlo.assumptions.volatility')}`"
                    suffix="%"
                    :min="VOLATILITY_RANGE[0]"
                    :max="VOLATILITY_RANGE[1]"
                    :step="0.1"
                    :parse="parseVolatility"
                    :invalid-message="volatilityMessage"
                    @save="emit('set-class', 'volatilityPercent', row.type, $event)"
                  >
                    <strong class="app-row-title">{{
                      formatPercentage(row.volatilityPercent)
                    }}</strong>
                    <q-icon :name="row.linked.volatility ? 'link' : 'edit'" aria-hidden="true" />
                  </InlineValueEdit>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="monte-carlo__limitations app-caption">
        <p>{{ t('retirement.monteCarlo.assumptions.model') }}</p>
        <p>{{ t('retirement.monteCarlo.assumptions.fixed') }}</p>
        <p>{{ t('retirement.monteCarlo.assumptions.todayMoney', { year: plan.year }) }}</p>
        <p>{{ t('retirement.monteCarlo.assumptions.limitations') }}</p>
      </div>
    </template>
  </MonteCarloDialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import MonteCarloDialog from '@/components/financial/MonteCarloDialog.vue'
import MonteCarloOutcomes from '@/components/financial/MonteCarloOutcomes.vue'
import MonteCarloPercentileTable from '@/components/financial/MonteCarloPercentileTable.vue'
import MonteCarloProbability from '@/components/financial/MonteCarloProbability.vue'
import RetirementFundingProbabilityChart from '@/components/retirement/RetirementFundingProbabilityChart.vue'
import { useMonteCarloSimulation } from '@/composables/useMonteCarloSimulation'
import {
  formatProbability,
  retirementAmounts,
  retirementCalendarYear,
  retirementOutcomes,
} from '@/domain/financial/monte-carlo-view'
import { VOLATILITY_RANGE, retirementMonteCarloOptions } from '@/domain/financial/retirement-plan'
import { percentInRange } from '@/domain/financial/strategy-settings'
import { formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  modelValue: Boolean,
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  workspaceId: { type: String, required: true },
  memberId: { type: String, required: true },
})
const emit = defineEmits(['update:modelValue', 'set-class'])
const { t } = useI18n()

const { status, result, open, runAgain, close } = useMonteCarloSimulation({
  inputs: () => ({
    workspaceId: props.workspaceId,
    memberId: props.memberId,
    simulation: { kind: 'retirement', ...retirementMonteCarloOptions(props.plan) },
  }),
})
const ready = computed(() => status.value === 'ready' && result.value != null)

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) open()
    else close()
  },
  { immediate: true },
)

const classLabel = (type) => t(`retirement.financial.classes.${type}`)
const formatCount = (value) => new Intl.NumberFormat('en').format(value)
const endYear = computed(() => retirementCalendarYear(props.plan, props.plan.result.inputs.years))

const hasShortfalls = computed(() => result.value.shortfall.count > 0)
const successTone = computed(() => {
  if (!hasShortfalls.value) return 'positive'
  return result.value.fundedCount === 0 ? 'negative' : ''
})

// Both money bases come in the same result: switching never re-runs the simulation.
const basis = ref('nominal')
const outcomes = computed(() =>
  retirementOutcomes({ result: result.value, plan: props.plan, basis: basis.value }),
)
const pointTitles = computed(() =>
  outcomes.value.points.map(({ elapsed, year }) =>
    elapsed === 0
      ? t('retirement.monteCarlo.startPoint', { year })
      : t('retirement.monteCarlo.yearPoint', { year, elapsed }, elapsed),
  ),
)
const fundingChart = computed(() => ({
  probabilities: result.value.fundedProbabilityByYear,
  years: outcomes.value.points.map(({ year }) => year),
  pointTitles: pointTitles.value,
  valueLabel: t('retirement.monteCarlo.overTimePoint'),
  formatValue: (probability) => formatProbability(probability, 1),
  ariaLabel: t('retirement.monteCarlo.overTimeAria', {
    value: formatProbability(result.value.fundedProbability),
    years: result.value.retirementYears,
  }),
}))

const shortfallRows = computed(() => {
  const { probability, medianFirstYear, total } = result.value.shortfall
  const { p10, p50, p90 } = retirementAmounts(total, { basis: basis.value, plan: props.plan })
  return [
    { id: 'shortfall', value: formatProbability(probability, 1) },
    {
      id: 'medianFirstShortfall',
      value: t('retirement.monteCarlo.medianFirstShortfallValue', {
        year: medianFirstYear,
        // The year it happens in, as in the yearly breakdown.
        calendarYear: retirementCalendarYear(props.plan, medianFirstYear - 1),
      }),
    },
    { id: 'totalShortfall', value: formatCurrency(p50) },
    {
      id: 'totalShortfallRange',
      value: t('monteCarlo.range', { low: formatCurrency(p10), high: formatCurrency(p90) }),
    },
  ]
})
const finalColumns = computed(() =>
  [
    ['portfolio', 'portfolio'],
    ['cash', 'cash'],
    ['wealth', 'totalWealth'],
  ].map(([id, label]) => ({
    id,
    label: t(`retirement.monteCarlo.${label}`),
    values: retirementAmounts(result.value.final[id], { basis: basis.value, plan: props.plan }),
  })),
)

const heldClasses = computed(() => props.plan.classes.filter(({ value }) => value > 0))
const parseVolatility = percentInRange(VOLATILITY_RANGE)
const volatilityMessage = computed(() =>
  t('retirement.monteCarlo.assumptions.range', {
    min: VOLATILITY_RANGE[0],
    max: VOLATILITY_RANGE[1],
  }),
)
</script>

<style scoped lang="scss">
.retirement-monte-carlo__success {
  --financial-progress-color: var(--color-success);
}
.retirement-monte-carlo__edit {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-1);
}
.retirement-monte-carlo__edit :deep(.inline-value-trigger) {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  cursor: pointer;
}
</style>
