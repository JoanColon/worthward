<template>
  <div class="design-system-page">
    <main class="design-system-shell">
      <AppPageHeader
        title="Worthward design system"
        subtitle="Production components, semantic roles and responsive edge cases. Development only."
      />

      <section class="preview-section">
        <span class="app-section-label">Foundation</span>
        <h2 class="app-section-title">Typography</h2>
        <AppCard class="type-preview">
          <h1 class="app-page-title">Page title with a deliberately longer line</h1>
          <p class="app-page-subtitle">
            Page subtitle explains context without competing with the title.
          </p>
          <h2 class="app-section-title">Section title</h2>
          <span class="app-section-label">Section label</span>
          <h3 class="app-card-title">Card title</h3>
          <p class="app-card-subtitle">Card subtitle and supporting context.</p>
          <span class="app-kpi-label">Net worth</span>
          <strong class="app-kpi-value">€12,345,678.90</strong>
          <strong class="app-kpi-value-secondary">€28,450</strong>
          <span class="app-kpi-supporting">0.95% fixed · €386 per month</span>
          <span class="app-row-title">Investment portfolio</span>
          <strong class="app-row-value">€1,234,567</strong>
          <p class="app-body">Body copy uses the shared reading rhythm across features.</p>
          <small class="app-caption">Caption and supporting information</small>
          <span class="app-table-header">Table header</span>
        </AppCard>
      </section>

      <section class="preview-section">
        <span class="app-section-label">Components</span>
        <h2 class="app-section-title">Cards, controls and states</h2>
        <div class="card-grid">
          <AppCard
            title="Standard card"
            subtitle="Shared padding, heading and surface"
            icon="account_balance"
            tone="primary"
          >
            <p class="app-body">
              A reusable surface for content that does not need a domain-specific component.
            </p>
          </AppCard>
          <AppCard
            title="Action card"
            subtitle="Header actions remain composable"
            icon="trending_up"
            tone="positive"
          >
            <template #actions
              ><q-btn flat round icon="more_horiz" aria-label="More actions"
            /></template>
            <p class="app-body">
              Long content checks wrapping: projected financial independence timeline.
            </p>
          </AppCard>
        </div>
        <AppCard title="Buttons and selectors" compact>
          <div class="control-row">
            <q-btn unelevated color="primary" label="Primary action" />
            <q-btn outline color="primary" label="Secondary action" />
            <q-btn flat color="negative" label="Destructive action" />
            <q-select
              v-model="selectedPeriod"
              outlined
              dense
              :options="periods"
              label="Period"
              class="preview-select"
            />
          </div>
        </AppCard>
        <AppEmptyState
          icon="insights"
          title="No projections yet"
          description="Add financial data to see your long-term projection and milestones."
          action-label="Add data"
          tone="primary"
          compact
        />
      </section>

      <section class="preview-section">
        <span class="app-section-label">Financial patterns</span>
        <h2 class="app-section-title">Level 1: KPI, period and composition</h2>
        <FinancialOverviewCard
          tone="income"
          icon="payments"
          label="Total income"
          :formatted-total="flowPeriod === 'monthly' ? '€1,028,807' : '€12,345,678'"
          :supporting-text="flowPeriod === 'monthly' ? 'Monthly average' : ''"
          :metrics="[
            { label: 'Available income', value: '€9,870,000', help: 'Explains the metric' },
            { label: 'Reinvested', value: '€2,475,678' },
          ]"
          chart-title="Income by category"
          total-label="Year"
          empty-label="No income data"
          :entries="chartEntries"
        >
          <template #period>
            <AppPeriodSwitch
              v-model="flowPeriod"
              variant="light"
              size="large"
              :options="flowPeriods"
              aria-label="Display period"
            />
          </template>
        </FinancialOverviewCard>
        <section class="financial-list financial-list--income" aria-labelledby="ds-list-title">
          <h2 id="ds-list-title" class="app-card-title financial-list__title">Income categories</h2>
          <div class="financial-list__heading" aria-hidden="true">
            <span>Category</span><span>Annual amount</span>
          </div>
          <div
            v-for="entry in chartEntries"
            :key="entry.id"
            class="financial-list__row financial-list__row--static"
            :style="{ '--financial-list-item-accent': entry.color }"
          >
            <div class="financial-list__main">
              <span class="financial-list__icon"><q-icon name="payments" /></span>
              <span class="financial-list__copy">
                <strong>{{ entry.name }}</strong
                ><small>2 sources</small>
              </span>
            </div>
            <span class="financial-list__amount">
              <strong>€{{ Math.round(entry.value).toLocaleString('en-US') }}</strong>
              <small>/ year</small>
            </span>
            <FinancialRowActions
              :name="entry.name"
              :actions="rowActionsDemo"
              @select="lastRowAction = $event"
            />
          </div>
          <p class="app-caption">Last row action: {{ lastRowAction || 'none' }}</p>
        </section>

        <h2 class="app-section-title">Source selection list</h2>
        <FinancialCategoryOverviewCard
          tone="expenses"
          icon="fact_check"
          label="Effective expenses"
          formatted-total="€745"
          :metrics="[
            { label: 'Total planned', value: '€650' },
            { label: 'Difference from planning', value: '+€95', tone: 'app-tone-negative' },
          ]"
          chart-title="Tracked expenses by category"
          empty-label="Tracked expenses will appear here by category."
          :entries="[
            { id: 'food', name: 'Food', value: 340 },
            { id: 'transportation', name: 'Transportation', value: 270 },
            { id: 'personal', name: 'Personal', value: 135 },
          ]"
          :total="745"
          :initial-limit="3"
        />
        <section
          class="financial-list financial-list--expenses financial-list--sources"
          aria-labelledby="ds-sources-title"
        >
          <div class="financial-list__titlebar">
            <h2 id="ds-sources-title" class="app-card-title financial-list__title">
              Monthly summary
            </h2>
            <q-btn flat round dense size="sm" color="primary" icon="info_outline" aria-label="Info">
              <q-tooltip max-width="18rem"
                >Selections apply to the whole item and its owners.</q-tooltip
              >
            </q-btn>
          </div>
          <p class="app-body financial-list__intro">
            Select planned expenses, tracked expenses or both. Changes apply when you save.
          </p>
          <div class="financial-list__heading financial-list__heading--sources" aria-hidden="true">
            <span>Expense</span><span class="financial-list__chevron-slot" /><span>Planned</span
            ><span>Tracked</span>
          </div>
          <div
            v-for="category in sourceCategories"
            :key="category.id"
            class="financial-list__group"
          >
            <q-expansion-item
              group="ds-sources-category"
              hide-expand-icon
              header-class="financial-list__row financial-list__row--sources"
            >
              <template #header="{ expanded }">
                <ExpenseSummaryGroupHeader
                  :title="category.name"
                  :caption="`${category.groups.length} subcategories`"
                  :planned="
                    sumOf(
                      category.groups.flatMap(({ items }) => items),
                      'estimated',
                    )
                  "
                  :tracked="
                    sumOf(
                      category.groups.flatMap(({ items }) => items),
                      'recorded',
                    )
                  "
                  :icon="category.icon"
                  :color="category.color"
                  :expanded="expanded"
                />
              </template>
              <div v-for="group in category.groups" :key="group.id" class="financial-list__group">
                <ExpenseSummaryItem
                  v-if="group.items.length === 1"
                  :item="group.items[0]"
                  :title="group.name"
                  :variant="'sub'"
                  @select="
                    group.items[0].decision = toggleExpenseSource(group.items[0].decision, $event)
                  "
                />
                <q-expansion-item
                  v-else
                  group="ds-sources-group"
                  hide-expand-icon
                  header-class="financial-list__row financial-list__row--sources financial-list__row--sub"
                >
                  <template #header="{ expanded }">
                    <ExpenseSummaryGroupHeader
                      :title="group.name"
                      :caption="`${group.items.length} items · Mixed sources`"
                      :planned="sumOf(group.items, 'estimated')"
                      :tracked="sumOf(group.items, 'recorded')"
                      :expanded="expanded"
                    />
                  </template>
                  <ExpenseSummaryItem
                    v-for="item in group.items"
                    :key="item.id"
                    :item="item"
                    :title="item.title"
                    @select="item.decision = toggleExpenseSource(item.decision, $event)"
                  />
                </q-expansion-item>
              </div>
            </q-expansion-item>
          </div>
          <div class="financial-list__actions">
            <span class="app-caption">No unsaved changes</span>
            <div class="financial-list__actions-buttons">
              <q-btn outline no-caps color="primary" label="Discard" disable />
              <q-btn unelevated no-caps color="primary" label="Save changes" disable />
            </div>
          </div>
        </section>

        <h2 class="app-section-title">Level 2: KPI and distribution</h2>
        <FinancialCategoryOverviewCard
          tone="liabilities"
          icon="home"
          label="Total balance"
          formatted-total="€103,977"
          supporting-text="1 mortgage"
          chart-title="Balance by liability"
          empty-label="Add liabilities to see this breakdown."
          :entries="[{ id: 'only', name: 'Main residence mortgage', value: 103977 }]"
          :total="103977"
        />
        <FinancialCategoryOverviewCard
          tone="assets"
          icon="show_chart"
          label="Total value"
          formatted-total="€0"
          chart-title="Value by asset"
          empty-label="Add assets to see this breakdown."
          :entries="[]"
          :total="0"
        />
        <div class="result-grid">
          <AppCard compact>
            <span class="app-kpi-label">Positive result</span>
            <strong class="app-kpi-value-secondary app-tone-positive">+€4,000</strong>
          </AppCard>
          <AppCard compact>
            <span class="app-kpi-label">Negative result</span>
            <strong class="app-kpi-value-secondary app-tone-negative">−€13,076</strong>
          </AppCard>
        </div>
      </section>

      <section class="preview-section">
        <span class="app-section-label">Expense Tracker</span>
        <h2 class="app-section-title">Record: month, progress and cards</h2>
        <ExpenseTrackingOverview
          :recorded="380"
          :planned="450"
          :difference="70"
          :entries="[
            { id: 'transportation', name: 'Transportation', value: 180 },
            { id: 'personal', name: 'Personal', value: 90 },
            { id: 'healthcare', name: 'Healthcare', value: 60 },
            { id: 'leisure', name: 'Leisure & Entertainment', value: 50 },
          ]"
        >
          <template #period>
            <ExpenseMonthMetric v-model="trackerPeriod" :max="trackerMaxPeriod" label="Month" />
          </template>
        </ExpenseTrackingOverview>
        <ExpenseTrackingPanel :cards="trackerCards" />
      </section>

      <section class="preview-section">
        <span class="app-section-label">Forms and overlays</span>
        <h2 class="app-section-title">Inputs, dialogs and bottom sheets</h2>
        <AppCard title="Form controls" compact>
          <div class="control-grid">
            <q-input v-model="sampleText" outlined dense label="Text input" />
            <q-input
              v-model.number="sampleAmount"
              outlined
              dense
              type="number"
              prefix="€"
              label="Amount with prefix"
            />
            <q-input
              v-model="sampleError"
              outlined
              dense
              label="Input with an error"
              :rules="[() => 'This field is required']"
              lazy-rules="ondemand"
              error
              error-message="This field is required"
            />
            <q-input model-value="Locked value" outlined dense readonly label="Read-only input" />
            <q-select v-model="selectedPeriod" outlined dense :options="periods" label="Select" />
            <q-select
              v-model="selectedPeriod"
              outlined
              dense
              disable
              :options="periods"
              label="Disabled select"
            />
          </div>
          <div class="control-row">
            <q-toggle v-model="sampleToggle" label="Toggle" color="primary" />
            <q-checkbox v-model="sampleToggle" label="Checkbox" color="primary" />
            <q-option-group
              v-model="sampleRadio"
              type="radio"
              inline
              dense
              color="primary"
              :options="[
                { label: 'Option A', value: 'a' },
                { label: 'Option B', value: 'b' },
              ]"
            />
          </div>
        </AppCard>
        <div class="card-grid">
          <AppFormDialog
            title="Form dialog"
            subtitle="Fixed header and actions, scrolling body"
            cancel-label="Close"
            width="100%"
          >
            <q-input v-model="sampleText" outlined dense label="Name" />
            <template #actions>
              <q-btn flat no-caps label="Cancel" />
              <q-btn unelevated no-caps color="primary" label="Save" type="submit" />
            </template>
          </AppFormDialog>
          <AppCard title="Overlays" subtitle="Open the real components" compact>
            <div class="control-row">
              <q-btn
                outline
                no-caps
                color="primary"
                label="Confirm dialog"
                @click="confirmOpen = true"
              />
              <q-btn
                outline
                no-caps
                color="primary"
                label="Bottom sheet"
                @click="sheetOpen = true"
              />
            </div>
          </AppCard>
        </div>
        <AppCard title="Financial settings" compact>
          <div class="mix-list sheet-mix-list">
            <AssetReturnItem type="stockMarket" label="Stock market" caption="€10,000" value="6.6%">
              <AssumptionRow
                label="Linked value"
                note="From your scenario"
                display="5.7%"
                :value="5.7"
                :parse="Number"
                linked
              />
              <AssumptionRow label="Net total return" display="6.6%" total />
            </AssetReturnItem>
          </div>
        </AppCard>
        <AppConfirmDialog
          v-model="confirmOpen"
          title="Delete this item?"
          message="Confirm dialogs explain the consequence before the action."
          confirm-label="Delete"
          confirm-color="negative"
          cancel-label="Cancel"
        />
        <AppBottomSheet
          v-model="sheetOpen"
          title="Bottom sheet"
          subtitle="A card on desktop, a bottom sheet on mobile"
        >
          <p class="app-body">Scrolling content sits below a fixed heading.</p>
        </AppBottomSheet>
        <ProFeatureGate locked title="Pro feature" description="Locked content shows this gate.">
          <span />
        </ProFeatureGate>
      </section>

      <section class="preview-section">
        <span class="app-section-label">Charts</span>
        <h2 class="app-section-title">Line chart and states</h2>
        <AppCard title="Line chart" subtitle="ECharts colours come from chart-theme" compact>
          <InvestmentLearnChart :series="chartSeries" aria-label="Sample line chart" />
        </AppCard>
        <div class="card-grid">
          <AppEmptyState title="Empty state" description="Nothing to show yet." icon="insights" />
          <div class="app-page-state">
            <q-spinner color="primary" size="2rem" />
            <p>Loading state</p>
          </div>
        </div>
      </section>

      <section class="preview-section">
        <span class="app-section-label">Data density</span>
        <h2 class="app-section-title">Table and colour roles</h2>
        <AppCard :padded="false">
          <q-table flat :rows="tableRows" :columns="tableColumns" row-key="name" hide-pagination />
        </AppCard>
        <h2 class="app-section-title">Member avatars</h2>
        <AppCard compact>
          <div class="control-row">
            <MemberAvatar
              v-for="color in AVATAR_COLORS"
              :key="color"
              initials="JC"
              :color="color"
              :title="color"
            />
            <q-btn
              outline
              no-caps
              color="primary"
              label="Customize avatar"
              @click="avatarOpen = true"
            />
          </div>
          <MemberScopeSelector v-model="avatarScope" :members="avatarMembers" compact />
        </AppCard>
        <MemberAvatarDialog
          v-model="avatarOpen"
          member-name="Joan"
          :avatar-initials="avatarMembers[0].avatarInitials"
          :avatar-color="avatarMembers[0].avatarColor"
          @confirm="Object.assign(avatarMembers[0], $event)"
        />
        <div class="swatches">
          <div v-for="swatch in swatches" :key="swatch.token" class="swatch">
            <i :style="{ background: `var(${swatch.token})` }" />
            <span class="app-caption">{{ swatch.token }}</span>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup>
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import { ref } from 'vue'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import FinancialOverviewCard from '@/components/financial/FinancialOverviewCard.vue'
import AssetReturnItem from '@/components/financial/AssetReturnItem.vue'
import AssumptionRow from '@/components/financial/AssumptionRow.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import FinancialRowActions from '@/components/financial/FinancialRowActions.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import InvestmentLearnChart from '@/components/learn/InvestmentLearnChart.vue'
import ProFeatureGate from '@/components/layout/ProFeatureGate.vue'
import { CHART_COLORS } from '@/config/chart-theme'
import MemberScopeSelector from '@/components/dashboard/MemberScopeSelector.vue'
import MemberAvatar from '@/components/ui/MemberAvatar.vue'
import MemberAvatarDialog from '@/components/workspace/MemberAvatarDialog.vue'
import { AVATAR_COLORS } from '../../functions/shared/workspaces/member-avatar.js'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import ExpenseMonthMetric from '@/components/expenses/ExpenseMonthMetric.vue'
import ExpenseSummaryGroupHeader from '@/components/expenses/ExpenseSummaryGroupHeader.vue'
import ExpenseSummaryItem from '@/components/expenses/ExpenseSummaryItem.vue'
import ExpenseTrackingOverview from '@/components/expenses/ExpenseTrackingOverview.vue'
import ExpenseTrackingPanel from '@/components/expenses/ExpenseTrackingPanel.vue'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { trackingProgress } from '@/domain/financial/expense-tracker-cards'
import { toggleExpenseSource } from '@/domain/financial/expense-summary'

