<template>
  <q-page class="plan-page">
    <main class="plan-shell">
      <div v-if="loading" class="state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('plan.loading') }}</span>
      </div>
      <section v-else-if="error" class="state">
        <q-icon name="cloud_off" size="2rem" />
        <p>{{ t('plan.error') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="load(true)"
        />
      </section>

      <template v-else>
        <AppPageHeader
          :title="t('plan.title')"
          :back-label="t('navigation.backToWorkspaceHome')"
          :back-to="homeRoute"
        >
          <template #actions>
            <div class="plan-capacity">
              <span class="app-caption">{{
                monthlySavings < 0 ? t('plan.monthlyShortfall') : t('plan.monthlySavingsCapacity')
              }}</span>
              <p>
                <strong
                  :class="[
                    'app-kpi-value-secondary',
                    monthlySavings < 0 ? 'app-tone-negative' : 'plan-capacity__value',
                  ]"
                  >{{ formatCurrency(monthlySavings) }}</strong
                >
                <span
                  v-if="savingsRate !== null"
                  class="app-row-title"
                  :title="t('plan.savingsRate')"
                  ><span :class="savingsRate < 0 ? 'app-tone-negative' : 'app-tone-positive'"
                    >{{ savingsRate }}%</span
                  ></span
                >
              </p>
            </div>
          </template>
        </AppPageHeader>

        <section class="plan-actions" :aria-label="t('plan.actionsTitle')">
          <router-link :to="{ name: 'what-if', params: { workspaceId } }" class="plan-action">
            <header class="plan-action__header">
              <span class="plan-action__icon" aria-hidden="true"><q-icon name="tune" /></span>
              <div class="plan-action__copy">
                <h2 class="app-card-title">{{ t('plan.whatIf.title') }}</h2>
                <p class="app-card-subtitle">{{ t('plan.whatIf.tagline') }}</p>
              </div>
              <q-icon class="plan-action__arrow" name="arrow_forward" aria-hidden="true" />
            </header>
            <div class="plan-action__result">
              <span class="app-caption">{{ t('whatIf.result.label') }}</span>
              <p>
                <strong class="app-kpi-value-secondary app-tone-positive"
                  >+{{ formatCurrency(simulation.extraSavings) }}</strong
                >
                <span class="app-caption plan-action__per-month">{{ t('whatIf.perMonth') }}</span>
              </p>
            </div>
            <div class="plan-action__details">
              <ul class="plan-action__outcomes">
                <li v-for="item in whatIfOutcomes" :key="item.id" :class="item.id">
                  <q-icon :name="item.icon" aria-hidden="true" />
                  <span class="app-caption">{{ item.label }}</span>
                  <strong class="app-row-title">{{ item.result }}</strong>
                </li>
              </ul>
            </div>
            <span class="plan-action__cta">
              {{ t('plan.whatIf.action') }} <q-icon name="arrow_forward" />
            </span>
          </router-link>

          <router-link
            :to="{ name: 'what-if-strategy', params: { workspaceId } }"
            class="plan-action plan-action--strategy"
          >
            <header class="plan-action__header">
              <span class="plan-action__icon" aria-hidden="true"><q-icon name="route" /></span>
              <div class="plan-action__copy">
                <h2 class="app-card-title">{{ t('plan.strategy.title') }}</h2>
                <p class="app-card-subtitle">{{ t('plan.strategy.tagline') }}</p>
              </div>
              <q-icon class="plan-action__arrow" name="arrow_forward" aria-hidden="true" />
            </header>
            <template v-if="workspaceHasPro">
              <div class="plan-action__result">
                <span class="app-caption">{{
                  t('plan.strategy.projectedNetWorth', { years: activeScenario.horizonYears })
                }}</span>
                <p>
                  <strong class="app-kpi-value-secondary">{{
                    formatCurrency(strategySummary.netWorth)
                  }}</strong>
                </p>
              </div>
              <div class="plan-action__details">
                <ul class="plan-action__outcomes">
                  <li v-for="item in strategyOutcomes" :key="item.id" :class="item.id">
                    <q-icon :name="item.icon" aria-hidden="true" />
                    <span class="app-caption">{{ item.label }}</span>
                    <strong class="app-row-title">{{ item.result }}</strong>
                    <small v-if="item.hint" class="app-caption">{{ item.hint }}</small>
                  </li>
                </ul>
              </div>
            </template>
            <div v-else class="plan-action__locked">
              <span class="plan-action__icon" aria-hidden="true"><q-icon name="lock" /></span>
              <div class="plan-action__copy">
                <strong class="app-row-title">{{ t('pro.gate.title') }}</strong>
                <p class="app-card-subtitle">{{ t('pro.gate.description') }}</p>
              </div>
            </div>
            <span class="plan-action__cta">
              {{ t('plan.strategy.action') }} <q-icon name="arrow_forward" />
            </span>
          </router-link>

          <router-link
            :to="{ name: 'what-if-retirement', params: { workspaceId } }"
            class="plan-action plan-action--retirement"
          >
            <header class="plan-action__header">
              <span class="plan-action__icon" aria-hidden="true"
                ><q-icon name="beach_access"
              /></span>
              <div class="plan-action__copy">
                <h2 class="app-card-title">{{ t('plan.retirement.title') }}</h2>
                <p class="app-card-subtitle">{{ t('plan.retirement.tagline') }}</p>
              </div>
              <q-icon class="plan-action__arrow" name="arrow_forward" aria-hidden="true" />
            </header>
            <template v-if="workspaceHasPro && retirementSummary">
              <div class="plan-action__result">
                <span class="app-caption">{{ t('retirement.kpi.yearsFunded') }}</span>
                <p>
                  <strong class="app-kpi-value-secondary">{{
                    t('retirement.kpi.yearsFundedValue', {
                      funded: retirementSummary.yearsFullyFunded,
                      total: retirementSummary.totalYears,
                    })
                  }}</strong>
                </p>
              </div>
              <div class="plan-action__details">
                <ul class="plan-action__outcomes">
                  <li>
                    <q-icon name="payments" aria-hidden="true" />
                    <span class="app-caption">{{ t('retirement.kpi.initialIncome') }}</span>
                    <strong class="app-row-title">{{
                      formatCurrency(retirementSummary.initialAvailableIncome)
                    }}</strong>
                  </li>
                  <li>
                    <q-icon name="savings" aria-hidden="true" />
                    <span class="app-caption">{{ t('retirement.kpi.closing') }}</span>
                    <strong class="app-row-title">{{
                      formatCurrency(retirementSummary.closingPortfolio)
                    }}</strong>
                  </li>
                </ul>
              </div>
            </template>
            <div v-else-if="!workspaceHasPro" class="plan-action__locked">
              <span class="plan-action__icon" aria-hidden="true"><q-icon name="lock" /></span>
              <div class="plan-action__copy">
                <strong class="app-row-title">{{ t('pro.gate.title') }}</strong>
                <p class="app-card-subtitle">{{ t('pro.gate.description') }}</p>
              </div>
            </div>
            <span class="plan-action__cta">
              {{ t('plan.retirement.action') }} <q-icon name="arrow_forward" />
            </span>
          </router-link>
        </section>
        <p class="app-caption plan-disclaimer">{{ t('plan.projectionDisclaimer') }}</p>
      </template>
    </main>
  </q-page>
</template>

<script setup>
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import { liabilityCategoryName } from '@/config/liability-categories'
import {
  buildStrategyCalculationContext,
  calculateScopedCashAnnualReturn,
  extractPositionLiabilities,
  modeledLiabilitiesForPositions,
} from '@/domain/financial/calculation-context'
import { buildStrategySimulation } from '@/domain/financial/strategy-projection'
import {
  calculateDebtPayoffImpact,
  calculateStrategyDebtPayoff,
  highestInterestModeledDebt,
} from '@/domain/financial/debt-payoff'
import {
  currentFinancialMonth,
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../functions/shared/positions/annual-projection.js'
import {
  calculateInflationAdjustedCoverage,
  availableWealthOfPoint,
  findLatestObservedPositionMonth,
  simulateAllocationStrategy,
  buildStrategyStartingPosition,
  calculateStrategyNetWorthProjection,
} from '../../functions/shared/plan/strategy-simulation.js'
import { calculateSavingsRatePercent } from '../../functions/shared/positions/metrics.js'
import {
  listDiscretionaryExpenses,
  resolveWhatIfSavingsInputs,
} from '../../functions/shared/plan/discretionary-expenses.js'
import {
  calculateInvestmentContributionScenario,
  calculateSafetyCoverageScenario,
  calculateSavingsCapacityScenario,
} from '../../functions/shared/plan/what-if.js'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useRetirementPlan } from '@/composables/useRetirementPlan'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { resolveWorkspaceHasPro } from '@/domain/access/workspace-entitlements'
import { formatCurrency, formatDuration, formatMonthYear } from '@/utils/formatters'
import { financialMonthForWorkspace } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'

// Same semantic icons as Your Strategy's allocation summary.
const OUTCOME_ICONS = {
  cash: 'health_and_safety',
  invest: 'trending_up',
  debt: 'home',
  freedom: 'flight_takeoff',
}

const { t } = useI18n()
const model = useFinancialModel()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const whatIfStore = useWhatIfStore()
const entitlementsStore = useEntitlementsStore()
const { workspaceId, workspace, selectedMemberId } = useWorkspaceContext()
const pageError = ref(null)

const workspaceHasPro = computed(() =>
  resolveWorkspaceHasPro(workspace.value, { now: entitlementsStore.now }),
)
const financialYear = computed(() => model.plan.value)
const loading = computed(
  () =>
    model.isPending.value || whatIfStore.loading || liabilitiesStore.loading || assetsStore.loading,
)
const error = computed(
  () =>
    pageError.value ||
    whatIfStore.error ||
    assetsStore.error ||
    liabilitiesStore.error ||
    (model.hasError.value ? model.error.value || true : null),
)
const annualIncome = computed(() =>
  financialYearAvailableIncomeValue(financialYear.value, selectedMemberId.value),
)
const annualCostOfLife = computed(() =>
  financialYearFlowValue(financialYear.value, 'expenses', selectedMemberId.value),
)
const annualSavings = computed(() => annualIncome.value - annualCostOfLife.value)
const monthlySavings = computed(() => annualSavings.value / 12)
const savingsRate = computed(() =>
  calculateSavingsRatePercent(annualSavings.value, annualIncome.value),
)
const activeScenario = computed(
  () =>
    whatIfStore.config.scenarios.find(({ id }) => id === whatIfStore.config.activeScenarioId) ||
    whatIfStore.config.scenarios[0],
)
const positionMonth = computed(() =>
  findLatestObservedPositionMonth(
    financialYear.value,
    financialMonthForWorkspace(workspaceId.value, currentFinancialMonth()),
  ),
)
const startingPosition = computed(() =>
  buildStrategyStartingPosition(financialYear.value, positionMonth.value, selectedMemberId.value),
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
    (categoryId) => liabilityCategoryName(categoryId, t),
  ),
)
const modeledDebts = computed(() => {
  if (!workspaceHasPro.value) return []
  return modeledLiabilitiesForPositions(
    liabilities.value,
    liabilitiesStore.allItems,
    selectedMemberId.value,
  )
})
const strategySimulation = computed(() =>
  buildStrategySimulation({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
    scenario: activeScenario.value,
    cashAssets: workspaceHasPro.value ? assetsStore.itemsForCategory('cash') : [],
    realEstateAssets: workspaceHasPro.value ? assetsStore.itemsForCategory('real_estate') : [],
    asOfDate: financialAsOfDate(workspaceId.value),
    liabilityModels: workspaceHasPro.value ? liabilitiesStore.allItems : [],
    resolveCategoryName: (categoryId) => liabilityCategoryName(categoryId, t),
  }),
)
const strategyDebts = computed(() => strategySimulation.value.debts)
// What If never follows the debts of Your Strategy: it repays the highest-interest modeled
// debt and otherwise falls back to the first mortgage or liability, like the What If page.
const whatIfDebtModel = computed(
  () =>
    highestInterestModeledDebt(modeledDebts.value) ||
    liabilities.value.find(({ categoryId }) => categoryId === 'mortgage') ||
    liabilities.value[0] ||
    null,
)
const debtAvailable = computed(() => strategyDebts.value.length > 0)
const allocation = computed(() => strategySimulation.value.allocation)
const whatIfSavingsInputs = computed(() => {
  const { reductionPercent, extraMonthlySavings } = resolveWhatIfSavingsInputs(
    whatIfStore.config,
    listDiscretionaryExpenses(financialYear.value, selectedMemberId.value),
  )
  return { reductionPercent, extraMonthlySavings }
})
const simulation = computed(() =>
  calculateSavingsCapacityScenario({
    availableIncome: annualIncome.value,
    costOfLife: annualCostOfLife.value,
    discretionary: financialYearExpenseNecessityValue(
      financialYear.value,
      'lifestyle',
      selectedMemberId.value,
    ),
    ...whatIfSavingsInputs.value,
  }),
)
const projection = computed(() =>
  workspaceHasPro.value ? simulateAllocationStrategy(strategySimulation.value.input) : null,
)
// Same inputs as Your Strategy, so both pages show the same projected net worth and funded years.
const strategySummary = computed(() => {
  if (!projection.value) return { netWorth: 0, fundedYears: null }
  const context = buildStrategyCalculationContext({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
    cashAssets: assetsStore.itemsForCategory('cash'),
    realEstateAssets: assetsStore.itemsForCategory('real_estate'),
  })
  const { strategy } = projection.value
  const { points } = calculateStrategyNetWorthProjection({
    currentNetWorth: context.currentNetWorth,
    currentAssets: context.currentAssets,
    currentLiabilities: context.currentLiabilities,
    currentRealEstate: context.currentRealEstate,
    strategy,
    debtPlan: projection.value.debtPlan,
    realEstateAssets: context.modeledRealEstateAssets,
    asOfDate: financialAsOfDate(workspaceId.value),
  })
  const freedomMilestones = calculateMilestoneProgress({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
  }).filter(({ family, relevant }) => family === 'freedom' && relevant)
  const freedom = freedomMilestones.find(({ reached }) => !reached) || freedomMilestones.at(-1)
  let fundedYears = null
  if (freedom) {
    const finalPoint = strategy.points.at(-1)
    const horizonMonths = activeScenario.value.horizonYears * 12
    fundedYears = calculateInflationAdjustedCoverage({
      projectedValue: availableWealthOfPoint(finalPoint),
      // Cost of Life of the last month: it drops once every debt is repaid if the scenario saves them.
      currentPeriodCost: projection.value.monthlyCosts.at(-1) * 12,
      annualInflationPercent: activeScenario.value.inflationAnnualPercent,
      month: horizonMonths,
    })
  }
  return { netWorth: points.at(-1)?.value || 0, fundedYears }
})
const safetyImpact = computed(() =>
  calculateSafetyCoverageScenario({
    cash: startingPosition.value.cash,
    currentMonthlyCost: simulation.value.monthlyCostOfLife,
    simulatedMonthlyCost: simulation.value.simulatedCostOfLife,
    currentMonthlySavings: simulation.value.currentSavingsCapacity,
    simulatedMonthlySavings: simulation.value.simulatedSavingsCapacity,
    cashAnnualReturnPercent: suggestedCashAnnualReturnPercent.value,
  }),
)
const featuredInvestment = computed(() =>
  calculateInvestmentContributionScenario({
    monthlyContribution: simulation.value.simulatedSavingsCapacity,
    currentMonthlyContribution: simulation.value.currentSavingsCapacity,
    startingValue: startingPosition.value.investmentTotal,
  }).find(({ years }) => years === 20),
)
const whatIfDebtPayoff = computed(() =>
  calculateDebtPayoffImpact({
    liability: whatIfDebtModel.value,
    extraMonthlyPayment: simulation.value.extraSavings,
    asOfDate: financialAsOfDate(workspaceId.value),
  }),
)
const strategyDebtPayoff = computed(() =>
  calculateStrategyDebtPayoff({
    debts: strategyDebts.value,
    extraMonthlyPayment: monthlyFor(allocation.value.debt),
    asOfDate: financialAsOfDate(workspaceId.value),
  }),
)
const whatIfOutcomes = computed(() => [
  {
    id: 'cash',
    icon: OUTCOME_ICONS.cash,
    label: t('plan.whatIf.cashMilestone'),
    result: safetyOutcome(safetyImpact.value),
  },
  {
    id: 'invest',
    icon: OUTCOME_ICONS.invest,
    label: featuredInvestment.value
      ? t('plan.whatIf.additionalInvestments', { years: featuredInvestment.value.years })
      : t('whatIf.strategy.investments'),
    result: featuredInvestment.value
      ? `+${formatCurrency(featuredInvestment.value.difference)}`
      : '—',
  },
  {
    id: 'debt',
    icon: OUTCOME_ICONS.debt,
    label: t('plan.whatIf.debtFreeSooner'),
    result: debtOutcome(whatIfDebtPayoff.value, Boolean(whatIfDebtModel.value)),
  },
])
// Retirement Sustainability of the active scenario, with the same hypotheses its page opens with.
const { plan: retirementPlan } = useRetirementPlan({
  scenario: () => activeScenario.value,
  translate: t,
  enabled: () => workspaceHasPro.value && !loading.value && !error.value,
})
const retirementSummary = computed(() =>
  retirementPlan.value?.status === 'ready' ? retirementPlan.value.result.summary : null,
)
const strategyOutcomes = computed(() => {
  const payoffDate = strategyDebtPayoff.value.allPaidDate
  const hasPayoffDate = allocation.value.debt > 0 && debtAvailable.value && payoffDate
  // Debts exist, but none has a repayment model, so the strategy cannot repay any of them.
  const needsModel = !debtAvailable.value && liabilities.value.length > 0
  const deficit = strategySimulation.value.monthlySavingsDeficit
  return [
    ...(deficit > 0
      ? [
          {
            id: 'deficit',
            icon: 'warning_amber',
            label: t('plan.outcomes.deficitLabel'),
            result: formatCurrency(deficit),
            hint: t('plan.outcomes.deficitHint'),
          },
        ]
      : []),
    {
      id: 'cash',
      icon: OUTCOME_ICONS.cash,
      label: t('plan.strategy.projectedCash'),
      result: projection.value ? formatCurrency(projection.value.strategy.cash) : '—',
    },
    {
      id: 'freedom',
      icon: OUTCOME_ICONS.freedom,
      label: t('plan.strategy.freedom'),
      result:
        strategySummary.value.fundedYears == null
          ? '—'
          : t('whatIf.strategy.yearsValue', {
              years: new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(
                strategySummary.value.fundedYears,
              ),
            }),
    },
    {
      id: 'debt',
      icon: OUTCOME_ICONS.debt,
      label: t('plan.strategy.debtFreeDate'),
      result: hasPayoffDate
        ? formatMonthYear(payoffDate)
        : needsModel
          ? t('plan.outcomes.modelUnavailable')
          : debtAvailable.value
            ? t('plan.outcomes.notIncluded')
            : t('plan.outcomes.noDebt'),
      hint: needsModel ? t('whatIf.strategy.addRepaymentModel') : null,
    },
  ]
})
const homeRoute = computed(() => ({
  name: 'workspace-dashboard',
  params: { workspaceId: workspaceId.value },
}))

