<template>
  <q-page class="workspace-dashboard-page">
    <main class="dashboard-shell">
      <AppPageHeader :title="greeting" :subtitle="t('dashboard.snapshotSubtitle')" size="hero" />

      <FinancialSetupCard
        v-if="showSetup"
        :items="setupItems"
        :workspace-id="workspaceId"
        class="setup-guide"
      />

      <section class="dashboard-grid" :aria-label="t('dashboard.ariaLabel')">
        <FinancialPositionCard
          v-if="availability.position"
          :data="dashboardData"
          :history-points="historyPoints"
          :history-loading="historyLoading"
          :history-error="Boolean(historyError)"
          @open-assets="openSection('assets')"
          @open-liabilities="openSection('liabilities')"
        />
        <CostOfLifeCard
          v-if="availability.cashFlow"
          class="cost-summary"
          :data="dashboardData"
          @open-expenses="openSection('expenses')"
          @open-income="openSection('income')"
        />
        <PlanSummaryCard
          v-if="availability.position || availability.cashFlow"
          class="plan-summary"
          :data="planData"
          :progress-data="progressData"
          :plan-route="{ name: 'plan', params: { workspaceId } }"
          :progress-route="{ name: 'progress', params: { workspaceId } }"
          :add-data-route="planAddDataRoute"
        />
        <ExpenseTrackerSummaryCard
          v-if="trackerAvailable"
          class="tracker-summary-card"
          :overview="trackerOverview"
          :period="trackerPeriod"
          :error="Boolean(trackingStore.error)"
          :read-only="isDemoWorkspaceId(workspaceId)"
          :record-options="trackerRecordOptions"
          :tracker-route="trackerRoute"
          @record="recordExpense"
        />
      </section>

      <QuickLinksSection
        v-if="!setupLoading"
        :workspace-id="workspaceId"
        :candidates="quickLinkCandidates"
      />
    </main>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import CostOfLifeCard from '@/components/dashboard/CostOfLifeCard.vue'
import FinancialSetupCard from '@/components/dashboard/FinancialSetupCard.vue'
import ExpenseTrackerSummaryCard from '@/components/dashboard/ExpenseTrackerSummaryCard.vue'
import FinancialPositionCard from '@/components/dashboard/FinancialPositionCard.vue'
import PlanSummaryCard from '@/components/dashboard/PlanSummaryCard.vue'
import QuickLinksSection from '@/components/dashboard/QuickLinksSection.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import { assetCategories } from '@/config/asset-categories'
import { expenseCategories } from '@/config/expense-categories'
import { FINANCIAL_MODEL_MODULES } from '@/config/financial-model'
import { incomeCategories } from '@/config/income-categories'
import { getLiabilityCategory } from '@/config/liability-categories'
import {
  DEMO_REFERENCE_DATE,
  financialMonthForWorkspace,
  financialYearForWorkspace,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'
import { liabilityCategories } from '@/config/liability-categories'
import {
  extractPositionLiabilities,
  modeledLiabilitiesForPositions,
} from '@/domain/financial/calculation-context'
import { calculateDebtPayoffImpact } from '@/domain/financial/debt-payoff'
import {
  buildMonthlyFlowSeries,
  buildNetWorthSeries,
  buildProgressSeries,
  withCurrentPosition,
} from '@/domain/financial/history'
import {
  currentFinancialMonth,
  currentFinancialYear,
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
  financialYearMonthValue,
} from '../../functions/shared/positions/annual-projection.js'
import {
  calculateCostOfLifeRatioPercent,
  calculateSavingsCapacity,
  calculateSavingsRatePercent,
} from '../../functions/shared/positions/metrics.js'
import { roundMoneyOrZero } from '../../functions/shared/core/money.js'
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
  calculateSavingsCapacityScenario,
  defaultStrategyScenario,
  normalizeStrategyForOptions,
} from '../../functions/shared/plan/what-if.js'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useAssetsStore } from '@/stores/assets-store'
import { useExpensesStore } from '@/stores/expenses-store'
import { useExpenseTrackingStore } from '@/stores/expense-tracking-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { useIncomeStore } from '@/stores/income-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useMilestonesStore } from '@/stores/milestones-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { useEntitlementsStore } from '@/stores/entitlements-store'
import { resolveWorkspaceHasPro } from '@/domain/access/workspace-entitlements'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import {
  trackerMonthOverview,
  trackingSubcategoryLabel,
} from '@/domain/financial/expense-tracker-cards'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { buildDataAvailability, availableValue } from '@/domain/financial/data-availability'
import { financialModuleSetupStatus } from '@/domain/financial/model-categories'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const assetsStore = useAssetsStore()
const expensesStore = useExpensesStore()
const incomeStore = useIncomeStore()
const liabilitiesStore = useLiabilitiesStore()
const milestonesStore = useMilestonesStore()
const trackingStore = useExpenseTrackingStore()
const financialYearsStore = useFinancialYearsStore()
const model = useFinancialModel()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const whatIfStore = useWhatIfStore()
const entitlementsStore = useEntitlementsStore()
const setupLoading = ref(true)

