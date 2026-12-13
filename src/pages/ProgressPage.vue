<template>
  <q-page class="progress-page">
    <main class="progress-shell">
      <div class="progress-header-layout">
        <AppPageHeader
          :title="t('progress.title')"
          :subtitle="t('progress.subtitle')"
          :back-label="t('navigation.backToWorkspaceHome')"
          :back-to="homeRoute"
        >
          <template #title-prefix>
            <span class="progress-title-mark"><q-icon name="bar_chart" /></span>
          </template>
          <template #title-action>
            <q-icon name="info_outline" class="progress-title-info">
              <q-tooltip>{{ t('progress.subtitle') }}</q-tooltip>
            </q-icon>
          </template>
        </AppPageHeader>

        <div class="progress-tabs" role="tablist" :aria-label="t('progress.tabs.label')">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.id"
            :class="{ active: activeTab === tab.id }"
            @click="selectTab(tab.id)"
          >
            <q-icon :name="tab.icon" />
            <span>{{ tab.label }}</span>
          </button>
        </div>
      </div>

      <AchievementsPanel v-if="activeTab === 'achievements'" class="achievements-view" />

      <HistoryExplorer
        v-else-if="activeTab === 'history'"
        :workspace-id="workspaceId"
        :documents="recordedHistory"
        :current-period="`${currentYear}-${currentMonth}`"
        :member-id="selectedMemberId"
        :loading="historyLoading"
        :error="Boolean(historyError)"
        :can-correct="!isDemoWorkspaceId(workspaceId)"
        :save-correction="saveHistoricalCorrection"
        @retry="load(true)"
      />

      <template v-else>
        <div v-if="loading && !financialYear" class="state">
          <q-spinner color="primary" size="2rem" />
          <span>{{ t('progress.loading') }}</span>
        </div>
        <section v-else-if="error && !financialYear" class="state">
          <q-icon name="cloud_off" size="2rem" />
          <p>{{ t('progress.error') }}</p>
          <q-btn
            unelevated
            no-caps
            color="primary"
            icon="refresh"
            :label="t('common.retry')"
            @click="load(true)"
          />
        </section>
        <AppEmptyState
          v-else-if="!hasEvolutionData"
          icon="timeline"
          :title="t('progress.empty.title')"
          :description="t('progress.empty.description')"
          tone="primary"
          compact
        />

        <section v-else class="evolution-workspace">
          <nav class="perspective-nav" :aria-label="t('progress.evolution.navigationLabel')">
            <button
              v-for="perspective in perspectives"
              :key="perspective.id"
              type="button"
              :class="{ active: activePerspective === perspective.id }"
              :aria-current="activePerspective === perspective.id ? 'page' : undefined"
              @click="selectPerspective(perspective.id)"
            >
              <q-icon :name="perspective.icon" />
              <span class="app-row-title">{{ perspective.label }}</span>
            </button>
          </nav>

          <AppCard :padded="false" class="perspective-panel">
            <header class="perspective-header">
              <div class="perspective-heading">
                <h2 class="app-card-title">{{ activePerspectiveConfig.title }}</h2>
                <q-btn
                  flat
                  round
                  dense
                  size="sm"
                  icon="info_outline"
                  class="perspective-info"
                  :aria-label="t('progress.evolution.infoLabel')"
                >
                  <q-menu anchor="bottom left" self="top left">
                    <div class="perspective-info-body">
                      <p v-for="paragraph in infoParagraphs" :key="paragraph" class="app-body">
                        {{ paragraph }}
                      </p>
                    </div>
                  </q-menu>
                </q-btn>
              </div>
              <AppPeriodSwitch
                v-model="selectedPeriod"
                class="period-switch"
                :aria-label="t('progress.filters.period')"
                :options="periodOptions"
                variant="light"
                size="responsive"
              />
            </header>

            <div class="perspective-kpi">
              <span class="app-kpi-label">{{ metric.label }}</span>
              <strong
                class="app-kpi-value-secondary"
                :class="
                  metric.variation
                    ? metric.valueNegative
                      ? 'app-tone-negative'
                      : 'app-tone-positive'
                    : undefined
                "
                >{{ metric.value }}</strong
              >
              <small
                v-if="metric.change"
                class="app-caption perspective-kpi__change"
                :class="metric.negative ? 'app-tone-negative' : 'app-tone-positive'"
              >
                {{ metric.change }}
              </small>
            </div>

            <EvolutionChart
              v-if="activePerspective === 'wealth-creation'"
              mode="bridge"
              :bridge="bridgeItems"
              :start-value="startPoint.netWorth"
              :end-value="endPoint.netWorth"
              :start-label="formatShortPeriod(startPoint.period)"
              :end-label="formatShortPeriod(endPoint.period)"
              :aria-label="t('progress.evolution.wealthCreation.chartAria')"
              :empty-label="t('progress.historyEmpty')"
            />
            <EvolutionChart
              v-else-if="activePerspective === 'cost-of-life'"
              mode="trend"
              period-type="year"
              :points="filteredAnnualFlowPoints"
              :series="flowSeries"
              :projected-label="t('progress.evolution.projected')"
              :estimated-label="t('progress.evolution.estimated')"
              :aria-label="t('progress.evolution.costOfLife.chartAria')"
              :empty-label="t('progress.historyEmpty')"
            />
            <EvolutionChart
              v-else-if="activePerspective === 'freedom'"
              mode="trend"
              value-type="years"
              adaptive-axis
              :points="freedomPoints"
              :series="freedomSeries"
              :aria-label="t('progress.evolution.freedom.chartAria')"
              :empty-label="t('progress.historyEmpty')"
            />
            <EvolutionChart
              v-else
              mode="composition"
              :points="compositionPoints"
              :series="compositionSeries"
              :aria-label="t('progress.evolution.composition.chartAria')"
              :empty-label="t('progress.historyEmpty')"
            />

            <p
              v-for="notice in notices"
              :key="notice.icon + notice.text"
              class="perspective-notice app-caption"
            >
              <q-icon :name="notice.icon" />
              <span>{{ notice.text }}</span>
            </p>

            <section class="perspective-breakdown" :aria-label="breakdownTitle">
              <h3 class="app-card-title">{{ breakdownTitle }}</h3>
              <ul class="breakdown-list">
                <li v-for="item in breakdownItems" :key="item.key" class="breakdown-row">
                  <span
                    v-if="item.icon"
                    class="financial-list__icon financial-list__icon--round"
                    :style="{ '--financial-list-item-accent': item.color }"
                  >
                    <q-icon :name="item.icon" />
                  </span>
                  <i
                    v-else
                    class="breakdown-marker"
                    :class="{ 'breakdown-marker--line': item.line }"
                    :style="{ background: item.color }"
                    aria-hidden="true"
                  />
                  <span class="breakdown-copy">
                    <strong class="app-row-title">{{ item.label }}</strong>
                    <small v-if="item.meta" class="app-caption">{{ item.meta }}</small>
                  </span>
                  <b
                    class="app-row-value"
                    :class="{
                      'app-tone-positive': item.positive,
                      'app-tone-negative': item.negative,
                    }"
                  >
                    {{ item.value }}
                  </b>
                </li>
              </ul>
            </section>
          </AppCard>
        </section>
      </template>
    </main>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import EvolutionChart from '@/components/progress/EvolutionChart.vue'