// Tracker samples: under plan, over plan, no planned amount and no records.
const trackerPeriod = ref('2026-12')
const trackerMaxPeriod = '2026-12'
const trackerCards = [
  ['fuel_charging', 180, 250, 4, true],
  ['clothes_shoes', 65, 50, 2, true],
  ['groceries', 40, 0, 1, true],
  ['gym_fitness', 0, 30, 0, false],
].map(([id, recorded, planned, count, canAdd]) => ({
  subcategory: expenseTrackingCategories.find((category) => category.id === id),
  summary: { recorded, planned, count },
  progress: trackingProgress({ recorded, planned }),
  canAdd,
}))

// Sample rows: Use planned, Use tracked, Add both and Use planned with no records (a dash).
const sourceCategories = ref([
  {
    id: 'food',
    name: 'Food',
    icon: 'restaurant',
    color: '#C18A32',
    groups: [
      {
        id: 'groceries',
        name: 'Groceries',
        items: [{ id: 'groceries', decision: 'tracked', estimated: 300, recorded: 340 }],
      },
      {
        id: 'restaurants',
        name: 'Restaurants',
        items: [{ id: 'restaurants', decision: 'combined', estimated: 200, recorded: 85 }],
      },
    ],
  },
  {
    id: 'transportation',
    name: 'Transportation',
    icon: 'directions_car',
    color: '#518EB9',
    groups: [
      {
        id: 'fuel',
        name: 'Fuel / charging',
        items: [
          { id: 'car-1', title: 'Car 1', decision: 'model', estimated: 150, recorded: 120 },
          { id: 'car-2', title: 'Car 2', decision: 'tracked', estimated: 100, recorded: 60 },
        ],
      },
      {
        id: 'parking',
        name: 'Parking',
        items: [{ id: 'parking', decision: 'model', estimated: 40, recorded: null }],
      },
    ],
  },
])
// Aggregate of a sample column; no records at all stays null (shown as a dash).
function sumOf(items, key) {
  const values = items.map((item) => item[key]).filter((value) => value !== null)
  return values.length
    ? values.reduce((sum, value) => sum + value, 0)
    : key === 'recorded'
      ? null
      : 0
}
const periods = ['Monthly', 'Annual']
const selectedPeriod = ref(periods[1])
const sampleText = ref('Sample text')
const sampleAmount = ref(1200)
const sampleError = ref('')
const sampleToggle = ref(true)
const sampleRadio = ref('a')
const confirmOpen = ref(false)
const lastRowAction = ref('')
// One row menu for every level: view/edit, structure, then removal (Archive neutral, Delete negative).
const rowActionsDemo = [
  { id: 'edit', label: 'Edit details', icon: 'edit', group: 'view' },
  { id: 'breakdown', label: 'Break down', icon: 'call_split', group: 'structure' },
  { id: 'archive', label: 'Archive item', icon: 'archive', group: 'removal' },
  {
    id: 'delete',
    label: 'Delete item',
    icon: 'delete_outline',
    group: 'removal',
    tone: 'negative',
  },
]
const sheetOpen = ref(false)
const avatarOpen = ref(false)
const avatarScope = ref('all')
const avatarMembers = ref([
  { id: 'a', name: 'Joan', avatarInitials: 'J', avatarColor: 'teal' },
  { id: 'b', name: 'Maria Mas', avatarInitials: 'MM', avatarColor: 'slate' },
])
const chartSeries = [
  {
    name: 'Series A',
    color: CHART_COLORS.primary,
    points: [0, 1, 2, 3, 4].map((year) => ({ year, value: 1000 + year * 400 })),
  },
  {
    name: 'Series B',
    color: CHART_COLORS.success,
    points: [0, 1, 2, 3, 4].map((year) => ({ year, value: 1000 + year * year * 120 })),
  },
]
const flowPeriod = ref('annual')
const flowPeriods = [
  { value: 'annual', label: 'Annual' },
  { value: 'monthly', label: 'Monthly' },
]
const chartEntries = [
  { id: 'cash', name: 'Cash', value: 1800000, percentage: 14.6, color: '#25866f' },
  {
    id: 'investments',
    name: 'Investments with a long translated label',
    value: 7540000,
    percentage: 61.1,
    color: '#8271b8',
  },
  { id: 'real-estate', name: 'Real estate', value: 3005678.9, percentage: 24.3, color: '#345f8d' },
]
const tableColumns = [
  { name: 'name', label: 'Position', field: 'name', align: 'left' },
  { name: 'value', label: 'Current value', field: 'value', align: 'right' },
  { name: 'change', label: 'Change', field: 'change', align: 'right' },
]
const tableRows = [
  { name: 'Global diversified portfolio', value: '€1,234,567.89', change: '+12.4%' },
  { name: 'Emergency fund', value: '€48,000.00', change: '+2.1%' },
]
const swatches = [
  { token: '--color-page' },
  { token: '--color-surface' },
  { token: '--color-ink' },
  { token: '--color-primary' },
  { token: '--color-success' },
  { token: '--color-danger' },
]
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.design-system-page {
  @include financial-page;
}
.design-system-shell {
  @include financial-shell;
  display: grid;
  gap: var(--space-8);
}
.preview-section {
  display: grid;
  gap: var(--space-3);
}
.type-preview {
  display: grid;
  gap: var(--space-4);
}
.card-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--card-gap);
}
.control-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}
.control-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
}
.result-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--card-gap);
}
.preview-select {
  width: min(100%, 14rem);
}
.swatches {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: var(--space-3);
}
.swatch {
  display: grid;
  gap: var(--space-2);
}
.swatch i {
  height: 4rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

@media (max-width: bp.$content-compact-max) {
  .card-grid,
  .control-grid,
  .result-grid {
    grid-template-columns: 1fr;
  }
}
</style>