const workspaceId = computed(() => String(route.params.workspaceId))
const {
  currentMonth,
  currentYear,
  excludedLiabilityIds,
  financialYear,
  historyDocuments,
  progressDocuments,
  historyError,
  historyLoading,
} = storeToRefs(milestonesStore)
const workspace = computed(
  () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
)
const workspaceHasPro = computed(() =>
  resolveWorkspaceHasPro(workspace.value, { now: entitlementsStore.now }),
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map((member) => member.id))
const selectedMemberId = computed({
  get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
  set: (memberId) => scopeStore.select(workspaceId.value, memberId),
})
const meaningfulHistoryDocuments = computed(() =>
  historyDocuments.value.map((document) => ({
    ...document,
    months: Object.fromEntries(
      Object.entries(document?.months || {}).filter(
        ([, month]) => month?.positionStatus !== 'current',
      ),
    ),
  })),
)
const observedHistoryPoints = computed(() =>
  buildNetWorthSeries(meaningfulHistoryDocuments.value, {
    throughPeriod: `${currentYear.value}-${currentMonth.value}`,
    memberId: selectedMemberId.value,
  }),
)
const historyPoints = computed(() =>
  observedHistoryPoints.value.length
    ? buildNetWorthSeries(
        withCurrentPosition(historyDocuments.value, financialYear.value, currentMonth.value),
        {
          throughPeriod: `${currentYear.value}-${currentMonth.value}`,
          memberId: selectedMemberId.value,
        },
      )
    : [],
)
const progressHistoryOptions = computed(() => ({
  throughPeriod: `${currentYear.value}-${currentMonth.value}`,
  memberId: selectedMemberId.value,
  excludedLiabilityIds: excludedLiabilityIds.value,
}))
const progressPoints = computed(() =>
  buildProgressSeries(progressDocuments.value, progressHistoryOptions.value),
)
const progressFlowPoints = computed(() =>
  buildMonthlyFlowSeries(progressDocuments.value, progressHistoryOptions.value),
)
const progressEndPoint = computed(() => progressPoints.value.at(-1) || null)
const progressStartPoint = computed(() => {
  const end = progressEndPoint.value
  if (!end) return null
  const cutoff = periodIndex(end.period) - 12
  return (
    [...progressPoints.value].reverse().find(({ period }) => periodIndex(period) <= cutoff) ||
    progressPoints.value[0]
  )
})
const dashboardData = computed(() => {
  const assets = financialYearMonthValue(
    financialYear.value,
    currentMonth.value,
    'assets',
    selectedMemberId.value,
  )
  const liabilities = financialYearMonthValue(
    financialYear.value,
    currentMonth.value,
    'liabilities',
    selectedMemberId.value,
  )
  const income = financialYear.value
    ? financialYearAvailableIncomeValue(financialYear.value, selectedMemberId.value)
    : 0
  const annualCostOfLife = financialYear.value
    ? financialYearFlowValue(financialYear.value, 'expenses', selectedMemberId.value)
    : 0
  const savingsCapacity = roundMoneyOrZero(calculateSavingsCapacity(income, annualCostOfLife))
  const known = availability.value
  const annual = (isAvailable, value) => availableValue(isAvailable, value)
  const monthly = (isAvailable, value) => {
    const amount = annual(isAvailable, value)
    return amount == null ? null : amount / 12
  }

  return {
    availability: known,
    assets: annual(known.known.assets, assets),
    liabilities: annual(known.known.liabilities, liabilities),
    income: annual(known.incomeAmount, income),
    monthlyIncome: monthly(known.incomeAmount, income),
    annualCost: annual(known.costAmount, annualCostOfLife),
    monthlyCost: monthly(known.costAmount, annualCostOfLife),
    savingsCapacity: annual(known.savingsCapacity, savingsCapacity),
    monthlySavingsCapacity: monthly(known.savingsCapacity, savingsCapacity),
    savingsRate: known.savingsRate ? calculateSavingsRatePercent(savingsCapacity, income) : null,
    costRatio: known.costRatio ? calculateCostOfLifeRatioPercent(annualCostOfLife, income) : null,
    netWorth: annual(
      known.netWorth.available,
      financialYearMonthValue(
        financialYear.value,
        currentMonth.value,
        'netWorth',
        selectedMemberId.value,
      ),
    ),
    netWorthPartial: known.netWorth.partial,
  }
})
const workspaceSetupTotals = computed(() => ({
  assets: financialYearMonthValue(financialYear.value, currentMonth.value, 'assets'),
  liabilities: financialYearMonthValue(financialYear.value, currentMonth.value, 'liabilities'),
  income: financialYear.value ? financialYearAvailableIncomeValue(financialYear.value) : 0,
  expenses: financialYear.value ? financialYearFlowValue(financialYear.value, 'expenses') : 0,
}))
const progressData = computed(() => {
  const start = progressStartPoint.value
  const end = progressEndPoint.value
  const currentFlow = progressFlowPoints.value.at(-1)
  const hasComparison = Boolean(start && end && start.period !== end.period)
  const wealthChange = hasComparison ? end.netWorth - start.netWorth : null
  const known = availability.value
  const currentNetWorth = known.netWorth.available
    ? Number(end?.netWorth ?? dashboardData.value.netWorth)
    : null
  const monthlySavings = known.savingsCapacity
    ? Number(currentFlow?.savingsCapacity ?? dashboardData.value.monthlySavingsCapacity)
    : null
  // Years funded needs assets and a positive Cost of Life; the metric is null otherwise.
  const yearsFunded = known.fundedYears ? end?.yearsFunded : null

  return [
    {
      id: 'wealth-creation',
      label: t('progress.evolution.wealthCreation.label'),
      value: wealthChange == null || !known.netWorth.available ? '—' : signedCurrency(wealthChange),
      icon: 'account_balance_wallet',
      tone: 'green',
      negative: wealthChange < 0,
    },
    {
      id: 'composition',
      label: t('progress.evolution.composition.label'),
      value: currentNetWorth == null ? '—' : formatCurrency(currentNetWorth),
      icon: 'donut_large',
      tone: 'warning',
      negative: currentNetWorth < 0,
    },
    {
      id: 'freedom',
      label: t('progress.evolution.freedom.label'),
      value: yearsFunded == null ? '—' : formatYears(yearsFunded),
      icon: 'shield',
      tone: 'purple',
      negative: false,
    },
    {
      id: 'cost-of-life',
      label: t('progress.evolution.costOfLife.label'),
      value: monthlySavings == null ? '—' : formatCurrency(monthlySavings),
      icon: 'savings',
      tone: 'blue',
      negative: monthlySavings < 0,
    },
  ]
})
const activeScenario = computed(
  () =>
    whatIfStore.config.scenarios.find(({ id }) => id === whatIfStore.config.activeScenarioId) ||
    whatIfStore.config.scenarios[0],
)
// When the plan lacks data, point to the module that provides it instead of workspace settings.
const planAddDataRoute = computed(() => {
  const needsIncome = !availability.value.known.income || !(dashboardData.value.income > 0)
  return { name: needsIncome ? 'income' : 'expenses', params: { workspaceId: workspaceId.value } }
})
const planData = computed(() => {
  const hasSavedStrategy = Boolean(
    workspaceHasPro.value &&
    activeScenario.value &&
    activeScenario.value.id !== defaultStrategyScenario.id,
  )
  const hasWhatIfInputs = dashboardData.value.income > 0 && dashboardData.value.annualCost > 0

  // Plan results need known income and Cost of Life; an unknown side is never assumed to be zero.
  if (!availability.value.savingsCapacity || (!hasSavedStrategy && !hasWhatIfInputs)) {
    return { state: 'empty' }
  }

  const { reductionPercent, extraMonthlySavings } = resolveWhatIfSavingsInputs(
    whatIfStore.config,
    listDiscretionaryExpenses(financialYear.value, selectedMemberId.value),
  )
  const simulation = calculateSavingsCapacityScenario({
    availableIncome: dashboardData.value.income ?? 0,
    costOfLife: dashboardData.value.annualCost ?? 0,
    discretionary: financialYearExpenseNecessityValue(
      financialYear.value,
      'lifestyle',
      selectedMemberId.value,
    ),
    reductionPercent,
    extraMonthlySavings,
  })

  if (!hasSavedStrategy) {
    return {
      state: 'what-if',
      monthlyAmount: simulation.extraSavings,
      extraSavings: simulation.extraSavings,
    }
  }

  const positionMonth = findLatestObservedPositionMonth(financialYear.value, currentMonth.value)
  const liabilities = extractPositionLiabilities(
    financialYear.value,
    positionMonth,
    selectedMemberId.value,
    liabilityCategoryName,
  )
  const selectedDebt =
    liabilities.find(({ id }) => id === activeScenario.value.selectedLiabilityId) ||
    liabilities.find(({ categoryId }) => categoryId === 'mortgage') ||
    liabilities[0] ||
    null
  const selectedDebtModel = selectedDebt
    ? modeledLiabilitiesForPositions(
        [selectedDebt],
        liabilitiesStore.itemsForCategory('mortgage'),
        selectedMemberId.value,
      )[0] || selectedDebt
    : null
  const debtAvailable = Boolean(selectedDebt)
  const allocation = normalizeStrategyForOptions(activeScenario.value.allocation, {
    cash: true,
    debt: debtAvailable,
  })
  const projection = simulateAllocationStrategy({
    startingPosition: buildStrategyStartingPosition(
      financialYear.value,
      positionMonth,
      selectedMemberId.value,
    ),
    scenario: { ...activeScenario.value, allocation },
    simulatedMonthlySavings: Math.max(0, simulation.currentSavingsCapacity),
    simulatedMonthlyCost: simulation.monthlyCostOfLife,
    debtAvailable,
  })
  const debtPayoff = calculateDebtPayoffImpact({
    liability: selectedDebtModel,
    extraMonthlyPayment: (Math.max(0, simulation.currentSavingsCapacity) * allocation.debt) / 100,
    asOfDate: localToday(),
  })

  return {
    state: 'strategy',
    name: activeScenario.value.name,
    monthlyAmount: Math.max(0, simulation.currentSavingsCapacity),
    outcomes: [
      {
        id: 'cash',
        label: t('whatIf.cash.title'),
        result: strategyCashOutcome(projection.strategy, activeScenario.value.horizonYears),
      },
      {
        id: 'invest',
        label: t('whatIf.invest.title'),
        result:
          allocation.invest > 0
            ? t('plan.outcomes.inYears', {
                amount: formatCurrency(projection.strategy.investmentValue),
                years: activeScenario.value.horizonYears,
              })
            : t('plan.outcomes.notIncluded'),
      },
      {
        id: 'debt',
        label: t('whatIf.debt.title'),
        result:
          allocation.debt > 0
            ? debtOutcome(debtPayoff, debtAvailable, selectedDebt?.name)
            : t('plan.outcomes.notIncluded'),
      },
    ],
  }
})