import HistoryExplorer from '@/components/progress/HistoryExplorer.vue'
import { correctFinancialHistoryValue } from '@/services/firebase/history.service'
import { assetCategories } from '@/config/asset-categories'
import { CHART_COLORS, CHART_SERIES_COLORS } from '@/config/chart-theme'
import { liabilityCategories } from '@/config/liability-categories'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import {
  buildAnnualFlowSeries,
  buildNetWorthBreakdownSeries,
  buildNetWorthBridge,
  buildProgressSeries,
  filterAnnualFlowSeries,
  incompleteYearsOf,
} from '@/domain/financial/history'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useMilestonesStore } from '@/stores/milestones-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import AchievementsPanel from '@/components/milestones/AchievementsPanel.vue'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const milestonesStore = useMilestonesStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const selectedPeriod = ref(isDemoWorkspaceId(String(route.params.workspaceId)) ? '5' : '1')

const {
  currentMonth,
  currentYear,
  error,
  excludedLiabilityIds,
  financialYear,
  historyError,
  historyLoading,
  progressDocuments,
  recordedHistory,
  loading,
} = storeToRefs(milestonesStore)

async function saveHistoricalCorrection(correction) {
  await correctFinancialHistoryValue(String(route.params.workspaceId), correction)
  await milestonesStore.refreshHistory()
}

