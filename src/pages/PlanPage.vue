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
          <template #title-action>
            <q-btn
              flat
              round
              dense
              icon="info_outline"
              color="grey-7"
              :aria-label="t('plan.info.action')"
              @click="infoOpen = true"
            />
          </template>
        </AppPageHeader>

        <SavingsCapacityKpi
          :label="annualSavings >= 0 ? t('plan.savingsCapacity') : t('plan.shortfall')"
          :primary-value="formatCurrency(displayedSavings)"
          :primary-period="displayedPeriod"
          :description="t('plan.capacityDescription')"
          :negative="annualSavings < 0"
          :chart-title="t('plan.capacityChartTitle')"
          :income-label="t('plan.availableIncome')"
          :cost-of-life-label="t('plan.costOfLife')"
          :income-value="displayedIncome"
          :cost-of-life-value="displayedCostOfLife"
          :savings-value="displayedSavings"
          :metrics="[
            { label: t('plan.availableIncome'), value: formatCurrency(displayedIncome) },
            { label: t('plan.costOfLife'), value: `−${formatCurrency(displayedCostOfLife)}` },
          ]"
        >
          <template #period>
            <AppPeriodSwitch
              v-model="period"
              variant="light"
              size="large"
              :aria-label="t('plan.periodSelector')"
              :options="periodOptions"
            />
          </template>
        </SavingsCapacityKpi>

        <section class="plan-actions" :aria-label="t('plan.actionsTitle')">
          <router-link :to="{ name: 'what-if', params: { workspaceId } }" class="plan-action">
            <header class="plan-action__header">
              <span class="plan-action__icon" aria-hidden="true"><q-icon name="tune" /></span>
              <div class="plan-action__copy">
                <h2 class="app-section-title">{{ t('plan.whatIf.title') }}</h2>
                <p class="app-card-subtitle">{{ t('plan.whatIf.tagline') }}</p>
              </div>
            </header>
            <div class="plan-action__result">
              <span class="app-kpi-supporting">{{ t('whatIf.result.label') }}</span>
              <strong class="app-kpi-value app-tone-positive">
                +{{ formatCurrency(displayedExtraSavings) }}
                <small class="app-kpi-supporting">{{ displayedPeriod }}</small>
              </strong>
              <span class="app-caption">{{ t('whatIf.result.baseline') }}</span>
            </div>
            <ul class="plan-action__outcomes" :aria-label="t('plan.outcomes.label')">
              <li v-for="item in whatIfOutcomes" :key="item.id" :class="item.id">
                <span class="app-row-title"
                  ><q-icon :name="item.icon" aria-hidden="true" />{{ item.label }}</span
                >
                <strong class="app-row-title">{{ item.result }}</strong>
              </li>
            </ul>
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
                <h2 class="app-section-title">{{ t('plan.strategy.title') }}</h2>
                <p class="app-card-subtitle">{{ t('plan.strategy.tagline') }}</p>
              </div>
            </header>
            <template v-if="workspaceHasPro">
              <div class="plan-action__result">
                <span class="app-kpi-supporting">{{ activeScenario.name }}</span>
                <StrategyAllocationBar
                  :allocation="allocation"
                  :debt-available="debtAvailable"
                  :labels="allocationLabels"
                  :aria-label="t('whatIf.strategy.allocation')"
                />
              </div>
              <ul class="plan-action__outcomes" :aria-label="t('plan.outcomes.label')">
                <li v-for="item in strategyOutcomes" :key="item.id" :class="item.id">
                  <span class="app-row-title"
                    ><q-icon :name="item.icon" aria-hidden="true" />{{ item.label }}</span
                  >
                  <strong class="app-row-title">{{ item.result }}</strong>
                </li>
              </ul>
            </template>
            <div v-else class="plan-action__locked">
              <span class="plan-action__icon plan-action__icon--plain" aria-hidden="true"
                ><q-icon name="lock"
              /></span>
              <div class="plan-action__copy">
                <strong class="app-row-title">{{ t('pro.gate.title') }}</strong>
                <p class="app-card-subtitle">{{ t('pro.gate.description') }}</p>
              </div>
            </div>
            <span class="plan-action__cta">
              {{ t('plan.strategy.action') }} <q-icon name="arrow_forward" />
            </span>
          </router-link>
        </section>
      </template>
    </main>

    <q-dialog v-model="infoOpen" :position="$q.screen.lt.sm ? 'bottom' : undefined">
      <q-card class="info-dialog responsive-info-card">
        <span class="info-sheet-handle" aria-hidden="true" />
        <q-btn flat round dense icon="close" class="dialog-close" v-close-popup />
        <q-card-section>
          <h2>{{ t('plan.info.title') }}</h2>
          <p>{{ t('plan.info.description') }}</p>
          <p>{{ t('plan.info.strategy') }}</p>
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import SavingsCapacityKpi from '@/components/financial/SavingsCapacityKpi.vue'
import StrategyAllocationBar from '@/components/what-if/StrategyAllocationBar.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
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
  currentFinancialMonth,
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
} from '../../functions/shared/positions/annual-projection.js'
import {
  findLatestObservedPositionMonth,
  simulateAllocationStrategy,
  buildStrategyStartingPosition,
} from '../../functions/shared/plan/strategy-simulation.js'
import {
  listDiscretionaryExpenses,
  resolveWhatIfSavingsInputs,
} from '../../functions/shared/plan/discretionary-expenses.js'
import {
  calculateInvestmentContributionScenario,
  calculateSafetyCoverageScenario,
  calculateSavingsCapacityScenario,
  normalizeStrategyForOptions,
  resolveCashAnnualReturnPercent,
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
import { getWorkspaceMembers } from '@/utils/workspace-members'
import {
  DEMO_REFERENCE_DATE,
  financialMonthForWorkspace,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'

// Same semantic icons as Your Strategy's allocation summary.
const OUTCOME_ICONS = { cash: 'health_and_safety', invest: 'trending_up', debt: 'home' }

const { t } = useI18n()
const route = useRoute()
const model = useFinancialModel()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const whatIfStore = useWhatIfStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const entitlementsStore = useEntitlementsStore()
const period = ref('monthly')
const periodOptions = computed(() => [
  { value: 'annual', label: t('dashboard.costOfLife.annual') },
  { value: 'monthly', label: t('dashboard.costOfLife.monthly') },
])
const infoOpen = ref(false)
const pageError = ref(null)

const workspaceId = computed(() => String(route.params.workspaceId))
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const workspaceHasPro = computed(() =>
  resolveWorkspaceHasPro(workspace.value, { now: entitlementsStore.now }),
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map(({ id }) => id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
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
const displayedIncome = computed(() =>
  period.value === 'annual' ? annualIncome.value : annualIncome.value / 12,
)
const displayedCostOfLife = computed(() =>
  period.value === 'annual' ? annualCostOfLife.value : annualCostOfLife.value / 12,
)
const displayedSavings = computed(() =>
  period.value === 'annual' ? annualSavings.value : monthlySavings.value,
)
const displayedPeriod = computed(() =>
  period.value === 'annual' ? t('plan.perYear') : t('whatIf.perMonth'),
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
const effectiveCashAnnualReturnPercent = computed(() =>
  resolveCashAnnualReturnPercent(activeScenario.value, suggestedCashAnnualReturnPercent.value),
)
const liabilities = computed(() =>
  extractPositionLiabilities(
    financialYear.value,
    positionMonth.value,
    selectedMemberId.value,
    liabilityCategoryName,
  ),
)
const selectedDebt = computed(
  () =>
    (workspaceHasPro.value
      ? liabilities.value.find(({ id }) => id === activeScenario.value.selectedLiabilityId)
      : null) ||
    liabilities.value.find(({ categoryId }) => categoryId === 'mortgage') ||
    liabilities.value[0] ||
    null,
)
const modeledDebts = computed(() => {
  if (!workspaceHasPro.value) return []
  return modeledLiabilitiesForPositions(
    liabilities.value,
    liabilitiesStore.itemsForCategory('mortgage'),
    selectedMemberId.value,
  )
})
const selectedDebtModel = computed(() => {
  if (!selectedDebt.value) return null
  return modeledDebts.value.find(({ id }) => id === selectedDebt.value.id) || selectedDebt.value
})
// What If never follows the debt chosen in Your Strategy: it repays the highest-interest modeled
// debt and otherwise falls back to the first mortgage or liability, like the What If page.
const whatIfDebtModel = computed(
  () =>
    highestInterestModeledDebt(modeledDebts.value) ||
    liabilities.value.find(({ categoryId }) => categoryId === 'mortgage') ||
    liabilities.value[0] ||
    null,
)
const debtAvailable = computed(() => Boolean(selectedDebt.value))
const allocation = computed(() =>
  normalizeStrategyForOptions(activeScenario.value.allocation, {
    cash: true,
    debt: debtAvailable.value,
  }),
)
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
const strategyMonthlyAmount = computed(() => Math.max(0, simulation.value.currentSavingsCapacity))
const displayedExtraSavings = computed(() =>
  period.value === 'annual' ? simulation.value.extraSavings * 12 : simulation.value.extraSavings,
)
const projection = computed(() =>
  workspaceHasPro.value
    ? simulateAllocationStrategy({
        startingPosition: startingPosition.value,
        scenario: {
          ...activeScenario.value,
          allocation: allocation.value,
          cashAnnualReturnPercent: effectiveCashAnnualReturnPercent.value,
        },
        simulatedMonthlySavings: strategyMonthlyAmount.value,
        simulatedMonthlyCost: simulation.value.monthlyCostOfLife,
        debtAvailable: debtAvailable.value,
      })
    : null,
)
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
    asOfDate: localToday(),
  }),
)
const strategyDebtPayoff = computed(() =>
  calculateDebtPayoffImpact({
    liability: selectedDebtModel.value,
    extraMonthlyPayment: monthlyFor(allocation.value.debt),
    asOfDate: localToday(),
  }),
)
const allocationLabels = computed(() => ({
  cash: t('whatIf.cash.title'),
  invest: t('whatIf.strategy.investments'),
  debt: t('whatIf.debt.title'),
}))
const whatIfOutcomes = computed(() => [
  {
    id: 'cash',
    icon: OUTCOME_ICONS.cash,
    label: t('whatIf.cash.title'),
    result: safetyOutcome(safetyImpact.value),
  },
  {
    id: 'invest',
    icon: OUTCOME_ICONS.invest,
    label: t('whatIf.strategy.investments'),
    result: featuredInvestment.value
      ? t('plan.outcomes.inYears', {
          amount: `+${formatCurrency(featuredInvestment.value.difference)}`,
          years: featuredInvestment.value.years,
        })
      : '—',
  },
  {
    id: 'debt',
    icon: OUTCOME_ICONS.debt,
    label: t('whatIf.debt.title'),
    result: debtOutcome(
      whatIfDebtPayoff.value,
      Boolean(whatIfDebtModel.value),
      whatIfDebtModel.value?.name,
      true,
    ),
  },
])
const strategyOutcomes = computed(() => [
  {
    id: 'cash',
    icon: OUTCOME_ICONS.cash,
    label: t('whatIf.cash.title'),
    result: strategyCashOutcome(),
  },
  {
    id: 'invest',
    icon: OUTCOME_ICONS.invest,
    label: t('whatIf.strategy.investments'),
    result: t('plan.outcomes.inYears', {
      amount: formatCurrency(projection.value?.strategy.investmentValue || 0),
      years: activeScenario.value.horizonYears,
    }),
  },
  {
    id: 'debt',
    icon: OUTCOME_ICONS.debt,
    label: t('whatIf.debt.title'),
    result:
      allocation.value.debt > 0
        ? debtOutcome(strategyDebtPayoff.value, debtAvailable.value, selectedDebt.value?.name)
        : t('plan.outcomes.notIncluded'),
  },
])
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
  return (strategyMonthlyAmount.value * percent) / 100
}

function safetyOutcome(impact) {
  if (!impact) return '—'
  if (impact.alreadyFunded) return t('whatIf.cash.alreadyFunded')
  return `+${new Intl.NumberFormat('en-IE', { maximumFractionDigits: 1 }).format(
    impact.additionalSafetyMonths,
  )} months of safety`
}

function strategyCashOutcome() {
  const strategy = projection.value?.strategy
  if (!strategy) return '—'
  return t('plan.outcomes.inYears', {
    amount: formatCurrency(strategy.cash),
    years: activeScenario.value.horizonYears,
  })
}

function debtOutcome(payoff, hasDebt, debtName, incremental = false) {
  if (!hasDebt) return t('plan.outcomes.noDebt')
  if (!payoff?.accelerated?.payoffDate) return t('plan.outcomes.modelUnavailable')
  if (incremental) {
    const months = payoff.accelerated.monthsEarlier || 0
    if (months < 12) return t('whatIf.debt.monthsEarlier', { months })
    const years = Math.floor(months / 12)
    const remainder = months % 12
    return remainder
      ? t('whatIf.debt.durationEarlier', { years, months: remainder })
      : t('whatIf.debt.yearsEarlier', { years })
  }
  return t('plan.outcomes.paidOffNamed', {
    name: debtName || t('whatIf.debt.title'),
    date: formatMonthYear(payoff.accelerated.payoffDate),
  })
}

function localToday() {
  if (isDemoWorkspaceId(workspaceId.value)) return DEMO_REFERENCE_DATE
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`
}

function formatMonthYear(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`))
}