const trackerPeriod = computed(() => `${currentYear.value}-${currentMonth.value}`)
const trackerMonth = computed(() => financialYear.value?.months?.[currentMonth.value])
const trackerExpenseItems = computed(() =>
  Object.keys(expensesStore.config?.categories || {}).flatMap((categoryId) =>
    expensesStore.itemsForCategory(categoryId),
  ),
)
// The Tracker store is shared with the Tracker page: wait until it holds this workspace's month.
const trackerReady = computed(
  () => !trackingStore.loading && !setupLoading.value && Boolean(trackerMonth.value),
)
const trackerOverview = computed(() =>
  trackerReady.value
    ? trackerMonthOverview({
        enabledSubcategories: trackingStore.enabledSubcategories,
        financialMonth: trackerMonth.value,
        modelItems: trackerExpenseItems.value,
        config: expensesStore.config,
        entries: trackingStore.month?.entries,
        memberId: selectedMemberId.value,
      })
    : null,
)
const trackerRecordOptions = computed(() => {
  if (!trackerOverview.value) return []
  const enabled = new Set(trackerOverview.value.enabledIds)
  return expenseTrackingCategories
    .filter(({ id }) => enabled.has(id))
    .map((subcategory) => ({
      id: subcategory.id,
      icon: subcategory.icon,
      label: t(trackingSubcategoryLabel(subcategory, trackerExpenseItems.value).nameKey),
    }))
})
const trackerRoute = computed(() => ({
  name: 'expense-tracker',
  params: { workspaceId: workspaceId.value },
}))

