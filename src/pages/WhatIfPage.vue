<template>
  <q-page class="what-if-page">
    <main class="what-if-shell">
      <div v-if="loading" class="state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('whatIf.loading') }}</span>
      </div>
      <section v-else-if="error" class="state">
        <q-icon name="cloud_off" size="2rem" />
        <h1>{{ t('whatIf.errors.loadTitle') }}</h1>
        <p>{{ t('whatIf.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </section>
      <template v-else>
        <AppPageHeader
          :title="t('whatIf.title')"
          :subtitle="t('whatIf.subtitle')"
          :back-label="t('navigation.plan')"
          :back-to="{ name: 'plan', params: { workspaceId } }"
        />

        <AppCard class="simulator-card">
          <div class="simulator-controls">
            <div class="simulator-spending">
              <div class="spending-summary">
                <div class="spending-label">
                  <h2 class="app-card-title">{{ t('whatIf.discretionary.title') }}</h2>
                  <q-btn
                    flat
                    round
                    dense
                    size="sm"
                    icon="info_outline"
                    :aria-label="t('whatIf.discretionary.infoAction')"
                    @click="discretionaryInfoOpen = true"
                  />
                </div>
                <strong class="app-kpi-value-secondary">
                  {{ formatCurrency(simulation.monthlyDiscretionary)
                  }}<small class="app-kpi-supporting">{{ t('whatIf.perMonth').trim() }}</small>
                </strong>
                <small class="app-card-subtitle">{{ t('whatIf.discretionary.description') }}</small>
              </div>
              <div class="reduction-control">
                <span class="app-kpi-supporting">{{ t('whatIf.discretionary.reduceTitle') }}</span>
                <div
                  class="reduction-options"
                  role="group"
                  :aria-label="t('whatIf.reduction.title')"
                >
                  <button
                    v-for="percentage in reductionOptions"
                    :key="percentage"
                    type="button"
                    :class="{ selected: presetSelected(percentage) }"
                    :aria-pressed="presetSelected(percentage)"
                    @click="saveReduction(percentage)"
                  >
                    {{ percentage }}%
                  </button>
                  <button
                    type="button"
                    :class="{ selected: customReductionSelected }"
                    :aria-pressed="customReductionSelected"
                    aria-haspopup="dialog"
                    @click="customDialogOpen = true"
                  >
                    {{ customSelectionLabel }}
                  </button>
                </div>
              </div>
            </div>

            <div class="simulator-result">
              <span class="app-kpi-supporting">{{ t('whatIf.result.label') }}</span>
              <strong class="app-kpi-value app-tone-positive">
                +{{ formatCurrency(simulation.extraSavings)
                }}<small class="app-kpi-supporting">{{ t('whatIf.perMonth').trim() }}</small>
              </strong>
              <span class="app-caption">{{ t('whatIf.result.baseline') }}</span>
            </div>
          </div>

          <p v-if="unclassifiedMonthly > 0" class="notice">
            <q-btn
              flat
              round
              dense
              size="sm"
              icon="info_outline"
              :aria-label="t('whatIf.discretionary.unclassifiedAction')"
              @click="unclassifiedInfoOpen = true"
            />
            {{
              t('whatIf.discretionary.unclassified', {
                amount: formatCurrency(unclassifiedMonthly),
              })
            }}
          </p>
          <p v-if="simulation.simulatedSavingsCapacity <= 0" class="break-even">
            <template v-if="breakEvenReachable">
              {{
                t('whatIf.breakEven.reductionNeeded', {
                  percentage: simulation.breakEvenReductionPercent,
                })
              }}
            </template>
            <template v-else>{{ t('whatIf.breakEven.notReachable') }}</template>
          </p>
        </AppCard>

        <section v-if="showScenarios" class="comparison-section">
          <div class="comparison-heading">
            <h2 class="app-section-title">
              {{ t('whatIf.compare.title', { amount: formatCurrency(simulation.extraSavings) }) }}
            </h2>
            <p class="app-card-subtitle">{{ t('whatIf.compare.description') }}</p>
          </div>

          <div class="scenario-grid">
            <AppCard tag="article" class="scenario-card investment-card">
              <span class="scenario-heading">
                <span class="scenario-icon invest"><q-icon name="trending_up" /></span>
                <span class="scenario-copy">
                  <strong class="app-card-title">{{ t('whatIf.invest.cardTitle') }}</strong>
                  <span class="app-card-subtitle">{{
                    t('whatIf.invest.incrementalDescription')
                  }}</span>
                </span>
              </span>
              <span class="scenario-outcome">
                <span class="impact-main">
                  <strong class="app-kpi-value-secondary"
                    >+{{ formatCurrency(featuredInvestment.difference) }}</strong
                  >
                  <small class="app-kpi-supporting">{{
                    t('whatIf.invest.inYears', { years: featuredInvestment.years })
                  }}</small>
                </span>
                <span class="impact-footer app-caption">
                  <span>{{ t('whatIf.invest.totalProjectedLabel') }}</span>
                  <strong class="app-row-title">{{
                    formatCurrency(featuredInvestment.projectedValue)
                  }}</strong>
                </span>
              </span>
            </AppCard>

            <AppCard v-if="selectedDebt" tag="article" class="scenario-card debt-card">
              <span class="scenario-heading">
                <span class="scenario-icon debt"><q-icon name="home" /></span>
                <span class="scenario-copy">
                  <span class="debt-title">
                    <strong class="app-card-title">{{ t('whatIf.debt.title') }}</strong>
                    <q-btn
                      flat
                      round
                      dense
                      size="sm"
                      icon="info_outline"
                      :aria-label="t('whatIf.debt.infoTitle')"
                      @click="debtInfoOpen = true"
                    />
                  </span>
                  <span class="app-card-subtitle">{{
                    t('whatIf.debt.incrementalDescription')
                  }}</span>
                </span>
              </span>
              <span class="scenario-outcome debt-outcome">
                <template v-if="debtPayoff">
                  <span class="impact-main">
                    <strong class="app-kpi-value-secondary">{{
                      formatDuration(debtPayoff.accelerated.monthsEarlier)
                    }}</strong>
                    <small
                      v-if="debtPayoff.accelerated.monthsEarlier > 0"
                      class="app-kpi-supporting"
                      >{{ t('whatIf.strategy.earlierThanPlanned') }}</small
                    >
                    <small class="app-kpi-supporting debt-saving">{{
                      t('whatIf.debt.interestSaved', {
                        amount: formatCurrency(debtPayoff.accelerated.interestSaved),
                      })
                    }}</small>
                  </span>
                  <span class="impact-footer app-caption">
                    <q-icon name="calendar_month" />
                    <span>{{ t('whatIf.debt.newPayoffLabel') }}</span>
                    <strong class="app-row-title">{{
                      formatMonthYear(debtPayoff.accelerated.payoffDate)
                    }}</strong>
                  </span>
                </template>
                <span v-else class="impact-main impact-main--full">
                  <strong class="app-kpi-value-secondary">{{
                    t('whatIf.debt.modelUnavailable')
                  }}</strong>
                  <small class="app-kpi-supporting">{{ t('whatIf.debt.fallbackInfo') }}</small>
                </span>
              </span>
            </AppCard>

            <AppCard v-if="safetyImpact" tag="article" class="scenario-card cash-card">
              <span class="scenario-heading">
                <span class="scenario-icon cash"><q-icon name="health_and_safety" /></span>
                <span class="scenario-copy">
                  <strong class="app-card-title">{{ t('whatIf.cash.cardTitle') }}</strong>
                  <span class="app-card-subtitle">{{
                    t('whatIf.cash.incrementalDescription')
                  }}</span>
                </span>
              </span>
              <span class="scenario-outcome cash-outcome">
                <span class="impact-main">
                  <strong v-if="safetyImpact.alreadyFunded" class="app-kpi-value-secondary">{{
                    t('whatIf.cash.alreadyFunded')
                  }}</strong>
                  <strong v-else class="app-kpi-value-secondary"
                    >+{{ formatSafetyMonths(safetyImpact.additionalSafetyMonths) }}</strong
                  >
                  <small class="app-kpi-supporting">{{
                    safetyImpact.alreadyFunded
                      ? t('whatIf.cash.fundedContext')
                      : t('whatIf.cash.additionalSafety')
                  }}</small>
                  <span
                    class="financial-progress safety-progress"
                    role="progressbar"
                    :aria-label="t('whatIf.cash.cardTitle')"
                    aria-valuemin="0"
                    aria-valuemax="12"
                    :aria-valuenow="safetyMeterMonths"
                    :style="{ '--financial-progress-value': (safetyMeterMonths / 12) * 100 }"
                  >
                    <i />
                  </span>
                </span>
                <span class="impact-footer app-caption">
                  <q-icon name="lightbulb_outline" />
                  <span>{{
                    safetyImpact.alreadyFunded
                      ? t('whatIf.cash.useElsewhere')
                      : t('whatIf.cash.safetyComparison', {
                          scenario: formatSafetyMonths(safetyImpact.scenarioSafetyMonths),
                          baseline: formatSafetyMonths(safetyImpact.baselineSafetyMonths),
                        })
                  }}</span>
                </span>
              </span>
            </AppCard>
          </div>
        </section>
      </template>
    </main>

    <WhatIfDiscretionaryDialog
      v-model="customDialogOpen"
      :entries="discretionaryEntries"
      :selected-ids="config.discretionaryExpenseIds"
      :saving="whatIfStore.saving"
      @apply="applyCustomSelection"
    />

    <q-dialog v-model="discretionaryInfoOpen" :position="$q.screen.lt.sm ? 'bottom' : undefined">
      <q-card class="app-info-dialog responsive-info-card">
        <span class="info-sheet-handle" aria-hidden="true" />
        <q-card-section class="app-info-heading">
          <h2>{{ t('whatIf.discretionary.infoTitle') }}</h2>
          <q-btn v-close-popup flat round dense icon="close" :aria-label="t('common.close')" />
        </q-card-section>
        <q-card-section class="app-info-copy">
          <p>{{ t('whatIf.discretionary.description') }}</p>
        </q-card-section>
      </q-card>
    </q-dialog>

    <q-dialog v-model="unclassifiedInfoOpen" :position="$q.screen.lt.sm ? 'bottom' : undefined">
      <q-card class="app-info-dialog responsive-info-card">
        <span class="info-sheet-handle" aria-hidden="true" />
        <q-card-section class="app-info-heading">
          <h2>{{ t('whatIf.discretionary.unclassifiedTitle') }}</h2>
          <q-btn v-close-popup flat round dense icon="close" :aria-label="t('common.close')" />
        </q-card-section>
        <q-card-section class="app-info-copy">
          <p>
            {{
              t('whatIf.discretionary.unclassified', {
                amount: formatCurrency(unclassifiedMonthly),
              })
            }}
          </p>
        </q-card-section>
      </q-card>
    </q-dialog>

    <q-dialog v-model="debtInfoOpen" :position="$q.screen.lt.sm ? 'bottom' : undefined">
      <q-card class="app-info-dialog responsive-info-card">
        <span class="info-sheet-handle" aria-hidden="true" />
        <q-card-section class="app-info-heading">
          <h2>{{ t('whatIf.debt.infoTitle') }}</h2>
          <q-btn v-close-popup flat round dense icon="close" :aria-label="t('common.close')" />
        </q-card-section>
        <q-card-section class="app-info-copy">
          <p>{{ t('whatIf.debt.infoDescription') }}</p>
          <p v-if="debtPayoff">{{ t('whatIf.debt.modeledInfo') }}</p>
          <p v-else>{{ t('whatIf.debt.fallbackInfo') }}</p>
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import { getLiabilityCategory } from '@/config/liability-categories'
import {
  calculateScopedCashAnnualReturn,
  extractPositionLiabilities,
  modeledLiabilitiesForPositions,
} from '@/domain/financial/calculation-context'
import {
  calculateDebtPayoffImpact,
  highestInterestModeledDebt,
} from '@/domain/financial/debt-payoff'
import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
  financialYearMonthCategoryValue,
  financialYearUnclassifiedExpenseValue,
} from '../../functions/shared/positions/annual-projection.js'
import {
  findLatestObservedPositionMonth,
  buildStrategyStartingPosition,
} from '../../functions/shared/plan/strategy-simulation.js'
import {
  calculateDebtScenario,
  calculateInvestmentContributionScenario,
  calculateSafetyCoverageScenario,
  calculateSavingsCapacityScenario,
} from '../../functions/shared/plan/what-if.js'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { resolveWorkspaceHasPro } from '@/domain/access/workspace-entitlements'
import { formatCurrency } from '@/utils/formatters'
import WhatIfDiscretionaryDialog from '@/components/what-if/WhatIfDiscretionaryDialog.vue'
import {
  listDiscretionaryExpenses,
  resolveDiscretionarySelection,
  resolveWhatIfSavingsInputs,
} from '../../functions/shared/plan/discretionary-expenses.js'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { DEMO_REFERENCE_DATE, isDemoWorkspaceId } from '@/domain/access/demo-workspace'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const model = useFinancialModel()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const scopeStore = useFinancialScopeStore()
const whatIfStore = useWhatIfStore()
const workspaceStore = useWorkspaceStore()
const entitlementsStore = useEntitlementsStore()
const discretionaryInfoOpen = ref(false)
const unclassifiedInfoOpen = ref(false)
const debtInfoOpen = ref(false)
const pageError = ref(null)
const reductionOptions = [0, 10, 25, 50]
const customDialogOpen = ref(false)
const workspaceId = computed(() => String(route.params.workspaceId))
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const workspaceHasPro = computed(() =>
  resolveWorkspaceHasPro(workspace.value, { now: entitlementsStore.now }),
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map(({ id }) => id))
const selectedMemberId = computed(() =>
  scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
)
const config = computed(() => whatIfStore.config)
const financialYear = computed(() => model.plan.value)
const positionMonth = computed(() => findLatestObservedPositionMonth(financialYear.value))
const loading = computed(
  () =>
    whatIfStore.loading || model.isPending.value || liabilitiesStore.loading || assetsStore.loading,
)
const error = computed(
  () =>
    pageError.value ||
    whatIfStore.error ||
    assetsStore.error ||
    (model.hasError.value ? model.error.value || true : null),
)
const annualCost = computed(() =>
  financialYearFlowValue(financialYear.value, 'expenses', selectedMemberId.value),
)
const annualAvailableIncome = computed(() =>
  financialYearAvailableIncomeValue(financialYear.value, selectedMemberId.value),
)
const annualDiscretionary = computed(() =>
  financialYearExpenseNecessityValue(financialYear.value, 'lifestyle', selectedMemberId.value),
)
const unclassifiedMonthly = computed(
  () => financialYearUnclassifiedExpenseValue(financialYear.value, selectedMemberId.value) / 12,
)
const discretionaryEntries = computed(() =>
  listDiscretionaryExpenses(financialYear.value, selectedMemberId.value),
)
const savingsInputs = computed(() =>
  resolveWhatIfSavingsInputs(config.value, discretionaryEntries.value),
)
const simulation = computed(() =>
  calculateSavingsCapacityScenario({
    availableIncome: annualAvailableIncome.value,
    costOfLife: annualCost.value,
    discretionary: annualDiscretionary.value,
    reductionPercent: savingsInputs.value.reductionPercent,
    extraMonthlySavings: savingsInputs.value.extraMonthlySavings,
  }),
)
const startingPosition = computed(() =>
  buildStrategyStartingPosition(financialYear.value, positionMonth.value, selectedMemberId.value),
)
const cash = computed(() =>
  financialYearMonthCategoryValue(
    financialYear.value,
    positionMonth.value,
    'assets',
    'cash',
    selectedMemberId.value,
  ),
)
const suggestedCashAnnualReturnPercent = computed(() =>
  calculateScopedCashAnnualReturn({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
    cashAssets: workspaceHasPro.value ? assetsStore.itemsForCategory('cash') : [],
  }),
)
const liabilities = computed(() =>
  extractPositionLiabilities(
    financialYear.value,
    positionMonth.value,
    selectedMemberId.value,
    liabilityCategoryName,
  ),
)
const modeledDebts = computed(() =>
  workspaceHasPro.value
    ? modeledLiabilitiesForPositions(
        liabilities.value,
        liabilitiesStore.itemsForCategory('mortgage'),
        selectedMemberId.value,
      )
    : [],
)
const recommendedDebt = computed(
  () =>
    highestInterestModeledDebt(modeledDebts.value) ||
    liabilities.value.find(({ categoryId }) => categoryId === 'mortgage') ||
    liabilities.value[0] ||
    null,
)
const selectedDebt = computed(() => recommendedDebt.value)
const safetyImpact = computed(() =>
  calculateSafetyCoverageScenario({
    cash: cash.value,
    currentMonthlyCost: simulation.value.monthlyCostOfLife,
    simulatedMonthlyCost: simulation.value.simulatedCostOfLife,
    currentMonthlySavings: simulation.value.currentSavingsCapacity,
    simulatedMonthlySavings: simulation.value.simulatedSavingsCapacity,
    cashAnnualReturnPercent: suggestedCashAnnualReturnPercent.value,
  }),
)
const safetyMeterMonths = computed(() =>
  Math.min(12, Math.max(0, Math.floor(safetyImpact.value?.scenarioSafetyMonths || 0))),
)
const investmentScenario = computed(() =>
  calculateInvestmentContributionScenario({
    monthlyContribution: simulation.value.simulatedSavingsCapacity,
    currentMonthlyContribution: simulation.value.currentSavingsCapacity,
    startingValue: startingPosition.value.investmentTotal,
  }),
)
const featuredInvestment = computed(
  () => investmentScenario.value.find(({ years }) => years === 20) || investmentScenario.value[0],
)
const debtScenario = computed(() => calculateDebtScenario(simulation.value.extraSavings))
const debtPayoff = computed(() =>
  calculateDebtPayoffImpact({
    liability: selectedDebt.value,
    extraMonthlyPayment: debtScenario.value.monthly,
    asOfDate: localToday(),
  }),
)
const showScenarios = computed(() => simulation.value.extraSavings > 0)
const breakEvenReachable = computed(
  () =>
    simulation.value.breakEvenReductionPercent != null &&
    simulation.value.breakEvenReductionPercent <= 100,
)
const hasExpenseSelection = computed(() => config.value.discretionaryExpenseIds.length > 0)
const customReductionSelected = computed(
  () =>
    hasExpenseSelection.value ||
    config.value.extraMonthlySavings > 0 ||
    !reductionOptions.includes(config.value.discretionaryReductionPercent),
)
// Saved expenses are resolved against the current model; a legacy percentage or direct amount (set
// before expense selection existed) keeps working until the user picks expenses or a preset.
const customSelectionLabel = computed(() => {
  if (hasExpenseSelection.value) {
    return formatCurrency(
      resolveDiscretionarySelection(
        discretionaryEntries.value,
        config.value.discretionaryExpenseIds,
      ).monthly,
    )
  }
  if (config.value.extraMonthlySavings > 0) return formatCurrency(config.value.extraMonthlySavings)
  if (!reductionOptions.includes(config.value.discretionaryReductionPercent)) {
    return `${config.value.discretionaryReductionPercent}%`
  }
  return t('whatIf.reduction.custom')
})
function presetSelected(percentage) {
  return !customReductionSelected.value && config.value.discretionaryReductionPercent === percentage
}
function liabilityCategoryName(categoryId) {
  return t(getLiabilityCategory(categoryId)?.nameKey || 'whatIf.debt.title')
}

watch(workspaceId, () => prepare(), { immediate: true })

async function prepare(force = false) {
  pageError.value = null
  try {
    await Promise.all([
      model.ensureLoaded(workspaceId.value, { force }),
      whatIfStore.load(workspaceId.value, force, { includeStrategy: false }),
    ])
  } catch (loadError) {
    pageError.value = loadError
  }
}

async function persist(changes) {
  try {
    await whatIfStore.saveSimulation(workspaceId.value, changes)
    return true
  } catch {
    $q.notify({ type: 'negative', message: t('whatIf.errors.save'), position: 'top' })
    return false
  }
}

function saveReduction(percentage) {
  persist({
    discretionaryReductionPercent: percentage,
    extraMonthlySavings: 0,
    discretionaryExpenseIds: [],
  })
}

async function applyCustomSelection(ids) {
  const saved = await persist({
    discretionaryReductionPercent: 0,
    extraMonthlySavings: 0,
    discretionaryExpenseIds: ids,
  })
  if (saved) customDialogOpen.value = false
}

function localToday() {
  if (isDemoWorkspaceId(workspaceId.value)) return DEMO_REFERENCE_DATE
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`
}

function formatDuration(months) {
  const total = Math.max(0, Number(months) || 0)
  if (!total) return t('whatIf.debt.noEarlier')
  const years = Math.floor(total / 12)
  const remainingMonths = total % 12
  if (!years) return t('liabilities.mortgage.durationMonths', { months: remainingMonths })
  if (!remainingMonths) return t('liabilities.mortgage.durationYears', { years })
  return t('liabilities.mortgage.duration', { years, months: remainingMonths })
}

function formatSafetyMonths(value) {
  return `${new Intl.NumberFormat('en-IE', { maximumFractionDigits: 1 }).format(value)} months`
}

function formatMonthYear(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`))
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.what-if-page {
  @include financial-page;
}

.what-if-shell {
  @include financial-shell;
}

.state {
  display: grid;
  place-items: center;
  gap: 0.75rem;
  min-height: 24rem;
  color: var(--color-copy);
  text-align: center;
}
.state h1,
.state p {
  margin: 0;
}

.simulator-card,
.comparison-section {
  margin-top: var(--page-section-gap);
}

// Controls and the savings KPI are two zones of one card; they stack on narrow screens.
.simulator-controls {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  align-items: center;
  gap: var(--space-6);
}

.simulator-spending {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}

.spending-summary,
.reduction-control {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}

.reduction-control {
  gap: var(--space-2);
}

.spending-label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.spending-label .q-btn,
.spending-summary small {
  color: var(--color-copy);
}

.spending-summary strong small,
.simulator-result strong small,
.scenario-outcome .impact-main strong small {
  margin-left: var(--space-2);
}

.simulator-result {
  display: grid;
  justify-items: center;
  gap: var(--space-2);
  min-width: 0;
  text-align: center;
}

.reduction-options {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-2);
}

