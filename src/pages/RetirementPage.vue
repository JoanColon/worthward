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
        >
          <template v-if="retirementPlan?.status === 'ready'" #actions>
            <q-btn
              outline
              no-caps
              color="primary"
              icon="tune"
              :label="t('retirement.settings.financialAssumptions')"
              @click="openFinancial()"
            />
          </template>
        </AppPageHeader>

        <SimulationIssues :issues="issues" />

        <div class="retirement-overview">
          <template v-if="retirementPlan?.status === 'ready'">
            <AppCard compact>
              <RetirementOutcomes :plan="retirementPlan" />
            </AppCard>

            <div class="retirement-main">
              <AppCard padded :title="t('retirement.projection.title')">
                <template #actions>
                  <AppPeriodSwitch
                    v-model="chartView"
                    variant="compact"
                    :options="chartViewOptions"
                    :aria-label="t('retirement.chart.view.label')"
                  />
                </template>
                <RetirementProjection :plan="retirementPlan" :view="chartView" />
              </AppCard>

              <AppCard padded :title="t('retirement.settings.title')">
                <template #actions>
                  <q-btn
                    flat
                    dense
                    no-caps
                    color="primary"
                    icon="restart_alt"
                    :label="t('retirement.reset')"
                    @click="resetRetirement"
                  />
                </template>
                <RetirementSettings
                  :plan="retirementPlan"
                  :state="retirementState"
                  :scenario-id="scenario.id"
                  :scenario-options="scenarioOptions"
                  @select-scenario="selectedScenarioId = $event"
                  @update="updateRetirement"
                  @reset-field="resetRetirementField"
                  @manage-income="openFinancial('income')"
                />
              </AppCard>
            </div>

            <AppCard padded>
              <RetirementDetails :plan="retirementPlan" />
            </AppCard>

            <RetirementFinancialAssumptionsDialog
              v-model="financialOpen"
              :plan="retirementPlan"
              :state="retirementState"
              :strategy-route="strategyRoute"
              :initial-tab="financialTab"
              @update="updateRetirement"
              @reset-field="resetRetirementField"
              @reset-all="resetRetirement"
              @set-class="setClassValue"
              @toggle-source="toggleSource"
              @save-source="saveSource"
              @restore-source="setSourceOverride($event, null)"
              @remove-source="removeCustomSource"
            />
          </template>

          <AppCard v-else padded :title="t('retirement.settings.title')">
            <div class="retirement-unavailable">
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
              <div v-for="row in manualStartRows" :key="row.field" class="retirement-manual-row">
                <span class="app-body">{{ row.label }}</span>
                <InlineValueEdit
                  :value="retirementState[row.field] ?? 0"
                  :label="row.label"
                  :prefix="currencySymbol"
                  :step="1"
                  :parse="row.parse"
                  :invalid-message="row.invalidMessage"
                  @save="updateRetirement({ [row.field]: $event })"
                >
                  <strong class="app-row-title">{{
                    retirementState[row.field] == null
                      ? '—'
                      : formatCurrency(retirementState[row.field])
                  }}</strong>
                  <q-icon name="edit" aria-hidden="true" />
                </InlineValueEdit>
              </div>
              <q-btn
                flat
                dense
                no-caps
                color="primary"
                :label="t('retirement.resetAll')"
                @click="resetRetirement"
              />
            </div>
          </AppCard>
        </div>
      </template>
    </main>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import RetirementDetails from '@/components/retirement/RetirementDetails.vue'