const tabs = computed(() => [
  { id: 'evolution', icon: 'trending_up', label: t('progress.tabs.evolution') },
  { id: 'history', icon: 'history', label: t('progress.tabs.history') },
  { id: 'achievements', icon: 'emoji_events', label: t('progress.tabs.achievements') },
])
const periodOptions = computed(() => [
  {
    value: '1',
    label: `1 ${t('progress.year')}`,
    compactLabel: t('progress.filters.oneYear'),
  },
  {
    value: '3',
    label: `3 ${t('progress.years')}`,
    compactLabel: t('progress.filters.threeYears'),
  },
  {
    value: '5',
    label: `5 ${t('progress.years')}`,
    compactLabel: t('progress.filters.fiveYears'),
  },
  { value: 'all', label: t('progress.filters.all') },
])
const perspectives = computed(() => [
  {
    id: 'wealth-creation',
    icon: 'account_balance_wallet',
    label: t('progress.evolution.wealthCreation.label'),
    title: t('progress.evolution.wealthCreation.title'),
    note: t('progress.evolution.wealthCreation.note'),
  },
  {
    id: 'composition',
    icon: 'donut_large',
    label: t('progress.evolution.composition.label'),
    title: t('progress.evolution.composition.title'),
    note: t('progress.evolution.composition.note'),
  },
  {
    id: 'freedom',
    icon: 'shield',
    label: t('progress.evolution.freedom.label'),
    title: t('progress.evolution.freedom.title'),
    note: t('progress.evolution.freedom.note'),
  },
  {
    id: 'cost-of-life',
    icon: 'savings',
    label: t('progress.evolution.costOfLife.label'),
    title: t('progress.evolution.costOfLife.title'),
    note: t('progress.evolution.costOfLife.note'),
  },
])

const workspaceId = computed(() => String(route.params.workspaceId))
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map(({ id }) => id))
const selectedMemberId = computed(() =>
  scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
)
const homeRoute = computed(() => ({
  name: 'workspace-dashboard',
  params: { workspaceId: workspaceId.value },
}))
const activeTab = computed(() =>
  ['history', 'achievements'].includes(route.query.tab) ? route.query.tab : 'evolution',
)
const activePerspective = computed(() => {
  const requested = String(route.query.view || '')
  return perspectives.value.some(({ id }) => id === requested) ? requested : 'wealth-creation'
})
const activePerspectiveConfig = computed(
  () =>
    perspectives.value.find(({ id }) => id === activePerspective.value) || perspectives.value[0],
)

const historyOptions = computed(() => ({
  throughPeriod: `${currentYear.value}-${currentMonth.value}`,
  memberId: selectedMemberId.value,
  excludedLiabilityIds: excludedLiabilityIds.value,
}))
const progressPoints = computed(() =>
  buildProgressSeries(progressDocuments.value, historyOptions.value),
)
const breakdownPoints = computed(() =>
  buildNetWorthBreakdownSeries(progressDocuments.value, historyOptions.value),
)
const annualFlowPoints = computed(() =>
  buildAnnualFlowSeries(progressDocuments.value, {
    memberId: selectedMemberId.value,
    throughYear: currentYear.value,
  }),
)
// Incomplete years never show partial totals as annual: past ones are hidden, the current one
// uses the model's complete annual figures and says so.
const hiddenIncompleteYears = computed(() =>
  incompleteYearsOf(progressDocuments.value, { throughYear: currentYear.value }).filter(
    (year) => year !== currentYear.value,
  ),
)
const modelEstimatedYears = computed(() =>
  filteredAnnualFlowPoints.value
    .filter(({ estimatedFromModel }) => estimatedFromModel)
    .map(({ year }) => year),
)
const endPoint = computed(() => progressPoints.value.at(-1) || null)
const startPoint = computed(() => {
  if (!progressPoints.value.length) return null
  if (selectedPeriod.value === 'all') return progressPoints.value[0]
  const cutoff = periodIndex(endPoint.value.period) - Number(selectedPeriod.value) * 12
  return (
    [...progressPoints.value].reverse().find(({ period }) => periodIndex(period) <= cutoff) ||
    progressPoints.value[0]
  )
})
const hasComparison = computed(() =>
  Boolean(startPoint.value && endPoint.value && startPoint.value.period !== endPoint.value.period),
)
const hasEvolutionData = computed(() =>
  activePerspective.value === 'cost-of-life'
    ? annualFlowPoints.value.length > 0
    : hasComparison.value,
)
const filteredProgressPoints = computed(() =>
  startPoint.value
    ? progressPoints.value.filter(({ period }) => period >= startPoint.value.period)
    : [],
)
// Years Funded needs a valid annual cost basis; points in incomplete past years have none.
const freedomPoints = computed(() =>
  filteredProgressPoints.value.filter(({ yearsFunded }) => yearsFunded != null),
)
const filteredBreakdownPoints = computed(() =>
  startPoint.value
    ? breakdownPoints.value.filter(({ period }) => period >= startPoint.value.period)
    : [],
)
const filteredAnnualFlowPoints = computed(() =>
  filterAnnualFlowSeries(annualFlowPoints.value, selectedPeriod.value),
)
const startBreakdown = computed(() => filteredBreakdownPoints.value[0] || null)
const endBreakdown = computed(() => filteredBreakdownPoints.value.at(-1) || null)