.reduction-options button {
  min-height: 2.75rem;
  padding: var(--space-2) var(--space-1);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-button);
  background: var(--color-surface);
  color: var(--color-ink);
  font-size: var(--font-size-row-title);
  font-weight: var(--font-weight-semibold);
  cursor: pointer;
}

.reduction-options button.selected {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-surface);
}

.reduction-options button:focus-visible {
  @include focus-ring;
}

.notice,
.break-even {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: var(--space-4) 0 0;
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
  color: var(--color-copy);
  font-size: var(--font-size-caption);
}

.notice .q-btn {
  flex: 0 0 auto;
  min-width: 1.5rem;
  min-height: 1.5rem;
  margin: -0.25rem 0 0 -0.25rem;
  color: var(--color-copy);
}

.break-even {
  color: var(--color-danger);
  font-weight: var(--font-weight-semibold);
}

.comparison-section {
  display: grid;
  gap: var(--space-4);
}

.comparison-heading {
  display: grid;
  gap: var(--space-1);
}

.scenario-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--page-section-gap);
}

// Each card spans three shared rows (heading, result, footer) so the three
// alternatives align without fixed heights.
.scenario-card {
  display: grid;
  grid-row: span 3;
  grid-template-rows: subgrid;
  row-gap: 0;
  min-width: 0;
  color: var(--color-ink);
}