const setupItems = computed(() => [
  setupItem(
    'assets',
    'inventory_2',
    'dashboard.setup.assets',
    financialModuleSetupStatus({
      setupCompleted: assetsStore.setupCompleted,
      enabledCategories: assetsStore.enabledCategories,
      total: workspaceSetupTotals.value.assets,
      hasInformation: financialSectionHasItems('assets'),
    }),
    workspaceSetupTotals.value.assets,
  ),
  setupItem(
    'liabilities',
    'request_quote',
    'dashboard.setup.liabilities',
    financialModuleSetupStatus({
      setupCompleted: liabilitiesStore.setupCompleted,
      enabledCategories: liabilitiesStore.enabledCategories,
      total: workspaceSetupTotals.value.liabilities,
      hasInformation: financialSectionHasItems('liabilities'),
    }),
    workspaceSetupTotals.value.liabilities,
  ),
  setupItem(
    'income',
    'payments',
    'dashboard.setup.income',
    financialModuleSetupStatus({
      setupCompleted: incomeStore.setupCompleted,
      enabledCategories: incomeStore.enabledCategories,
      total: workspaceSetupTotals.value.income,
      hasInformation: financialSectionHasItems('income'),
    }),
    workspaceSetupTotals.value.income,
  ),
  setupItem(
    'expenses',
    'credit_card',
    'dashboard.setup.expenses',
    financialModuleSetupStatus({
      setupCompleted: expensesStore.setupCompleted,
      enabledCategories: expensesStore.enabledCategories,
      total: workspaceSetupTotals.value.expenses,
      hasInformation: financialSectionHasItems('expenses'),
    }),
    workspaceSetupTotals.value.expenses,
  ),
])
const showSetup = computed(
  () => !setupLoading.value && setupItems.value.some(({ completed }) => !completed),
)
// KPI-level availability: every indicator depends only on the modules it needs (no ALIE gate).
const availability = computed(() =>
  buildDataAvailability(
    setupLoading.value
      ? {}
      : Object.fromEntries(setupItems.value.map(({ key, status }) => [key, status])),
  ),
)
const trackerAvailable = computed(() => !setupLoading.value && expensesStore.setupCompleted)
const quickLinkCandidates = computed(() => [
  ...generalQuickLinks(),
  ...categoryQuickLinks(),
  ...investmentPortfolioQuickLinks(),
  ...mortgageQuickLinks(),
])
watch(
  [workspaceId, workspaceHasPro],
  ([id, hasPro], previous = []) => {
    const [previousId, previousHasPro] = previous
    void loadDashboard(id, hasPro, id === previousId && hasPro !== previousHasPro)
  },
  { immediate: true },
)