const bridgeItems = computed(() => {
  const items = buildNetWorthBridge(startBreakdown.value, endBreakdown.value).map((item) => ({
    ...item,
    label: categoryLabel(item.section, item.categoryId),
  }))
  if (items.length <= 6) return items
  const visible = items.slice(0, 5)
  const remainder = items.slice(5).reduce((sum, item) => sum + item.value, 0)
  return [
    ...visible,
    { key: 'other', label: t('progress.evolution.otherChanges'), value: remainder },
  ]
})

const flowSeries = computed(() => [
  { key: 'income', name: t('progress.detail.income'), color: CHART_COLORS.success, type: 'bar' },
  {
    key: 'costOfLife',
    name: t('progress.detail.expenses'),
    color: CHART_COLORS.danger,
    type: 'bar',
  },
  {
    key: 'savingsCapacity',
    name: t('progress.detail.savings'),
    color: CHART_COLORS.primary,
    type: 'bar',
  },
])
const freedomSeries = computed(() => [
  {
    key: 'yearsFunded',
    name: t('progress.transformation.yearsFunded'),
    color: CHART_COLORS.purple,
  },
])

const compositionSeries = computed(() => {
  const colors = CHART_SERIES_COLORS.assets
  const debtColors = CHART_SERIES_COLORS.liabilities
  return [
    ...assetCategories
      .filter(({ id }) =>
        filteredBreakdownPoints.value.some((point) => Number(point.assets?.[id] || 0) !== 0),
      )
      .map((category, index) => ({
        key: `assets:${category.id}`,
        name: t(category.nameKey),
        color: colors[index % colors.length],
        section: 'assets',
      })),
    ...liabilityCategories
      .filter(({ id }) =>
        filteredBreakdownPoints.value.some((point) => Number(point.liabilities?.[id] || 0) !== 0),
      )
      .map((category, index) => ({
        key: `liabilities:${category.id}`,
        name: t(category.nameKey),
        color: debtColors[index % debtColors.length],
        section: 'liabilities',
      })),
    // Canonical net worth line over the stacked categories; it belongs to no stack.
    {
      key: 'netWorth',
      name: t('progress.evolution.netWorthSeries'),
      color: CHART_COLORS.ink,
      type: 'line',
    },
  ]
})
const netWorthByPeriod = computed(
  () => new Map(progressPoints.value.map(({ period, netWorth }) => [period, netWorth])),
)
const compositionPoints = computed(() =>
  filteredBreakdownPoints.value.map((point) => ({
    period: point.period,
    netWorth: netWorthByPeriod.value.get(point.period) ?? 0,
    ...Object.fromEntries(
      Object.entries(point.assets || {}).map(([key, value]) => [`assets:${key}`, value]),
    ),
    ...Object.fromEntries(
      Object.entries(point.liabilities || {}).map(([key, value]) => [`liabilities:${key}`, value]),
    ),
  })),
)

