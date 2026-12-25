<template>
  <q-page class="retirement-page">
    <main class="retirement-shell">
      <div v-if="loading" class="page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('retirement.loading') }}</span>
      </div>
      <div v-else-if="error" class="page-state">
        <q-icon name="cloud_off" size="2rem" />
        <strong>{{ t('retirement.error') }}</strong>
        <q-btn
          color="primary"
          unelevated
          no-caps
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </div>
      <div v-else-if="!hasScenario" class="page-state">
        <q-icon name="route" size="2rem" />
        <strong>{{ t('retirement.noScenario') }}</strong>
        <q-btn
          color="primary"
          unelevated
          no-caps
          :label="t('retirement.openStrategy')"
          :to="strategyRoute"
        />
      </div>
      <template v-else>
        <AppPageHeader
          :title="t('retirement.title')"
          :subtitle="t('retirement.tagline')"
          :back-label="t('navigation.plan')"
          :back-to="{ name: 'plan', params: { workspaceId } }"
        />

        <div class="retirement-overview">
          <AppCard>
            <div class="overview-section-heading">
              <h2 class="app-card-title">{{ t('retirement.settings.title') }}</h2>
            </div>
            <div class="retirement-settings-content">
              <RetirementSettings
                v-if="retirementPlan?.status === 'ready'"
                :plan="retirementPlan"
                :state="retirementState"
                :scenario-id="scenario.id"
                :scenario-options="scenarioOptions"
                @select-scenario="selectedScenarioId = $event"
                @update="updateRetirement"
                @reset-field="resetRetirementField"
                @reset-all="resetRetirement"
              />
              <div v-else class="retirement-unavailable">
                <q-select
                  :model-value="scenario.id"
                  :options="scenarioOptions"
                  emit-value
                  map-options
                  outlined
                  dense
                  options-dense
                  :label="t('retirement.settings.accumulationScenario')"
                  @update:model-value="selectedScenarioId = $event"
                />
                <p class="app-caption">
                  {{ t(`retirement.unavailable.${retirementPlan?.reason || 'invalid'}`) }}
                </p>
                <InlineValueEdit
                  :value="retirementPlan?.year ?? 0"
                  :label="t('retirement.year')"
                  :parse="parseRetirementYear"
                  :step="1"
                  inputmode="numeric"
                  @save="updateRetirement({ retirementYear: $event })"
                >
                  <strong class="app-row-value">{{ retirementPlan?.year ?? '—' }}</strong>
                  <q-icon name="edit" aria-hidden="true" />
                </InlineValueEdit>
                <q-btn
                  flat
                  dense
                  no-caps
                  color="primary"
                  :label="t('retirement.resetAll')"
                  @click="resetRetirement"
                />
              </div>

              <RetirementFinancialAssumptions
                class="retirement-financial"
                :scenario="scenario"
                :strategy-simulation="strategySimulation"
                :strategy-route="strategyRoute"
              />
            </div>
          </AppCard>

          <template v-if="retirementPlan?.status === 'ready'">
            <AppCard>
              <div class="overview-section-heading">
                <h2 class="app-card-title">{{ t('retirement.outcomes.title') }}</h2>
              </div>
              <RetirementOutcomes :plan="retirementPlan" />
            </AppCard>

            <AppCard>
              <div class="overview-section-heading">
                <h2 class="app-card-title">{{ t('retirement.projection.title') }}</h2>
                <q-btn
                  outline
                  dense
                  no-caps
                  no-wrap
                  color="primary"
                  icon="insights"
                  :label="t('whatIf.strategy.monteCarlo.action')"
                  @click="openRetirementMonteCarlo"
                />
              </div>
              <RetirementProjection :plan="retirementPlan" />
            </AppCard>
          </template>
        </div>
      </template>
    </main>

    <RetirementMonteCarloDialog
      v-if="retirementMonteCarloMounted && retirementPlan?.status === 'ready'"
      v-model="retirementMonteCarloOpen"
      :inputs="retirementMonteCarloInputs"
      :scenario-name="scenario.name"
      :start-year="retirementPlan.year"
      :years="retirementPlan.result.inputs.years"
      :deterministic-values="retirementDeterministicPortfolio"
    />
  </q-page>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import RetirementFinancialAssumptions from '@/components/retirement/RetirementFinancialAssumptions.vue'
