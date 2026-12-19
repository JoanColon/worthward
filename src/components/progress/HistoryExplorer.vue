<template>
  <section class="history-explorer">
    <div v-if="loading && !documents.length" class="history-state">
      <q-spinner color="primary" size="2rem" />
      <span>{{ t('progress.history.loading') }}</span>
    </div>
    <section v-else-if="error && !documents.length" class="history-state">
      <q-icon name="cloud_off" size="2rem" />
      <p>{{ t('progress.history.error') }}</p>
      <q-btn
        unelevated
        no-caps
        color="primary"
        icon="refresh"
        :label="t('common.retry')"
        @click="$emit('retry')"
      />
    </section>
    <AppEmptyState
      v-else-if="!years.length"
      icon="history"
      :title="t('progress.history.empty.title')"
      :description="t('progress.history.empty.description')"
      tone="primary"
      compact
    />

    <template v-else>
      <div class="history-toolbar">
        <h2 class="app-section-title">{{ t('progress.history.title') }}</h2>
        <q-select
          :model-value="year"
          :options="years"
          :label="t('progress.history.year')"
          outlined
          dense
          hide-bottom-space
          class="history-toolbar__year"
          @update:model-value="selectYear"
        />
      </div>

      <AppPeriodSwitch
        :model-value="section"
        :aria-label="t('progress.history.sectionsLabel')"
        :options="sectionOptions"
        variant="light"
        size="responsive"
        @update:model-value="selectSection"
      />

      <div class="history-layout">
        <HistoryChartCard
          :label="kpiLabel"
          :value="formatCurrency(chartView.kpi.value)"
          :year="chartView.year"
          :months="chartView.months"
          :selected-month="chartView.selectedMonth"
          :mode="chartView.mode"
          :can-aggregate="chartView.canAggregate"
          :month-label="selectedMonthName"
          :note="chartNote"
          :aria-label="
            t('progress.history.chart.aria', {
              name: category?.label || sectionLabel,
              year: chartView.year,
            })
          "
          @select-month="selectMonth"
          @update:mode="mode = $event"
        />
        <div class="history-layout__aside">
          <HistoryBreakdownCard
            fill
            selectable
            :title="`${sectionLabel} ${breakdownWord}`"
            :subtitle="breakdownSubtitle"
            :rows="categoryRows"
            :empty-text="t('progress.history.noDetail')"
            @open="toggleCategory"
          />
        </div>
        <div v-if="category && !isSheet" class="history-layout__detail">
          <HistoryBreakdownCard
            :title="`${category.label} ${breakdownWord}`"
            :subtitle="breakdownSubtitle"
            :rows="subcategoryRows"
            :empty-text="t('progress.history.noDetail')"
            @open="openSubcategory"
          />
        </div>
      </div>
    </template>

    <!-- On mobile the category level opens over the page instead of below the fold. -->
    <AppBottomSheet
      v-if="category && isSheet"
      v-model="categoryOpen"
      :title="`${category.label} ${breakdownWord}`"
      :subtitle="breakdownSubtitle"
    >
      <HistoryBreakdownRows
        :rows="subcategoryRows"
        :empty-text="t('progress.history.noDetail')"
        @open="openSubcategory"
      />
    </AppBottomSheet>

    <HistoryItemsDialog
      v-model="itemsOpen"
      :title="subcategory?.label || ''"
      :subtitle="`${category?.label || ''} · ${breakdownSubtitle}`"
      :items="itemRows"
      :footer="itemsFooter"
      :can-correct="canCorrect"
      :workspace-id="workspaceId"
      :scoped="memberId !== 'all'"
      :persist="persistCorrection"
    />
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import HistoryBreakdownRows from '@/components/progress/HistoryBreakdownRows.vue'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import HistoryBreakdownCard from '@/components/progress/HistoryBreakdownCard.vue'
import HistoryChartCard from '@/components/progress/HistoryChartCard.vue'
import HistoryItemsDialog from '@/components/progress/HistoryItemsDialog.vue'
import { assetCategories } from '@/config/asset-categories'
import { financialCategoryColor } from '@/config/chart-theme'
import { expenseCategories, getExpenseSubcategory } from '@/config/expense-categories'
import { incomeCategories } from '@/config/income-categories'
import { liabilityCategories } from '@/config/liability-categories'
import {
  HISTORY_SECTIONS,
  buildHistoryView,
  historyYears,
} from '@/domain/financial/history-explorer'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  workspaceId: { type: String, required: true },
  documents: { type: Array, default: () => [] },
  currentPeriod: { type: String, required: true },
  memberId: { type: String, default: 'all' },
  loading: { type: Boolean, default: false },
  error: { type: Boolean, default: false },
  // Reading is always available; correcting also needs a mutable workspace.
  canCorrect: { type: Boolean, default: false },
  saveCorrection: { type: Function, required: true },
})
defineEmits(['retry'])