const metric = computed(() => {
  if (activePerspective.value === 'cost-of-life') {
    const current = filteredAnnualFlowPoints.value.at(-1)
    const first = filteredAnnualFlowPoints.value[0]
    const value = current?.savingsCapacity || 0
    const delta = current && first && current !== first ? value - first.savingsCapacity : null
    return metricValue(t('progress.evolution.metrics.annualSavingsCapacity'), value, delta)
  }
  if (!startPoint.value || !endPoint.value)
    return { label: '', value: '', change: '', valueNegative: false }
  if (activePerspective.value === 'freedom') {
    const freedomStart = freedomPoints.value[0]
    const freedomEnd = freedomPoints.value.at(-1)
    if (!freedomEnd) {
      return {
        label: t('progress.evolution.metrics.yearsFunded'),
        value: '—',
        change: '',
        negative: false,
        valueNegative: false,
      }
    }
    const delta =
      freedomStart && freedomStart.period !== freedomEnd.period
        ? freedomEnd.yearsFunded - freedomStart.yearsFunded
        : 0
    return {
      label: t('progress.evolution.metrics.yearsFunded'),
      value: formatYears(freedomEnd.yearsFunded),
      change: signedYears(delta),
      negative: delta < 0,
      valueNegative: freedomEnd.yearsFunded < 0,
    }
  }
  const delta = endPoint.value.netWorth - startPoint.value.netWorth
  return metricValue(
    activePerspective.value === 'composition'
      ? t('progress.evolution.metrics.netPosition')
      : t('progress.evolution.metrics.netWorthChange'),
    activePerspective.value === 'composition' ? endPoint.value.netWorth : delta,
    activePerspective.value === 'composition'
      ? delta
      : percentChange(delta, startPoint.value.netWorth),
    activePerspective.value !== 'composition',
  )
})

const breakdownTitle = computed(() => {
  const keys = {
    'wealth-creation': 'progress.evolution.breakdown.wealth',
    'cost-of-life': 'progress.evolution.breakdown.flows',
    freedom: 'progress.evolution.breakdown.freedom',
    composition: 'progress.evolution.breakdown.composition',
  }
  return t(keys[activePerspective.value])
})

const breakdownItems = computed(() => {
  if (!endPoint.value) return []
  if (activePerspective.value === 'wealth-creation') {
    return bridgeItems.value.map((item) => ({
      key: item.key,
      label: item.label,
      value: signedCurrency(item.value),
      color: item.value >= 0 ? CHART_COLORS.success : CHART_COLORS.danger,
      positive: item.value > 0,
      negative: item.value < 0,
    }))
  }
  if (activePerspective.value === 'cost-of-life') {
    const current = filteredAnnualFlowPoints.value.at(-1) || {}
    return [
      valueItem(
        'income',
        t('progress.detail.income'),
        current.income,
        CHART_COLORS.success,
        'payments',
      ),
      valueItem(
        'expenses',
        t('progress.detail.expenses'),
        current.costOfLife,
        CHART_COLORS.danger,
        'receipt_long',
      ),
      valueItem(
        'savings',
        t('progress.detail.savings'),
        current.savingsCapacity,
        CHART_COLORS.primary,
        'savings',
      ),
    ]
  }
  if (activePerspective.value === 'freedom') {
    return [
      valueItem(
        'investable',
        t('progress.freedom.investableWealth'),
        endPoint.value.investableWealth,
        CHART_COLORS.purple,
        'account_balance_wallet',
      ),
      valueItem(
        'cost',
        t('progress.freedom.annualCost'),
        endPoint.value.costOfLife,
        CHART_COLORS.danger,
        'credit_card',
      ),
    ]
  }
  return compositionSeries.value.map((series) => ({
    key: series.key,
    label: series.name,
    value: formatCurrency(Number(compositionPoints.value.at(-1)?.[series.key] || 0)),
    color: series.color,
    line: series.type === 'line',
  }))
})