watch(
  [workspaceId, workspaceHasPro],
  ([nextWorkspaceId, nextHasPro], previous = []) => {
    const [previousWorkspaceId, previousHasPro] = previous
    const entitlementChanged =
      nextWorkspaceId === previousWorkspaceId && nextHasPro !== previousHasPro
    void load(entitlementChanged)
  },
  { immediate: true },
)

async function load(force = false) {
  pageError.value = null
  try {
    await Promise.all([
      model.ensureLoaded(workspaceId.value, { force }),
      whatIfStore.load(workspaceId.value, force, { includeStrategy: workspaceHasPro.value }),
    ])
  } catch (loadError) {
    pageError.value = loadError
  }
}

function monthlyFor(percent) {
  return (strategySimulation.value.monthlySavings * percent) / 100
}

function safetyOutcome(impact) {
  if (!impact) return '—'
  if (impact.alreadyFunded) return t('whatIf.cash.alreadyFunded')
  return `+${new Intl.NumberFormat('en-IE', { maximumFractionDigits: 1 }).format(
    impact.additionalSafetyMonths,
  )} months of safety`
}

function debtOutcome(payoff, hasDebt) {
  if (!hasDebt) return t('plan.outcomes.noDebt')
  if (!payoff?.accelerated?.payoffDate) return t('plan.outcomes.modelUnavailable')
  return formatDuration(payoff.accelerated.monthsEarlier, t)
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.plan-page {
  @include financial-page;
}
.plan-shell {
  @include financial-shell(wide);
}
.state {
  color: var(--color-copy);
}
.plan-capacity {
  display: grid;
  justify-items: end;
  gap: var(--space-1);
}
.plan-capacity p {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  margin: 0;
}
.plan-capacity__value {
  color: var(--color-primary-dark);
}
.plan-actions {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--page-section-gap);
  margin-top: var(--page-section-gap);
}
// The cards share four row tracks (header, result, details, CTA) so their
// sections align even when a tagline or an outcome wraps.
.plan-action {
  @include dashboard-card;
  display: grid;
  grid-row: span 4;
  grid-template-rows: subgrid;
  row-gap: 0;
  min-width: 0;
  padding: var(--card-padding);
  color: var(--color-ink);
  text-decoration: none;
  transition: border-color 160ms ease;
}
.plan-action:hover {
  border-color: color-mix(in srgb, var(--color-primary) 35%, var(--color-line));
}
.plan-action:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}
.plan-action__header,
.plan-action__locked {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}
.plan-action__copy {
  display: grid;
  gap: var(--card-title-subtitle-gap);
  min-width: 0;
}
.plan-action__copy :is(h2, p) {
  margin: 0;
}
.plan-action__icon {
  display: grid;
  place-items: center;
  flex: 0 0 var(--icon-size-card);
  width: var(--icon-size-card);
  height: var(--icon-size-card);
  border-radius: var(--radius-button);
  background: var(--color-blue-soft);
  color: var(--color-primary);
  font-size: 1.25rem;
}
.plan-action--strategy .plan-action__header .plan-action__icon {
  background: var(--color-purple-soft);
  color: var(--color-purple);
}
.plan-action--retirement .plan-action__header .plan-action__icon {
  background: var(--color-green-soft);
  color: var(--color-success);
}
.plan-action__result,
.plan-action__details,
.plan-action__locked {
  margin-top: var(--space-4);
}
.plan-action__locked {
  grid-row: span 2;
  align-items: flex-start;
}
.plan-action__result {
  display: grid;
  align-content: start;
  gap: var(--space-1);
}
.plan-action__result p {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--space-1);
  margin: 0;
}
.plan-action__details {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.plan-action__outcomes {
  display: grid;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.plan-action__outcomes li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: var(--space-3);
}
.plan-action__outcomes :is(strong, small) {
  grid-column: 2;
  overflow-wrap: anywhere;
}
.plan-action__outcomes .q-icon {
  grid-row: span 2;
  font-size: 1.25rem;
}
.plan-action__outcomes .cash .q-icon {
  color: var(--color-chart-cash);
}
.plan-action__outcomes .invest .q-icon {
  color: var(--color-chart-investments);
}
.plan-action__outcomes .freedom .q-icon {
  color: var(--color-purple);
}
.plan-action__outcomes .debt .q-icon {
  color: var(--color-chart-lifestyle);
}
.plan-action__cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-height: 2.75rem;
  margin-top: var(--space-4);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-line);
  color: var(--color-primary-dark);
  font-size: var(--font-size-row-title);
  font-weight: var(--font-weight-bold);
}
.dialog-close {
  position: absolute;
  z-index: 1;
  top: 0.75rem;
  right: 0.75rem;
}
.state {
  display: grid;
  place-items: center;
  min-height: 20rem;
  gap: 0.75rem;
}

