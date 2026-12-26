<template>
  <MonteCarloDialog
    :model-value="modelValue"
    :title="t('whatIf.strategy.monteCarlo.title')"
    :start-year="startYear"
    :end-year="endYear"
    :status="status"
    :ready="ready"
    :stale-message="t('whatIf.strategy.monteCarlo.stale')"
    @update:model-value="emit('update:modelValue', $event)"
    @run-again="runAgain"
  >
    <MonteCarloOutcomes
      v-model:basis="basis"
      :title="t(`whatIf.strategy.monteCarlo.outcomes.${measure}`, { year: endYear })"
      :points="outcomes.points"
      :deterministic-values="outcomes.deterministic"
      :point-titles="pointTitles"
      :chart-label="t(`whatIf.strategy.monteCarlo.chartAria.${measure}`)"
    />

    <section class="monte-carlo__section">
      <h3 class="app-card-title">{{ t('whatIf.strategy.monteCarlo.freedom.title') }}</h3>
      <template v-if="result.freedom">
        <MonteCarloProbability
          class="strategy-monte-carlo__freedom"
          :title="
            t('whatIf.strategy.monteCarlo.freedom.target', {
              years: formatNumber(result.freedom.target),
            })
          "
          :caption="t('whatIf.strategy.monteCarlo.freedom.metAtEnd', { year: endYear })"
          :probability="result.freedom.metAtEndProbability"
        />
        <dl class="monte-carlo__rows">
          <div>
            <dt class="app-body">{{ t('whatIf.strategy.monteCarlo.freedom.medianCoverage') }}</dt>
            <dd class="app-row-title">{{ formatCoverage(result.freedom.coverage.p50) }}</dd>
          </div>
          <div>
            <dt class="app-body">{{ t('whatIf.strategy.monteCarlo.freedom.coverageRange') }}</dt>
            <dd class="app-row-title">{{ coverageRange }}</dd>
          </div>
        </dl>
        <p class="app-caption">{{ t('whatIf.strategy.monteCarlo.freedom.disclaimer') }}</p>
      </template>
      <p v-else class="app-body">{{ t('whatIf.strategy.monteCarlo.freedom.unavailable') }}</p>
    </section>

    <section class="monte-carlo__section">
      <h3 class="app-card-title">{{ t('whatIf.strategy.monteCarlo.cashFlow.title') }}</h3>
      <dl class="monte-carlo__rows">
        <div>
          <dt class="app-body">
            {{ t('whatIf.strategy.monteCarlo.cashFlow.probability', { year: endYear }) }}
          </dt>
          <dd class="app-row-title">{{ formatProbability(result.nonViable.probability) }}</dd>
        </div>
        <div v-if="result.nonViable.medianMonth != null">
          <dt class="app-body">{{ t('whatIf.strategy.monteCarlo.cashFlow.median') }}</dt>
          <dd class="app-row-title">
            {{ formatMonthYear(projectionMonthDate(asOfDate, result.nonViable.medianMonth)) }}
          </dd>
        </div>
      </dl>
      <p v-if="result.nonViable.probability > 0" class="app-caption">
        {{ t('whatIf.strategy.monteCarlo.cashFlow.note') }}
      </p>
    </section>

    <template #details>
      <MonteCarloPercentileTable
        :caption="
          t('monteCarlo.details.caption', { year: endYear, basis: t(`monteCarlo.basis.${basis}`) })
        "
        :columns="[
          {
            id: measure,
            label: t(`whatIf.strategy.monteCarlo.details.${measure}`),
            values: outcomes.points.at(-1),
          },
        ]"
      />
      <dl class="monte-carlo__rows">
        <div v-for="row in detailRows" :key="row.id">
          <dt class="app-body">
            {{ t(`whatIf.strategy.monteCarlo.details.${row.id}`, { year: endYear }) }}
          </dt>
          <dd class="app-row-title">{{ row.value }}</dd>
        </div>
      </dl>
      <div class="monte-carlo__limitations app-caption">
        <p>{{ t('monteCarlo.details.percentileNote') }}</p>
        <p>{{ t('monteCarlo.details.medianNote') }}</p>
        <p v-if="measure === 'investments'">
          {{ t('whatIf.strategy.monteCarlo.details.belowCapitalNote') }}
        </p>
      </div>
    </template>

    <template #assumptions>
      <dl class="monte-carlo__rows">
        <div v-for="row in assumptionRows" :key="row.id">
          <dt class="app-body">
            {{ t(`whatIf.strategy.monteCarlo.assumptions.${row.id}`) }}
          </dt>
          <dd class="app-row-title">{{ row.value }}</dd>
        </div>
      </dl>
      <div class="monte-carlo__scroll">
        <table class="monte-carlo__table">
          <thead>
            <tr>
              <th scope="col" class="app-table-header">
                {{ t('whatIf.strategy.monteCarlo.assumptions.assetType') }}
              </th>
              <th scope="col" class="app-table-header">
                {{ t('whatIf.strategy.assetReturns.appreciation') }}
              </th>
              <th scope="col" class="app-table-header">
                {{ t('whatIf.strategy.assetReturns.netYield') }}
              </th>
              <th scope="col" class="app-table-header">
                {{ t('whatIf.strategy.monteCarlo.volatility.label') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="type in investmentTypeDefinitions" :key="type.id">
              <th scope="row" class="app-body">{{ t(`plan.investments.${type.id}`) }}</th>
              <td class="app-row-title">
                {{ formatPercentage(assumptions.classes[type.id].appreciation.value) }}
              </td>
              <td class="app-row-title">
                {{ formatPercentage(assumptions.classes[type.id].netYieldPercent) }}
              </td>
              <td class="app-row-title">
                {{ formatPercentage(scenario.investmentVolatilities[type.id]) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="monte-carlo__limitations app-caption">
        <p>{{ t('whatIf.strategy.monteCarlo.assumptions.independence') }}</p>
        <p v-if="measure === 'netWorth'">
          {{ t('whatIf.strategy.monteCarlo.assumptions.netWorth') }}
        </p>
        <p>{{ t('whatIf.strategy.monteCarlo.assumptions.excluded') }}</p>
        <p>{{ t('whatIf.strategy.monteCarlo.assumptions.limitations') }}</p>
      </div>
    </template>
  </MonteCarloDialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import MonteCarloDialog from '@/components/financial/MonteCarloDialog.vue'
import MonteCarloOutcomes from '@/components/financial/MonteCarloOutcomes.vue'
import MonteCarloPercentileTable from '@/components/financial/MonteCarloPercentileTable.vue'
import MonteCarloProbability from '@/components/financial/MonteCarloProbability.vue'
import { useMonteCarloSimulation } from '@/composables/useMonteCarloSimulation'
import {
  formatProbability,
  strategyOutcomes,
  strategyYear,
} from '@/domain/financial/monte-carlo-view'
import { projectionMonthDate } from '@/utils/chart-time-axis'
import { formatCurrency, formatMonthYear, formatPercentage } from '@/utils/formatters'
import { DEFAULT_MONTE_CARLO_SIMULATIONS } from '../../../functions/shared/plan/monte-carlo-statistics.js'
import { investmentTypeDefinitions } from '../../../functions/shared/plan/what-if.js'

const props = defineProps({
  modelValue: Boolean,
  // 'investments' | 'netWorth': set by the view the simulation was opened from.
  measure: { type: String, default: 'investments' },
  // { workspaceId, memberId, simulation }: see useMonteCarloSimulation.
  inputs: { type: Object, required: true },
  scenarioName: { type: String, required: true },
  // Annual points of the deterministic projection for the same inputs.
  deterministicPoints: { type: Array, required: true },
  asOfDate: { type: String, required: true },
  // What the first month of the deterministic projection invests.
  monthlyContribution: { type: Number, required: true },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const basis = ref('nominal')
const { status, result, open, runAgain, close } = useMonteCarloSimulation({
  inputs: () => props.inputs,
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

const scenario = computed(() => props.inputs.simulation.scenario)
const assumptions = computed(() => props.inputs.simulation.assumptions)
const startYear = computed(() => strategyYear(props.asOfDate, 0))
const endYear = computed(() => strategyYear(props.asOfDate, scenario.value.horizonYears * 12))

const outcomes = computed(() =>
  strategyOutcomes({
    result: result.value,
    measure: props.measure,
    basis: basis.value,
    deterministicPoints: props.deterministicPoints,
    asOfDate: props.asOfDate,
  }),
)
const pointTitles = computed(() =>
  outcomes.value.points.map(({ month }) =>
    formatMonthYear(projectionMonthDate(props.asOfDate, month)),
  ),
)

const detailRows = computed(() => {
  const { freedom, netWorth, startingInvestments, contributions, belowCapitalProbability } =
    result.value
  return [
    ...(freedom
      ? [{ id: 'freedomReached', value: formatProbability(freedom.reachedProbability, 1) }]
      : []),
    ...(props.measure === 'netWorth'
      ? [{ id: 'startingNetWorth', value: formatCurrency(netWorth.startingValue) }]
      : [
          { id: 'startingCapital', value: formatCurrency(startingInvestments) },
          {
            id: 'totalContributions',
            value:
              contributions == null ? t('monteCarlo.notViable') : formatCurrency(contributions),
          },
          { id: 'belowCapital', value: formatProbability(belowCapitalProbability, 1) },
        ]),
  ]
})
const assumptionRows = computed(() => [
  { id: 'scenario', value: props.scenarioName },
  {
    id: 'startingInvestments',
    value: formatCurrency(props.deterministicPoints[0]?.investmentValue ?? 0),
  },
  { id: 'startingCash', value: formatCurrency(props.inputs.simulation.opening.cash) },
  { id: 'monthlyContribution', value: formatCurrency(props.monthlyContribution) },
  { id: 'horizon', value: t('whatIf.strategy.yearsValue', { years: scenario.value.horizonYears }) },
  { id: 'inflation', value: formatPercentage(assumptions.value.inflationPercent) },
  { id: 'cashReturn', value: formatPercentage(assumptions.value.cash.netTotalPercent) },
  {
    id: 'distribution',
    value: t('whatIf.strategy.monteCarlo.assumptions.distributionValue'),
  },
  { id: 'simulations', value: formatNumber(DEFAULT_MONTE_CARLO_SIMULATIONS) },
])

function formatNumber(value) {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
}

// Percentiles count the trajectories that stop being viable, which have no value.
function formatCoverage(years) {
  if (years == null) return t('monteCarlo.notViable')
  return t('whatIf.strategy.yearsValue', { years: formatNumber(years) })
}
const coverageRange = computed(() => {
  const { p10, p90 } = result.value.freedom.coverage
  if (p90 == null) return t('monteCarlo.notViable')
  return t('monteCarlo.range', {
    low: p10 == null ? t('monteCarlo.notViable') : formatNumber(p10),
    high: formatCoverage(p90),
  })
})
</script>

<style scoped>
.strategy-monte-carlo__freedom {
  --financial-progress-color: var(--color-purple);
}
</style>
