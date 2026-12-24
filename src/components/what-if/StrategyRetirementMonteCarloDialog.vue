<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <AppFormDialog
      class="monte-carlo-dialog"
      width="54rem"
      :title="t('whatIf.strategy.retirement.monteCarlo.title')"
      :subtitle="subtitle"
      :cancel-label="t('common.close')"
      @cancel="emit('update:modelValue', false)"
    >
      <template #title>
        <h2 class="app-card-title">{{ t('whatIf.strategy.retirement.monteCarlo.title') }}</h2>
      </template>

      <div v-if="status === 'ready' && result" class="monte-carlo">
        <p class="app-caption">{{ t('whatIf.strategy.retirement.monteCarlo.description') }}</p>

        <section class="monte-carlo__section monte-carlo__section--first">
          <div class="monte-carlo__probability">
            <div>
              <strong class="app-row-title">{{
                t('whatIf.strategy.retirement.monteCarlo.successTitle')
              }}</strong>
              <small class="app-caption">{{
                t('whatIf.strategy.retirement.monteCarlo.successNote', { years: result.years })
              }}</small>
            </div>
            <strong class="app-kpi-value-secondary">{{
              formatProbability(result.successProbability)
            }}</strong>
          </div>
          <span
            class="financial-progress monte-carlo__bar"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="Math.round(result.successProbability * 100)"
            :aria-label="t('whatIf.strategy.retirement.monteCarlo.successTitle')"
            :style="{ '--financial-progress-value': result.successProbability * 100 }"
          >
            <i />
          </span>
        </section>

        <dl class="monte-carlo__kpis">
          <div>
            <dt class="app-kpi-label">{{ t('whatIf.strategy.retirement.monteCarlo.finalLow') }}</dt>
            <dd class="app-kpi-value-secondary">
              {{ formatCurrency(result.closingPortfolio.p10) }}
            </dd>
          </div>
          <div class="is-median">
            <dt class="app-kpi-label">
              {{ t('whatIf.strategy.retirement.monteCarlo.finalMedian') }}
            </dt>
            <dd class="app-kpi-value">{{ formatCurrency(result.closingPortfolio.p50) }}</dd>
          </div>
          <div>
            <dt class="app-kpi-label">
              {{ t('whatIf.strategy.retirement.monteCarlo.finalHigh') }}
            </dt>
            <dd class="app-kpi-value-secondary">
              {{ formatCurrency(result.closingPortfolio.p90) }}
            </dd>
          </div>
        </dl>

        <StrategyMonteCarloChart
          :points="chartPoints"
          :deterministic-values="deterministicValues"
          :start-year="startYear"
          :aria-label="t('whatIf.strategy.retirement.monteCarlo.chartAria')"
        />
        <p class="app-caption monte-carlo__note">
          {{ t('whatIf.strategy.retirement.monteCarlo.chartNote') }}
        </p>

        <dl class="monte-carlo__rows">
          <div>
            <dt class="app-body">{{ t('whatIf.strategy.retirement.monteCarlo.firstGap') }}</dt>
            <dd class="app-row-title">{{ firstGapText }}</dd>
          </div>
          <div>
            <dt class="app-body">{{ t('whatIf.strategy.retirement.monteCarlo.yearsFunded') }}</dt>
            <dd class="app-row-title">
              {{
                t('whatIf.strategy.retirement.kpi.yearsFundedValue', {
                  funded: formatNumber(result.meanYearsFunded),
                  total: result.years,
                })
              }}
            </dd>
          </div>
          <div>
            <dt class="app-body">{{ t('whatIf.strategy.retirement.monteCarlo.depleted') }}</dt>
            <dd class="app-row-title">{{ formatProbability(result.depletedProbability) }}</dd>
          </div>
          <div v-if="result.startingPortfolio">
            <dt class="app-body">{{ t('whatIf.strategy.retirement.monteCarlo.starting') }}</dt>
            <dd class="app-row-title">
              {{
                t('whatIf.strategy.retirement.monteCarlo.startingRange', {
                  low: formatCurrency(result.startingPortfolio.p10),
                  median: formatCurrency(result.startingPortfolio.p50),
                  high: formatCurrency(result.startingPortfolio.p90),
                })
              }}
            </dd>
          </div>
        </dl>

        <q-expansion-item
          class="monte-carlo__expansion"
          header-class="monte-carlo__expansion-header"
          :label="t('whatIf.strategy.monteCarlo.assumptions.title')"
        >
          <div class="monte-carlo__limitations app-caption">
            <p>
              {{
                t(
                  result.linkedPortfolio
                    ? 'whatIf.strategy.retirement.monteCarlo.assumptionLinked'
                    : 'whatIf.strategy.retirement.monteCarlo.assumptionFixed',
                )
              }}
            </p>
            <p>{{ t('whatIf.strategy.retirement.monteCarlo.assumptionSuccess') }}</p>
            <p>{{ t('whatIf.strategy.monteCarlo.assumptions.independence') }}</p>
            <p>{{ t('whatIf.strategy.retirement.monteCarlo.assumptionLimits') }}</p>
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
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import StrategyMonteCarloChart from '@/components/what-if/StrategyMonteCarloChart.vue'
import { useMonteCarloSimulation } from '@/composables/useMonteCarloSimulation'
import { formatCurrency } from '@/utils/formatters'
import { DEFAULT_MONTE_CARLO_SIMULATIONS } from '../../../functions/shared/plan/monte-carlo.js'

const props = defineProps({
  modelValue: Boolean,
  // { workspaceId, memberId, simulation }: see useMonteCarloSimulation. `simulation.kind` is
  // 'retirement'.
  inputs: { type: Object, required: true },
  scenarioName: { type: String, required: true },
  // Calendar year in which retirement starts.
  startYear: { type: Number, required: true },
  years: { type: Number, required: true },
  // Deterministic portfolio at the start of each year plus the final one, for the same inputs.
  deterministicValues: { type: Array, required: true },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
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

const simulationCount = new Intl.NumberFormat('en').format(DEFAULT_MONTE_CARLO_SIMULATIONS)
const subtitle = computed(() =>
  t('whatIf.strategy.retirement.monteCarlo.subtitle', {
    scenario: props.scenarioName,
    year: props.startYear,
    years: props.years,
    count: simulationCount,
  }),
)

// One point per year: the portfolio at the start of the year, and the last one at the end of
// retirement. The chart reads `month` to place each point in its calendar year.
const chartPoints = computed(() =>
  (result.value?.portfolio ?? []).map((point, index) => ({ ...point, month: index * 12 })),
)

const firstGapText = computed(() => {
  const gap = result.value?.medianFirstGapYear
  if (gap == null) return t('whatIf.strategy.retirement.kpi.noGap')
  return t('whatIf.strategy.retirement.monteCarlo.firstGapValue', {
    year: props.startYear + gap - 1,
    share: formatProbability(1 - result.value.successProbability),
  })
})

function formatNumber(value) {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
}

// A finite sample never justifies printing a rounded certainty.
function formatProbability(probability) {
  if (probability > 0 && probability < 0.01) return t('whatIf.strategy.monteCarlo.belowOnePercent')
  if (probability < 1 && probability > 0.99) return t('whatIf.strategy.monteCarlo.aboveNinetyNine')
  return `${Math.round(probability * 100)}%`
}
</script>