.scenario-outcome {
  display: contents;
}

.scenario-heading {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3);
}

.scenario-icon {
  display: grid;
  place-items: center;
  width: var(--icon-size-card);
  height: var(--icon-size-card);
  border-radius: var(--radius-button);
  font-size: 1.25rem;
}

.scenario-icon.cash {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}

.scenario-icon.invest {
  background: var(--color-blue-soft);
  color: var(--color-primary);
}

.scenario-icon.debt {
  background: var(--color-warning-soft);
  color: var(--color-warning);
}

.scenario-copy {
  display: grid;
  gap: var(--card-title-subtitle-gap);
  min-width: 0;
}

.debt-title {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

.debt-title .q-btn {
  color: var(--color-copy);
}

.impact-main {
  display: grid;
  align-content: start;
  gap: var(--space-2);
  min-width: 0;
  padding-block: var(--space-5);
}

.impact-main--full {
  grid-row: span 2;
}

.cash-outcome .impact-main > strong {
  color: var(--color-success-dark);
}

.debt-outcome .impact-main > strong {
  color: var(--color-warning-dark);
}

.debt-saving {
  color: var(--color-success-dark);
}

.safety-progress {
  --financial-progress-color: var(--color-chart-cash);

  margin-top: var(--space-2);
}

.impact-footer {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}

.impact-footer strong {
  margin-left: auto;
}

.impact-footer .q-icon {
  flex: 0 0 auto;
  color: var(--color-primary);
  font-size: 1rem;
}

.cash-outcome .impact-footer .q-icon {
  color: var(--color-success-dark);
}

@media (max-width: bp.$content-compact-max) {
  .simulator-controls,
  .scenario-grid {
    grid-template-columns: 1fr;
  }

  .simulator-result {
    justify-items: start;
    text-align: left;
  }
}
</style>