const greeting = computed(() => {
  if (isDemoWorkspaceId(workspaceId.value)) {
    return t('dashboard.greeting.personalized', { name: t('workspace.demo.greetingName') })
  }

  const selectedMember = members.value.find((member) => member.id === selectedMemberId.value)
  const fallbackMember = members.value.find((member) => member.id === authUser.value?.uid)
  const name = firstName(
    displayNameForMember(selectedMember?.id) ||
      displayNameForMember(fallbackMember?.id) ||
      authUser.value?.displayName,
  )

  if (!name) return t('dashboard.greeting.fallback')
  return t('dashboard.greeting.personalized', { name })
})

function firstName(name = '') {
  const normalized = String(name).trim()
  if (!normalized || normalized.includes('@') || normalized.toLowerCase() === 'member') return ''
  const value = normalized.split(/\s+/)[0]
  return value ? `${value[0].toUpperCase()}${value.slice(1)}` : ''
}

function displayNameForMember(memberId) {
  return memberId ? workspace.value?.members?.[memberId]?.displayName || '' : ''
}

// The Tracker owns the entry dialog: it opens it for this subcategory once its month has loaded.
function recordExpense(subcategoryId) {
  router.push({ ...trackerRoute.value, query: { record: subcategoryId } })
}

function openSection(section) {
  router.push({ name: section, params: { workspaceId: route.params.workspaceId } })
}