// Methodology sits behind the info button; warnings that change how data reads stay visible.
const infoParagraphs = computed(() => {
  const paragraphs = [activePerspectiveConfig.value.note]
  if (activePerspective.value === 'freedom') {
    paragraphs.push(t('progress.freedom.infoFormula'), t('progress.freedom.calculationNote'))
  }
  if (activePerspective.value === 'cost-of-life' || activePerspective.value === 'freedom') {
    paragraphs.push(t('progress.evolution.currentYearBasis'))
  }
  return paragraphs
})
const notices = computed(() => {
  if (activePerspective.value !== 'cost-of-life') return []
  const list = [{ icon: 'info_outline', text: coverageDescription.value }]
  if (hiddenIncompleteYears.value.length) {
    list.push({
      icon: 'event_busy',
      text: t('progress.evolution.incompleteYears', {
        years: hiddenIncompleteYears.value.join(', '),
      }),
    })
  }
  if (modelEstimatedYears.value.length) {
    list.push({
      icon: 'event_busy',
      text: t('progress.evolution.estimatedYears', { years: modelEstimatedYears.value.join(', ') }),
    })
  }
  return list
})

const coverageDescription = computed(() => {
  const coverage = filteredAnnualFlowPoints.value.at(-1)?.coverage || 'model'
  return t(`progress.evolution.coverage.${coverage}`)
})

watch(
  workspaceId,
  (id, previousId) => {
    if (id !== previousId) selectedPeriod.value = isDemoWorkspaceId(id) ? '5' : '1'
    load()
  },
  { immediate: true },
)

function load(force = false) {
  return milestonesStore.load(workspaceId.value, force)
}

function selectTab(tab) {
  router.replace({ query: { ...route.query, tab: tab === 'evolution' ? undefined : tab } })
}

function selectPerspective(view) {
  router.replace({ query: { ...route.query, view: view === 'wealth-creation' ? undefined : view } })
}

function categoryLabel(section, categoryId) {
  const categories = section === 'assets' ? assetCategories : liabilityCategories
  const category = categories.find(({ id }) => id === categoryId)
  return category ? t(category.nameKey) : categoryId
}

function valueItem(key, label, value, color, icon) {
  return { key, label, value: formatCurrency(value), color, icon }
}

function metricValue(label, value, change, valueIsDelta = false) {
  if (change == null) {
    return {
      label,
      value: valueIsDelta ? signedCurrency(value) : formatCurrency(value),
      change: '',
      valueNegative: value < 0,
      variation: valueIsDelta,
    }
  }
  const changeIsPercent = typeof change === 'string'
  return {
    label,
    value: valueIsDelta ? signedCurrency(value) : formatCurrency(value),
    change: changeIsPercent ? change : signedCurrency(change),
    negative: changeIsPercent ? String(change).startsWith('−') : change < 0,
    valueNegative: value < 0,
    variation: valueIsDelta,
  }
}