const { t, te, locale } = useI18n()
const $q = useQuasar()
const isSheet = computed(() => $q.screen.lt.sm)
const CATEGORIES = {
  assets: assetCategories,
  liabilities: liabilityCategories,
  income: incomeCategories,
  expenses: expenseCategories,
}

const years = computed(() => historyYears(props.documents, props.currentPeriod))
const yearChoice = ref(null)
const year = computed(() =>
  years.value.includes(yearChoice.value) ? yearChoice.value : years.value[0],
)
const section = ref('expenses')
// Selected category (level 2 card and chart) and subcategory (items dialog); labels survive
// month and year changes.
const category = ref(null)
const subcategory = ref(null)
const itemsOpen = ref(false)
const categoryOpen = ref(false)
// Requested month and mode are kept across levels and years; the view resolves what is available.
const month = ref(null)
const mode = ref('month')

const baseOptions = computed(() => ({
  year: year.value,
  section: section.value,
  month: month.value,
  mode: mode.value,
  memberId: props.memberId,
  currentPeriod: props.currentPeriod,
}))
const viewAt = (path) => buildHistoryView(props.documents, { ...baseOptions.value, path })
const view = computed(() => viewAt([]))
const categoryView = computed(() => (category.value ? viewAt([category.value.id]) : null))
const subcategoryView = computed(() =>
  category.value && subcategory.value ? viewAt([category.value.id, subcategory.value.id]) : null,
)
// The chart and KPI follow the selected category, else the whole section.
const chartView = computed(() => categoryView.value || view.value)

watch(
  () => props.workspaceId,
  () => {
    yearChoice.value = null
    month.value = null
    mode.value = 'month'
    clearSelection()
  },
)

const sectionLabel = computed(() => t(`progress.history.sections.${section.value}`))
const sectionOptions = computed(() =>
  HISTORY_SECTIONS.map((value) => ({ value, label: t(`progress.history.sections.${value}`) })),
)
const breakdownWord = computed(() => t('progress.history.breakdown').toLowerCase())

function monthName(key) {
  return new Intl.DateTimeFormat(locale.value, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(view.value.year, Number(key) - 1, 1)),
  )
}
const selectedMonthName = computed(() =>
  view.value.selectedMonth ? monthName(view.value.selectedMonth) : '',
)
const periodText = computed(() =>
  view.value.mode === 'year'
    ? t('progress.history.chart.recordedYear')
    : `${selectedMonthName.value} ${view.value.year}`,
)
const kpiLabel = computed(
  () => `${category.value?.label || sectionLabel.value} · ${periodText.value}`,
)
const chartNote = computed(() => {
  const coverage = chartView.value.kpi.coverage
  if (!coverage) return t('progress.history.selectMonthHint')
  const text = t('progress.history.coverage', {
    count: coverage.closedMonths,
    from: monthName(coverage.from),
    to: monthName(coverage.to),
  })
  return coverage.incomplete ? `${text} · ${t('progress.history.coverageIncomplete')}` : text
})
const breakdownSubtitle = computed(() => {
  if (view.value.mode === 'year') return t('progress.history.yearClosed', { year: view.value.year })
  if (!view.value.selectedMonth) return ''
  return t(
    view.value.kpi.state === 'open' ? 'progress.history.monthOpen' : 'progress.history.monthClosed',
    { month: `${selectedMonthName.value} ${view.value.year}` },
  )
})