.plan-action__arrow {
  display: none;
}
.plan-disclaimer {
  margin: var(--page-section-gap) 0 0;
}

// Mobile: compact cards so the whole page fits one screen without scrolling.
@media (max-width: bp.$xs-max) {
  .plan-capacity {
    justify-items: start;
  }
  .plan-actions {
    grid-auto-rows: 1fr;
    gap: var(--space-3);
  }
  .plan-action,
  .plan-action__locked {
    grid-row: auto;
    grid-template-rows: auto auto 1fr;
  }
  .plan-action__header {
    align-items: flex-start;
  }
  .plan-action__copy {
    flex: 1;
  }
  .plan-action__arrow {
    display: block;
    align-self: center;
    color: var(--color-primary);
  }
  .plan-action__cta,
  .plan-action__per-month,
  .plan-action__outcomes .cash {
    display: none;
  }
  .plan-action__result,
  .plan-action__details,
  .plan-action__locked {
    margin-top: var(--space-3);
  }
  .plan-action__details {
    padding-top: var(--space-3);
  }
  .plan-action__outcomes {
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 0;
  }
  // The cash outcome is hidden, so the divider goes between the visible outcomes only.
  .plan-action__outcomes li:not(.cash) ~ li:not(.cash) {
    margin-left: var(--space-3);
    padding-left: var(--space-3);
    border-left: 1px solid var(--color-line);
  }
}

@media (max-width: 850px) {
  .plan-actions {
    grid-template-columns: 1fr;
  }
}
</style>