function percentChange(delta, start) {
  if (!start) return t('progress.evolution.metrics.noPercentage')
  const value = (delta / Math.abs(start)) * 100
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}%`
}

function periodIndex(period) {
  const [year, month] = period.split('-').map(Number)
  return year * 12 + month - 1
}

function formatShortPeriod(period) {
  const [year, month] = period.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'short', year: '2-digit' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}

function formatYears(value) {
  return t('progress.yearsValue', {
    value: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value || 0),
  })
}

function signedYears(value) {
  return `${value >= 0 ? '+' : '−'}${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(Math.abs(value || 0))} ${t('progress.years')}`
}

function signedCurrency(value) {
  return `${value >= 0 ? '+' : '−'}${formatCurrency(Math.abs(value || 0))}`
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.progress-page {
  @include financial-page;
}
.progress-shell {
  @include financial-shell(analytical);
}

.progress-title-info {
  color: var(--color-copy);
  font-size: 1.55rem;
}
.progress-title-mark {
  display: grid;
  place-items: center;
  width: 2.85rem;
  height: 2.85rem;
  border-radius: 50%;
  background: var(--color-green-soft);
  color: var(--color-success);
  font-size: 1.65rem;
}

.progress-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 1rem;
  border-bottom: 1px solid var(--color-line-strong);
}
.progress-tabs button {
  @include button-reset;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.65rem;
  min-height: 3.25rem;
  border-radius: 0;
  color: var(--color-muted);
  font-size: 0.95rem;
  font-weight: 700;
  box-shadow: none;
  transition: 160ms ease;
}
.progress-tabs button .q-icon {
  font-size: 1.55rem;
}
.progress-tabs button:hover {
  color: var(--color-ink);
  background: transparent;
}
.progress-tabs button.active {
  color: var(--color-ink);
}
.progress-tabs button.active::after {
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 3px;
  background: var(--color-ink);
  content: '';
}
.progress-tabs button:focus-visible {
  outline: 3px solid var(--color-primary-focus);
  outline-offset: -3px;
}

.evolution-workspace {
  margin-top: var(--page-section-gap, 1rem);
}

// Perspective selector: a compact grid with one neutral treatment for every perspective.
.perspective-nav {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
}
.perspective-nav button {
  @include button-reset;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 2.75rem;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-copy);
  transition:
    160ms border-color ease,
    160ms background-color ease;
}
.perspective-nav button .q-icon {
  flex: 0 0 auto;
  font-size: 1.25rem;
}
.perspective-nav button:hover {
  border-color: var(--color-line-strong);
}
.perspective-nav button.active {
  border-color: var(--color-primary);
  background: var(--color-blue-soft);
  color: var(--color-primary-dark);
}
.perspective-nav button:focus-visible {
  outline: 3px solid var(--color-primary-focus);
  outline-offset: 2px;
}

.perspective-panel {
  min-width: 0;
  margin-top: var(--space-3);
  padding: var(--card-padding);
}
.perspective-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-3);
}
.perspective-heading {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
}
.perspective-heading h2 {
  margin: 0;
}
.perspective-info {
  color: var(--color-muted);
}
.perspective-info-body {
  display: grid;
  gap: var(--space-2);
  max-width: min(22rem, 85vw);
  padding: var(--space-3) var(--space-4);
}
.perspective-info-body p {
  margin: 0;
}
.perspective-kpi {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--space-3);
  margin: var(--space-4) 0;
}
.perspective-kpi .app-kpi-label {
  flex: 0 0 100%;
}
.perspective-kpi__change {
  font-weight: var(--font-weight-semibold);
}
.perspective-notice {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: var(--space-3) 0 0;
}
.perspective-notice .q-icon {
  flex: 0 0 auto;
  margin-top: 0.1rem;
  font-size: 1rem;
}

.perspective-breakdown {
  margin-top: var(--space-4);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.perspective-breakdown h3 {
  margin: 0 0 var(--space-1);
}
.breakdown-list {
  --financial-list-icon-size: 2rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.breakdown-row {
  display: grid;
  grid-template-columns: var(--financial-list-icon-size) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  min-height: 2.75rem;
  padding: var(--space-2) 0;
}
.breakdown-row + .breakdown-row {
  border-top: 1px solid var(--color-line);
}
// Compact legend key: identifies a chart series without competing with row icons.
.breakdown-marker {
  justify-self: center;
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
}
.breakdown-marker--line {
  width: 1rem;
  height: 3px;
  border-radius: 2px;
}
.breakdown-copy strong,
.breakdown-copy small {
  display: block;
  overflow-wrap: anywhere;
}
.breakdown-row b {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.state {
  display: grid;
  place-items: center;
  gap: 0.8rem;
  min-height: 25rem;
  margin-top: 1rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  color: var(--color-copy);
  text-align: center;
}
.achievements-view {
  margin-top: 1.25rem;
}

@media (min-width: bp.$content-compact-max + 1px) {
  .progress-tabs {
    grid-template-columns: repeat(3, 14.5rem);
    justify-content: start;
  }
  .progress-tabs button {
    min-height: 3.7rem;
  }
  .perspective-nav {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .perspective-nav button {
    min-height: 3rem;
  }
}

@media (min-width: bp.$md-max + 1px) {
  .progress-header-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(24rem, 42%);
    align-items: end;
    column-gap: clamp(2rem, 5vw, 5rem);
  }

  .progress-tabs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
    margin-top: 0;
  }

  .progress-tabs button {
    min-height: 3.25rem;
  }
}

@media (max-width: bp.$content-compact-max) {
  :deep(.app-page-header p) {
    display: none;
  }
  .progress-title-info {
    font-size: 1.35rem;
  }
  .progress-title-mark {
    display: none;
  }
  .progress-tabs {
    margin-top: 0.8rem;
  }
  .progress-tabs button {
    min-height: 3.25rem;
    font-size: 0.86rem;
  }
  .progress-tabs button .q-icon {
    font-size: 1.25rem;
  }
  .evolution-workspace {
    margin-top: var(--space-3);
  }
  .perspective-kpi {
    margin: var(--space-3) 0;
  }
}
</style>