function humanize(id) {
  const text = String(id).replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
function labelOf({ id, level, name }) {
  if (level === 'item') return name || id
  const entry = CATEGORIES[section.value].find((candidate) => candidate.id === id)
  if (level === 'category') return entry ? t(entry.nameKey) : humanize(id)
  const key =
    section.value === 'expenses'
      ? getExpenseSubcategory(id)?.nameKey
      : `${section.value}.subtypes.${id}`
  if (key && te(key)) return t(key)
  return entry ? t(entry.nameKey) : humanize(id)
}
function presentRows(rows, categoryId) {
  return rows.map((row) => {
    const owner = categoryId || row.id
    return {
      ...row,
      label: labelOf(row),
      icon: CATEGORIES[section.value].find(({ id }) => id === owner)?.icon || 'folder',
      color: financialCategoryColor(section.value, owner),
      valueText: formatCurrency(row.value),
    }
  })
}
// Level 1 is always visible: every category can be selected, the chosen one stays marked.
const categoryRows = computed(() =>
  presentRows(view.value.rows).map((row) => ({
    ...row,
    clickable: true,
    selected: row.id === category.value?.id,
  })),
)
const subcategoryRows = computed(() =>
  presentRows(categoryView.value?.rows || [], category.value?.id).map((row) => ({
    ...row,
    clickable: row.hasChildren,
    selected: false,
  })),
)
const itemRows = computed(() =>
  (subcategoryView.value?.rows || []).map((row) => {
    const record = row.record
    const note = record.reconciled
      ? t('progress.records.reconciled')
      : view.value.mode === 'year'
        ? t('progress.history.selectMonthToCorrect')
        : !record.correctable
          ? t('progress.history.notCorrectable')
          : !props.canCorrect
            ? t('progress.history.readOnly')
            : ''
    return {
      id: row.id,
      label: labelOf(row),
      valueText: formatCurrency(row.value),
      record,
      period: record.period,
      reconciled: record.reconciled,
      correctable: record.correctable,
      note,
    }
  }),
)
const itemsFooter = computed(() =>
  props.canCorrect ? t('progress.records.note') : t('progress.history.readOnly'),
)

function clearSelection() {
  category.value = null
  subcategory.value = null
  itemsOpen.value = false
  categoryOpen.value = false
}
function selectYear(value) {
  yearChoice.value = value
}
function selectSection(value) {
  section.value = value
  clearSelection()
}
function selectMonth(key) {
  month.value = key
  mode.value = 'month'
}
function toggleCategory(row) {
  subcategory.value = null
  category.value = row.id === category.value?.id ? null : { id: row.id, label: row.label }
  // Closing the sheet keeps the category selected, so the chart behind it still follows it.
  categoryOpen.value = Boolean(category.value)
}
function openSubcategory(row) {
  subcategory.value = { id: row.id, label: row.label }
  itemsOpen.value = true
}
async function persistCorrection(item, value) {
  await props.saveCorrection({
    period: item.period,
    section: section.value,
    itemId: item.id,
    value,
  })
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.history-explorer {
  display: grid;
  gap: var(--space-4);
  margin-top: var(--space-4);
  min-width: 0;
}

.history-state {
  display: grid;
  justify-items: center;
  gap: var(--space-3);
  padding: var(--space-8) 0;
  color: var(--color-muted);
  text-align: center;
}

.history-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.history-toolbar__year {
  min-width: 6.5rem;
}

.history-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-3);
  align-items: start;
}

.history-layout__aside {
  position: relative;
  min-width: 0;
}

.history-layout__detail {
  min-width: 0;
}

@media (min-width: bp.$md-max + 1px) {
  .history-layout {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    gap: var(--space-4);
    align-items: stretch;
  }

  .history-layout__detail {
    grid-column: 1 / -1;
  }
}
</style>