// Quick-link tree mirrors the app navigation: Financial model > module, then top-level destinations.
// Tree groups are `{ label, icon }`; icons come from the same config that drives the sidebar.
function moduleGroup(key) {
  const module = FINANCIAL_MODEL_MODULES.find((item) => item.key === key)
  return { label: t(module.labelKey), icon: module.icon }
}

function financialModelGroup() {
  return { label: t('navigation.financialModel'), icon: 'account_balance' }
}

function generalQuickLinks() {
  const progressGroup = { label: t('navigation.progress'), icon: 'bar_chart' }
  const planGroup = { label: t('navigation.plan'), icon: 'route' }
  const modelLink = (key) =>
    quickLink(key, moduleGroup(key).icon, 'dashboard.quickLinks.destinations.' + key, [
      financialModelGroup(),
      moduleGroup(key),
    ])
  return [
    modelLink('assets'),
    modelLink('liabilities'),
    modelLink('income'),
    modelLink('expenses'),
    quickLink('expense-tracker', 'receipt_long', 'navigation.expenseTracker', []),
    quickLink('progress', 'trending_up', 'dashboard.quickLinks.destinations.evolution', [
      progressGroup,
    ]),
    quickLink('progress', 'history', 'dashboard.quickLinks.destinations.history', [progressGroup], {
      id: 'route:progress-history',
      query: { tab: 'history' },
    }),
    quickLink('achievements', 'emoji_events', 'dashboard.quickLinks.destinations.achievements', [
      progressGroup,
    ]),
    quickLink('plan', 'track_changes', 'dashboard.quickLinks.destinations.plan', [planGroup]),
    quickLink('what-if', 'tune', 'dashboard.quickLinks.destinations.whatIf', [planGroup]),
    quickLink('what-if-strategy', 'route', 'dashboard.quickLinks.destinations.strategy', [
      planGroup,
    ]),
    quickLink('setup', 'tune', 'navigation.setup', []),
  ]
}

function categoryQuickLinks() {
  return [
    ...enabledCategoryLinks(
      assetCategories,
      assetsStore.enabledCategories,
      'asset-category',
      'assets',
    ),
    ...enabledCategoryLinks(
      liabilityCategories,
      liabilitiesStore.enabledCategories,
      'liability-category',
      'liabilities',
    ),
    ...enabledCategoryLinks(
      incomeCategories,
      incomeStore.enabledCategories,
      'income-category',
      'income',
    ),
    ...enabledCategoryLinks(
      expenseCategories,
      expensesStore.enabledCategories,
      'expense-category',
      'expenses',
    ),
  ]
}