import RetirementOutcomes from '@/components/retirement/RetirementOutcomes.vue'
import RetirementProjection from '@/components/retirement/RetirementProjection.vue'
import RetirementSettings from '@/components/retirement/RetirementSettings.vue'
import { useRetirementPlan } from '@/composables/useRetirementPlan'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { defaultStrategyScenario } from '../../functions/shared/plan/what-if.js'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'

const RetirementMonteCarloDialog = defineAsyncComponent(
  () => import('@/components/retirement/RetirementMonteCarloDialog.vue'),
)

const { t } = useI18n()
const model = useFinancialModel()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const whatIfStore = useWhatIfStore()
const { workspaceId } = useWorkspaceContext()
const pageError = ref(null)

const loading = computed(
  () =>
    model.isPending.value || assetsStore.loading || whatIfStore.loading || liabilitiesStore.loading,
)
const error = computed(
  () =>
    pageError.value ||
    assetsStore.error ||
    whatIfStore.error ||
    (model.hasError.value ? model.error.value || true : null),
)

// The accumulation scenario is local to this page: choosing one never changes the active scenario
// of Your Strategy. Until the user chooses, the active one is used.
const selectedScenarioId = ref(null)
const scenarios = computed(() => whatIfStore.config.scenarios)
const scenario = computed(
  () =>
    scenarios.value.find(({ id }) => id === selectedScenarioId.value) ||
    scenarios.value.find(({ id }) => id === whatIfStore.config.activeScenarioId) ||
    scenarios.value[0],
)
const scenarioOptions = computed(() =>
  scenarios.value.map(({ id, name }) => ({ value: id, label: name })),
)
// A workspace that has not saved its first scenario only has the built-in default.
const hasScenario = computed(
  () => isDemoWorkspaceId(workspaceId.value) || scenario.value.id !== defaultStrategyScenario.id,
)
const strategyRoute = computed(() => ({
  name: 'what-if-strategy',
  params: { workspaceId: workspaceId.value },
}))

const {
  projection: { strategySimulation },
  state: retirementState,
  update: updateRetirement,
  resetField: resetRetirementField,
  resetAll: resetRetirement,
  plan: retirementPlan,
  monteCarloInputs: retirementMonteCarloInputs,
  deterministicPortfolio: retirementDeterministicPortfolio,
} = useRetirementPlan({
  scenario: () => scenario.value,
  translate: t,
  enabled: () => hasScenario.value && !loading.value && !error.value,
})
function parseRetirementYear(raw) {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  return Number.isInteger(value) ? value : null
}

const retirementMonteCarloMounted = ref(false)
const retirementMonteCarloOpen = ref(false)
function openRetirementMonteCarlo() {
  retirementMonteCarloMounted.value = true
  retirementMonteCarloOpen.value = true
}
// The dialog belongs to a ready retirement plan: an invalid year closes it.
watch(
  () => retirementPlan.value?.status === 'ready',
  (available) => {
    if (!available) retirementMonteCarloOpen.value = false
  },
)

// Another workspace never inherits the scenario chosen here.
watch(workspaceId, () => {
  selectedScenarioId.value = null
  retirementMonteCarloOpen.value = false
})
watch(workspaceId, () => prepare(), { immediate: true })

async function prepare(force = false) {
  pageError.value = null
  try {
    await Promise.all([
      model.ensureLoaded(workspaceId.value, { force }),
      whatIfStore.load(workspaceId.value, force),
    ])
  } catch (loadError) {
    pageError.value = loadError
  }
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.retirement-page {
  @include financial-page;
}
.retirement-shell {
  @include financial-shell;
  max-width: 80rem;
}
.page-state {
  display: grid;
  place-items: center;
  align-content: center;
  gap: 0.75rem;
  min-height: 28rem;
  color: var(--color-copy);
  text-align: center;
}
.retirement-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  margin-top: 0.75rem;
}
.overview-section-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}
.overview-section-heading h2 {
  margin: 0;
}
.retirement-settings-content {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: var(--space-6);
  margin-top: var(--space-4);
}
.retirement-financial {
  padding-left: var(--space-6);
  border-left: 1px solid var(--color-line);
}
.retirement-unavailable {
  display: grid;
  align-content: start;
  gap: var(--space-3);
}

@media (max-width: bp.$md-max) {
  .retirement-settings-content {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
  }
  .retirement-financial {
    padding: var(--space-4) 0 0;
    border-left: 0;
    border-top: 1px solid var(--color-line);
  }
}
</style>