import RetirementFinancialAssumptionsDialog from '@/components/retirement/RetirementFinancialAssumptionsDialog.vue'
import RetirementOutcomes from '@/components/retirement/RetirementOutcomes.vue'
import RetirementProjection from '@/components/retirement/RetirementProjection.vue'
import RetirementSettings from '@/components/retirement/RetirementSettings.vue'
import SimulationIssues from '@/components/financial/SimulationIssues.vue'
import { useRetirementPlan } from '@/composables/useRetirementPlan'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { defaultStrategyScenario } from '../../functions/shared/plan/what-if.js'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { moneyAtLeast } from '@/domain/financial/retirement-plan'
import { currencySymbol, formatCurrency } from '@/utils/formatters'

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
  state: retirementState,
  update: updateRetirement,
  resetField: resetRetirementField,
  resetAll: resetRetirement,
  setClassValue,
  setSourceOverride,
  saveCustomSource,
  removeCustomSource,
  plan: retirementPlan,
  issues,
} = useRetirementPlan({
  scenario: () => scenario.value,
  enabled: () => hasScenario.value && !loading.value && !error.value,
})
// What a source of the model overrides, rebuilt from its row so an edit never loses another one.
function modelOverride(row) {
  const override = { enabled: row.enabled }
  if (!row.linked.amount) override.amount = row.amount
  if (!row.linked.growthPercent) override.growthPercent = row.growthPercent
  if (row.startYear != null) override.startYear = row.startYear
  if (row.endYear != null) override.endYear = row.endYear
  return override
}
const sourceRow = (id) => retirementPlan.value?.sources.find((row) => row.id === id)

function toggleSource({ id, origin, enabled }) {
  const row = sourceRow(id)
  if (origin === 'custom') saveCustomSource({ ...row, enabled })
  else setSourceOverride(id, { ...modelOverride(row), enabled })
}

function saveSource(edit) {
  if (edit.origin === 'custom') {
    saveCustomSource({
      id: edit.id,
      type: edit.type,
      name: edit.name,
      amount: edit.amount,
      growthPercent: edit.growthPercent,
      startYear: edit.startYear,
      endYear: edit.endYear,
      enabled: sourceRow(edit.id)?.enabled ?? true,
    })
    return
  }
  const row = sourceRow(edit.id)
  const override = modelOverride(row)
  if (edit.amount !== row.amount) override.amount = edit.amount
  if (edit.growthPercent !== row.growthPercent) override.growthPercent = edit.growthPercent
  for (const key of ['startYear', 'endYear']) {
    if (edit[key] == null) delete override[key]
    else override[key] = edit[key]
  }
  setSourceOverride(edit.id, override)
}

// Without a viable accumulation, the retirement starts from three amounts of the user. A Cost of Life
// below the debt payments only needs that one corrected.
const manualStartRows = computed(() => {
  const { reason, minimumAnnualCost = 0 } = retirementPlan.value || {}
  const cost = {
    field: 'annualCost',
    label: t('retirement.settings.costOfLife'),
    parse: moneyAtLeast(minimumAnnualCost),
    invalidMessage:
      minimumAnnualCost > 0
        ? t('retirement.settings.costOfLifeMinimum', { minimum: formatCurrency(minimumAnnualCost) })
        : undefined,
  }
  if (reason === 'costBelowDebtPayments') return [cost]
  if (reason !== 'notViable') return []
  return [
    { field: 'startingPortfolio', label: t('retirement.startingPortfolio') },
    { field: 'startingCash', label: t('retirement.startingCash') },
    cost,
  ]
})

function parseRetirementYear(raw) {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  return Number.isInteger(value) ? value : null
}

const financialOpen = ref(false)
const financialTab = ref('returns')
function openFinancial(tab = 'returns') {
  financialTab.value = tab
  financialOpen.value = true
}

// Only changes what the chart draws.
const chartView = ref('funding')
const chartViewOptions = computed(() => [
  { value: 'funding', label: t('retirement.chart.view.funding') },
  { value: 'wealth', label: t('retirement.chart.view.wealth') },
])

// Another workspace never inherits the scenario chosen here.
watch(workspaceId, () => {
  selectedScenarioId.value = null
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
/* The header buttons make the card header taller than its title: a tighter gap below it. */
.retirement-main {
  --card-gap: var(--space-2);
  display: grid;
  grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
  gap: 1rem;
  align-items: stretch;
}
.retirement-main > :deep(.app-card) {
  display: flex;
  flex-direction: column;
}
.retirement-unavailable {
  display: grid;
  align-content: start;
  gap: var(--space-3);
}
.retirement-manual-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

@media (max-width: bp.$md-max) {
  .retirement-main {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