function enabledCategoryLinks(categories, enabledIds, routeName, moduleKey) {
  const enabled = new Set(enabledIds)
  return categories
    .filter(({ id }) => enabled.has(id))
    .map((category) => {
      const nestedGroup = categoryNestedGroup(routeName, category.id)
      const basePath = [financialModelGroup(), moduleGroup(moduleKey)]
      return {
        id: `${routeName}:${category.id}`,
        label: nestedGroup
          ? t('dashboard.quickLinks.categoryOverview', { name: nestedGroup.label })
          : t(category.nameKey),
        icon: category.icon,
        path: nestedGroup ? [...basePath, nestedGroup] : basePath,
        to: {
          name: routeName,
          params: { workspaceId: workspaceId.value, category: category.id },
        },
      }
    })
}

function investmentPortfolioQuickLinks() {
  return assetsStore.itemsForCategory('investment').map((asset) => {
    const name = itemName(asset, 'assets.subtypes', 'dashboard.quickLinks.destinations.investment')
    return {
      id: `investment-portfolio:${asset.id}`,
      label: t('dashboard.quickLinks.portfolioLabel', { name }),
      treeLabel: t('dashboard.quickLinks.destinations.portfolio'),
      icon: 'show_chart',
      path: [
        financialModelGroup(),
        moduleGroup('assets'),
        categoryNestedGroup('asset-category', 'investment'),
        { label: name, icon: 'account_balance_wallet' },
      ],
      to: {
        name: 'investment-portfolio',
        params: { workspaceId: workspaceId.value, assetId: asset.id },
      },
    }
  })
}

function mortgageQuickLinks() {
  return liabilitiesStore.itemsForCategory('mortgage').map((liability) => {
    const name = itemName(
      liability,
      'liabilities.categories',
      'dashboard.quickLinks.destinations.mortgage',
    )
    return {
      id: `mortgage-detail:${liability.id}`,
      label: name,
      treeLabel: t('dashboard.quickLinks.destinations.mortgageDetails'),
      icon: 'house_siding',
      path: [
        financialModelGroup(),
        moduleGroup('liabilities'),
        categoryNestedGroup('liability-category', 'mortgage'),
        { label: name, icon: 'house' },
      ],
      to: {
        name: 'mortgage-detail',
        params: { workspaceId: workspaceId.value, liabilityId: liability.id },
      },
    }
  })
}

function categoryNestedGroup(routeName, categoryId) {
  if (routeName === 'asset-category' && categoryId === 'investment') {
    return { label: t('dashboard.quickLinks.groups.investments'), icon: 'trending_up' }
  }
  if (routeName === 'liability-category' && categoryId === 'mortgage') {
    return { label: t('dashboard.quickLinks.groups.mortgages'), icon: 'house' }
  }
  return null
}

function quickLink(routeName, icon, labelKey, path, { id, query } = {}) {
  return {
    id: id || `route:${routeName}`,
    label: t(labelKey),
    icon,
    path,
    to: {
      name: routeName,
      params: { workspaceId: workspaceId.value },
      ...(query ? { query } : {}),
    },
  }
}

function itemName(item, subtypeNamespace, fallbackKey) {
  if (String(item?.itemName || '').trim()) return item.itemName.trim()
  if (item?.subcategoryId) return t(`${subtypeNamespace}.${item.subcategoryId}`)
  return t(fallbackKey)
}

function setupItem(key, icon, translationKey, status, total) {
  return {
    key,
    icon,
    title: t(`${translationKey}.title`),
    description: t(`${translationKey}.description`),
    status,
    completed: status === 'ready' || status === 'not-applicable',
    total,
    to: { name: key, params: { workspaceId: workspaceId.value } },
  }
}

function financialSectionHasItems(section) {
  const categories = financialYear.value?.months?.[currentMonth.value]?.[section]?.categories || {}
  return Object.values(categories).some((category) =>
    Object.values(category?.subcategories || {}).some(
      (subcategory) => Object.keys(subcategory?.items || {}).length > 0,
    ),
  )
}

async function loadDashboard(id, hasPro, forcePlanReload = false) {
  setupLoading.value = true
  // History and achievements load in the background; the KPIs only need the model and the plan.
  void milestonesStore.load(id).catch(() => {})
  await Promise.allSettled([
    model.ensureLoaded(id),
    whatIfStore.load(id, forcePlanReload, { includeStrategy: hasPro }),
    loadTracker(id),
  ])
  if (id === workspaceId.value) setupLoading.value = false
}

