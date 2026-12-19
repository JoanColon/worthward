<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <AppFormDialog
      class="monte-carlo-dialog"
      width="54rem"
      :title="t('whatIf.strategy.monteCarlo.title')"
      :subtitle="subtitle"
      :cancel-label="t('common.close')"
      @cancel="emit('update:modelValue', false)"
    >
      <template #title>
        <h2 class="app-card-title">{{ t('whatIf.strategy.monteCarlo.title') }}</h2>
      </template>

      <div v-if="status === 'ready' && result" class="monte-carlo">
        <div class="monte-carlo__basis">
          <p class="app-caption">
            {{ t(`whatIf.strategy.monteCarlo.kpiDescription.${measure}`, { years: horizonYears }) }}
          </p>
          <AppPeriodSwitch
            v-model="basis"
            variant="compact"
            :options="basisOptions"
            :aria-label="t('whatIf.strategy.monteCarlo.basisSelector')"
          />
        </div>

        <dl class="monte-carlo__kpis">
          <div v-for="kpi in kpis" :key="kpi.id" :class="{ 'is-median': kpi.id === 'p50' }">
            <dt class="app-kpi-label">{{ kpi.label }}</dt>
            <dd :class="kpi.id === 'p50' ? 'app-kpi-value' : 'app-kpi-value-secondary'">
              {{ formatCurrency(kpi.value) }}
            </dd>
          </div>
        </dl>

        <StrategyMonteCarloChart
          :points="chartPoints"
          :deterministic-values="deterministicValues"
          :aria-label="t(`whatIf.strategy.monteCarlo.chartAria.${measure}`)"
        />
        <p class="app-caption monte-carlo__note">
          {{ t('whatIf.strategy.monteCarlo.chartNote') }}
        </p>

        <section class="monte-carlo__section">
          <h3 class="app-section-label">{{ t('whatIf.strategy.monteCarlo.freedom.title') }}</h3>
          <template v-if="result.freedom">
            <div class="monte-carlo__probability">
              <div>
                <strong class="app-row-title">{{ freedomTitle }}</strong>
                <small class="app-caption">{{
                  t('whatIf.strategy.monteCarlo.freedom.metAtEnd', { years: horizonYears })
                }}</small>
              </div>
              <strong class="app-kpi-value-secondary">{{
                formatProbability(result.freedom.metAtEndProbability)
              }}</strong>
            </div>
            <span
              class="financial-progress monte-carlo__bar"
              role="progressbar"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="Math.round(result.freedom.metAtEndProbability * 100)"
              :aria-label="
                t('whatIf.strategy.monteCarlo.freedom.metAtEnd', { years: horizonYears })
              "
              :style="{ '--financial-progress-value': result.freedom.metAtEndProbability * 100 }"
            >
              <i />
            </span>
            <dl class="monte-carlo__rows">
              <div>
                <dt class="app-body">
                  {{ t('whatIf.strategy.monteCarlo.freedom.medianCoverage') }}
                </dt>
                <dd class="app-row-title">{{ formatCoverage(result.freedom.coverage.p50) }}</dd>
              </div>
              <div>
                <dt class="app-body">
                  {{ t('whatIf.strategy.monteCarlo.freedom.coverageRange') }}
                </dt>
                <dd class="app-row-title">
                  {{
                    t('whatIf.strategy.monteCarlo.freedom.coverageRangeValue', {
                      low: formatNumber(result.freedom.coverage.p10),
                      high: formatNumber(result.freedom.coverage.p90),
                    })
                  }}
                </dd>
              </div>
              <div>
                <dt class="app-body">
                  {{ t('whatIf.strategy.monteCarlo.freedom.reached', { years: horizonYears }) }}
                </dt>
                <dd class="app-row-title">
                  {{ formatProbability(result.freedom.reachedProbability) }}
                </dd>
              </div>
            </dl>
            <p class="app-caption monte-carlo__note">
              {{ t('whatIf.strategy.monteCarlo.freedom.disclaimer') }}
            </p>
          </template>
          <p v-else class="app-body monte-carlo__note">
            {{ t('whatIf.strategy.monteCarlo.freedom.unavailable') }}
          </p>
        </section>

        <q-expansion-item
          class="monte-carlo__expansion"
          header-class="monte-carlo__expansion-header"
          :label="t('whatIf.strategy.monteCarlo.details.title')"
        >
          <table class="monte-carlo__table">
            <thead>
              <tr>
                <th scope="col" class="app-table-header">
                  {{ t('whatIf.strategy.monteCarlo.details.outcome') }}
                </th>
                <th scope="col" class="app-table-header">{{ basisLabel }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in detailRows" :key="row.id">
                <th scope="row" class="app-body">{{ row.label }}</th>
                <td class="app-row-title">{{ row.value }}</td>
              </tr>
            </tbody>
          </table>
          <dl v-if="measure === 'netWorth'" class="monte-carlo__rows">
            <div>
              <dt class="app-body">
                {{ t('whatIf.strategy.monteCarlo.details.startingNetWorth') }}
              </dt>
              <dd class="app-row-title">{{ formatCurrency(result.netWorth.startingValue) }}</dd>
            </div>
          </dl>
          <dl v-else class="monte-carlo__rows">
            <div>
              <dt class="app-body">
                {{ t('whatIf.strategy.monteCarlo.details.startingCapital') }}
              </dt>
              <dd class="app-row-title">{{ formatCurrency(result.startingInvestments) }}</dd>
            </div>
            <div>
              <dt class="app-body">
                {{ t('whatIf.strategy.monteCarlo.details.totalContributions') }}
              </dt>
              <dd class="app-row-title">{{ formatCurrency(result.contributions) }}</dd>
            </div>
            <div>
              <dt class="app-body">{{ t('whatIf.strategy.monteCarlo.details.belowCapital') }}</dt>
              <dd class="app-row-title">{{ formatProbability(result.belowCapitalProbability) }}</dd>
            </div>
          </dl>
          <p v-if="measure === 'investments'" class="app-caption monte-carlo__note">
            {{ t('whatIf.strategy.monteCarlo.details.belowCapitalNote') }}
          </p>
        </q-expansion-item>

        <q-expansion-item
          class="monte-carlo__expansion"
          header-class="monte-carlo__expansion-header"
          :label="t('whatIf.strategy.monteCarlo.assumptions.title')"
        >
          <dl class="monte-carlo__rows">
            <div v-for="row in assumptionRows" :key="row.id">
              <dt class="app-body">{{ row.label }}</dt>
              <dd class="app-row-title">{{ row.value }}</dd>
            </div>
          </dl>
          <table class="monte-carlo__table">
            <thead>
              <tr>
                <th scope="col" class="app-table-header">
                  {{ t('whatIf.strategy.monteCarlo.assumptions.assetType') }}
                </th>
                <th scope="col" class="app-table-header">
                  {{ t('whatIf.strategy.expectedAnnualReturn') }}
                </th>
                <th scope="col" class="app-table-header">
                  {{ t('whatIf.strategy.monteCarlo.volatility.label') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="type in investmentTypeDefinitions" :key="type.id">
                <th scope="row" class="app-body">{{ t(`plan.investments.${type.id}`) }}</th>
                <td class="app-row-title">{{ formatRate(scenario.investmentReturns[type.id]) }}</td>
                <td class="app-row-title">
                  {{ formatRate(scenario.investmentVolatilities[type.id]) }}
                </td>
              </tr>
            </tbody>
          </table>
          <div class="monte-carlo__limitations app-caption">
            <p>{{ t('whatIf.strategy.monteCarlo.assumptions.independence') }}</p>
            <p>{{ t('whatIf.strategy.monteCarlo.assumptions.excluded') }}</p>
            <p>{{ t('whatIf.strategy.monteCarlo.assumptions.limitations') }}</p>
          </div>
        </q-expansion-item>
      </div>

      <div v-else class="monte-carlo__state" role="status" aria-live="polite">
        <template v-if="status === 'error'">
          <q-icon name="error_outline" size="2rem" />
          <span class="app-body">{{ t('whatIf.strategy.monteCarlo.error') }}</span>
        </template>
        <template v-else-if="status === 'stale'">
          <q-icon name="update" size="2rem" />
          <span class="app-body">{{ t('whatIf.strategy.monteCarlo.stale') }}</span>
        </template>
        <template v-else>
          <q-spinner color="primary" size="2rem" />
          <span class="app-body">{{
            t('whatIf.strategy.monteCarlo.running', { count: simulationCount })
          }}</span>
        </template>
      </div>

      <template #actions>
        <div class="primary-actions">
          <q-btn
            outline
            no-caps
            color="primary"
            icon="refresh"
            :label="t('whatIf.strategy.monteCarlo.runAgain')"
            :disable="status === 'running'"
            @click="runAgain"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :label="t('common.close')"
            @click="emit('update:modelValue', false)"
          />
        </div>
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import StrategyMonteCarloChart from '@/components/what-if/StrategyMonteCarloChart.vue'
import { useMonteCarloSimulation } from '@/composables/useMonteCarloSimulation'
import { formatCurrency } from '@/utils/formatters'
import {
  DEFAULT_MONTE_CARLO_SIMULATIONS,
  MONTE_CARLO_PERCENTILES,
} from '../../../functions/shared/plan/monte-carlo.js'
import {
  calculateInflationFactorAtMonth,
  calculatePresentValue,
} from '../../../functions/shared/plan/strategy-simulation.js'
import { investmentTypeDefinitions } from '../../../functions/shared/plan/what-if.js'

const props = defineProps({
  modelValue: Boolean,
  // 'investments' | 'netWorth': set by the view the simulation was opened from.
  measure: { type: String, default: 'investments' },
  // { workspaceId, memberId, simulation }: see useMonteCarloSimulation.
  inputs: { type: Object, required: true },
  scenarioName: { type: String, required: true },
  freedomTitle: { type: String, default: '' },
  // Annual points of the deterministic projection for the same inputs.
  deterministicPoints: { type: Array, required: true },
  // Annual Net Worth points ({ month, value }) of the same projection.
  deterministicNetWorthPoints: { type: Array, required: true },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const basis = ref('nominal')
const { status, result, open, runAgain, close } = useMonteCarloSimulation({
  inputs: () => props.inputs,
})

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) open()
    else close()
  },
  { immediate: true },
)

const scenario = computed(() => props.inputs.simulation.scenario)
const horizonYears = computed(() => scenario.value.horizonYears)
const simulationCount = new Intl.NumberFormat('en').format(DEFAULT_MONTE_CARLO_SIMULATIONS)
const subtitle = computed(() =>
  t('whatIf.strategy.monteCarlo.subtitle', {
    scenario: props.scenarioName,
    years: horizonYears.value,
    count: simulationCount,
  }),
)
const basisOptions = computed(() => [
  { value: 'nominal', label: t('whatIf.strategy.monteCarlo.nominal') },
  { value: 'real', label: t('whatIf.strategy.monteCarlo.real') },
])
const basisLabel = computed(
  () => basisOptions.value.find(({ value }) => value === basis.value).label,
)

// Both money bases come in the same result: switching never re-runs the simulation.
const years = computed(() => {
  if (props.measure === 'netWorth' && result.value?.netWorth) return result.value.netWorth.years
  return result.value?.years || []
})
const chartPoints = computed(() =>
  years.value.map((year) => ({ month: year.month, ...year[basis.value] })),
)
const deterministicValues = computed(() => {
  if (props.measure === 'netWorth') {
    return props.deterministicNetWorthPoints.map((point) =>
      basis.value === 'real'
        ? calculatePresentValue(
            point.value,
            calculateInflationFactorAtMonth(scenario.value.inflationAnnualPercent, point.month),
          )
        : point.value,
    )
  }
  return props.deterministicPoints.map((point) =>
    basis.value === 'real' ? point.realInvestmentValue : point.investmentValue,
  )
})
const final = computed(() => chartPoints.value.at(-1))
const kpis = computed(() =>
  [
    ['p10', 'conservative'],
    ['p50', 'median'],
    ['p90', 'optimistic'],
  ].map(([id, key]) => ({
    id,
    label: t(`whatIf.strategy.monteCarlo.kpis.${key}`),
    value: final.value?.[id] ?? 0,
  })),
)
const detailRows = computed(() => [
  ...MONTE_CARLO_PERCENTILES.map((percentile) => ({
    id: `p${percentile}`,
    label: `P${percentile}`,
    value: formatCurrency(final.value?.[`p${percentile}`] ?? 0),
  })),
  {
    id: 'mean',
    label: t('whatIf.strategy.monteCarlo.details.mean'),
    value: formatCurrency(final.value?.mean ?? 0),
  },
])
const assumptionRows = computed(() => {
  const { startingPosition, simulatedMonthlySavings } = props.inputs.simulation
  const investments = Object.values(startingPosition.investmentBalances || {}).reduce(
    (sum, value) => sum + (Number(value) || 0),
    0,
  )
  const row = (id, value) => ({
    id,
    label: t(`whatIf.strategy.monteCarlo.assumptions.${id}`),
    value,
  })
  return [
    row('startingInvestments', formatCurrency(investments)),
    row('startingCash', formatCurrency(startingPosition.cash)),
    row(
      'monthlyContribution',
      formatCurrency(
        (Math.max(0, simulatedMonthlySavings) * scenario.value.allocation.invest) / 100,
      ),
    ),
    row('horizon', t('whatIf.strategy.yearsValue', { years: horizonYears.value })),
    row('inflation', formatRate(scenario.value.inflationAnnualPercent)),
    row('cashReturn', formatRate(scenario.value.cashAnnualReturnPercent)),
    row('distribution', t('whatIf.strategy.monteCarlo.assumptions.distributionValue')),
    row('simulations', simulationCount),
  ]
})

function formatNumber(value) {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
}

function formatRate(value) {
  return `${Number(value || 0).toFixed(1)}%`
}

function formatCoverage(years) {
  return t('whatIf.strategy.yearsValue', { years: formatNumber(years) })
}

// A finite sample never justifies printing a rounded certainty.
function formatProbability(probability) {
  if (probability > 0 && probability < 0.01) return t('whatIf.strategy.monteCarlo.belowOnePercent')
  if (probability < 1 && probability > 0.99) return t('whatIf.strategy.monteCarlo.aboveNinetyNine')
  return `${Math.round(probability * 100)}%`
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

// Quasar caps non-maximized dialogs at 560px; the chart needs the full dialog width.
.monte-carlo-dialog {
  max-width: calc(100vw - 2rem) !important;
}

.monte-carlo {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}

.monte-carlo p,
.monte-carlo h3,
.monte-carlo dl,
.monte-carlo dt,
.monte-carlo dd {
  margin: 0;
}

.monte-carlo__basis {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
}

.monte-carlo__kpis {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr) minmax(0, 1fr);
  align-items: end;
}

.monte-carlo__kpis > div {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
  padding: 0 var(--space-2);
  text-align: center;
}

.monte-carlo__kpis > div + div {
  border-left: 1px solid var(--color-line);
}

.monte-carlo__kpis dd {
  overflow-wrap: anywhere;
}

.monte-carlo__kpis .is-median dd {
  color: var(--color-primary);
}

.monte-carlo__section {
  display: grid;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}

.monte-carlo__probability {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.monte-carlo__probability > div {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}

.monte-carlo__bar {
  --financial-progress-color: var(--color-purple);
}

.monte-carlo__rows {
  display: grid;
  gap: var(--space-2);
}

.monte-carlo__rows > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
}

.monte-carlo__rows dd {
  text-align: right;
}

.monte-carlo__expansion {
  border-top: 1px solid var(--color-line);
}

.monte-carlo__expansion + .monte-carlo__expansion {
  margin-top: calc(var(--space-4) * -1);
}

.monte-carlo__expansion :deep(.monte-carlo__expansion-header) {
  padding: var(--space-2) 0;
  font-weight: 600;
}

.monte-carlo__expansion :deep(.q-expansion-item__content) {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-1) 0 var(--space-3);
}

.monte-carlo__table {
  width: 100%;
  border-collapse: collapse;
}

.monte-carlo__table th,
.monte-carlo__table td {
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--color-line);
  text-align: right;
}

.monte-carlo__table th:first-child {
  text-align: left;
}

.monte-carlo__table tbody th {
  font-weight: 400;
}

.monte-carlo__table td {
  font-variant-numeric: tabular-nums;
}

.monte-carlo__limitations {
  display: grid;
  gap: var(--space-2);
}

.monte-carlo__state {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: var(--space-3);
  min-height: 18rem;
  color: var(--color-copy);
  text-align: center;
}

// Three amounts don't fit side by side on a phone: one row per percentile.
@media (max-width: bp.$content-compact-max) {
  .monte-carlo__basis :deep(.app-period-switch) {
    width: 100%;
  }

  .monte-carlo__kpis {
    grid-template-columns: minmax(0, 1fr);
  }

  .monte-carlo__kpis > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-2) 0;
    text-align: left;
  }

  .monte-carlo__kpis > div + div {
    border-top: 1px solid var(--color-line);
    border-left: 0;
  }

  .monte-carlo__kpis dd {
    white-space: nowrap;
  }
}
</style>