function liabilityCategoryName(categoryId) {
  return t(getLiabilityCategory(categoryId)?.nameKey || 'whatIf.debt.title')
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
.plan-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--page-section-gap);
  margin-top: var(--page-section-gap);
}
// Both cards share four row tracks (header, result, outcomes, CTA) so their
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
.plan-action__copy p {
  margin: 0;
}
.plan-action__icon {
  display: grid;
  place-items: center;
  flex: 0 0 calc(var(--icon-size-card) * 1.2);
  width: calc(var(--icon-size-card) * 1.2);
  height: calc(var(--icon-size-card) * 1.2);
  border-radius: var(--radius-button);
  background: var(--color-blue-soft);
  color: var(--color-primary);
  font-size: 1.5rem;
}
.plan-action--strategy .plan-action__icon:not(.plan-action__icon--plain) {
  background: var(--color-purple-soft);
  color: var(--color-purple);
}
.plan-action__result,
.plan-action__outcomes,
.plan-action__locked {
  margin-top: var(--space-5);
}
.plan-action__locked {
  grid-row: span 2;
  align-items: flex-start;
}
.plan-action__result {
  display: grid;
  align-content: start;
  gap: var(--space-2);
}
.plan-action__result strong {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--space-2);
  font-size: clamp(2.5rem, 2.2rem + 0.9vw, 2.875rem);
}
.plan-action__outcomes {
  display: grid;
  align-content: start;
  gap: var(--space-1);
  margin-inline: 0;
  padding-inline: 0;
  list-style: none;
}
.plan-action__outcomes li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding-block: var(--space-2);
}
.plan-action__outcomes li > span {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  color: var(--color-copy);
}
.plan-action__outcomes .q-icon {
  flex: 0 0 auto;
  font-size: 1.25rem;
}
.plan-action__outcomes .cash .q-icon {
  color: var(--color-chart-cash);
}
.plan-action__outcomes .invest .q-icon {
  color: var(--color-chart-investments);
}
.plan-action__outcomes .debt .q-icon {
  color: var(--color-chart-lifestyle);
}
.plan-action__outcomes strong {
  text-align: right;
  overflow-wrap: anywhere;
}
.plan-action__cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-height: 2.75rem;
  margin-top: var(--space-4);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
  color: var(--color-primary-dark);
  font-size: var(--font-size-row-title);
  font-weight: var(--font-weight-bold);
}
.info-dialog {
  position: relative;
  width: min(34rem, calc(100vw - 2rem));
  padding: 1rem;
  border-radius: var(--radius-card);
}
.info-dialog h2 {
  margin: 0 2.5rem 0.75rem 0;
}
.info-dialog p {
  color: var(--color-copy);
  font-size: 1rem;
  line-height: 1.55;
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

@media (max-width: 850px) {
  .plan-actions {
    grid-template-columns: 1fr;
  }
}
</style>