async function loadTracker(id) {
  const year = financialYearForWorkspace(id, currentFinancialYear())
  const month = financialMonthForWorkspace(id, currentFinancialMonth())
  await Promise.all([
    trackingStore.load(id, `${year}-${month}`, true),
    financialYearsStore.load(id, year),
  ])
}

function strategyCashOutcome(strategy, horizonYears) {
  return t('plan.outcomes.inYears', {
    amount: formatCurrency(strategy.cash),
    years: horizonYears,
  })
}

function debtOutcome(payoff, hasDebt, debtName) {
  if (!hasDebt) return t('plan.outcomes.noDebt')
  if (!payoff?.accelerated?.payoffDate) return t('plan.outcomes.modelUnavailable')
  return t('plan.outcomes.paidOffNamed', {
    name: debtName || t('whatIf.debt.title'),
    date: formatMonthYear(payoff.accelerated.payoffDate),
  })
}

function periodIndex(period) {
  const [year, month] = String(period || '')
    .split('-')
    .map(Number)
  return year * 12 + month - 1
}

function signedCurrency(value) {
  return `${value >= 0 ? '+' : '−'}${formatCurrency(Math.abs(value || 0))}`
}

function formatYears(value) {
  return t('progress.yearsValue', {
    value: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value || 0),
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
@use '@/css/foundation/breakpoints' as bp;
.workspace-dashboard-page {
  min-height: calc(100vh - 64px);
  min-height: calc(100dvh - 64px);
  padding: clamp(1.5rem, 3.5vw, 3rem);
  background: var(--color-page);
}

.dashboard-shell {
  width: 100%;
  max-width: var(--content-max-width);
  margin: 0 auto;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.75fr) minmax(20rem, 1fr);
  gap: 1.15rem;
}

.financial-position-card {
  grid-column: 1 / -1;
}

.setup-guide {
  margin-bottom: 1.15rem;
}

@media (min-width: bp.$desktop-min) {
  .workspace-dashboard-page {
    min-height: calc(100vh - 64px);
    min-height: calc(100dvh - 64px);
    padding: clamp(0.75rem, 1.8vh, 1.15rem) clamp(1rem, 2vw, 1.75rem);
  }

  .dashboard-shell {
    display: flex;
    flex-direction: column;
  }

  .dashboard-grid {
    grid-template-rows: auto auto;
    align-items: stretch;
    gap: clamp(0.65rem, 1.4vh, 0.9rem);
  }

  .dashboard-grid > * {
    min-height: 0;
  }

  .workspace-dashboard-page:has(.setup-guide) {
    min-height: calc(100dvh - 64px);
  }
}

@media (max-width: bp.$desktop-min - 1px) {
  .workspace-dashboard-page {
    min-height: calc(100vh - 56px);
    min-height: calc(100dvh - 56px - env(safe-area-inset-top));
    padding-top: max(1.25rem, env(safe-area-inset-top));
    padding-right: max(1rem, env(safe-area-inset-right));
    padding-bottom: calc(var(--mobile-nav-height) + max(1.5rem, env(safe-area-inset-bottom)));
    padding-left: max(1rem, env(safe-area-inset-left));
  }

  .dashboard-grid {
    grid-template-columns: 1fr;
    margin-top: var(--space-3);
  }

  .financial-position-card {
    grid-column: auto;
  }

  .plan-summary {
    display: none;
  }
}

@media (max-width: bp.$xs-max) {
  .workspace-dashboard-page :deep(.app-page-title--hero) {
    font-size: 1.625rem;
    line-height: 1.1;
    letter-spacing: -0.035em;
  }

  .workspace-dashboard-page :deep(.app-page-subtitle) {
    margin-top: var(--space-1);
    font-size: 0.875rem;
    line-height: 1.4;
  }
}

@media (max-width: bp.$sm-max) {
  .dashboard-grid {
    gap: 1rem;
  }
}

@media (max-width: 430px) {
  .workspace-dashboard-page {
    padding-right: max(0.75rem, env(safe-area-inset-right));
    padding-left: max(0.75rem, env(safe-area-inset-left));
  }
}
</style>
