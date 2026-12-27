<template>
  <q-page class="portfolio-page">
    <main class="portfolio-shell">
      <div v-if="loading" class="app-page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('assets.portfolio.loading') }}</span>
      </div>

      <section v-else-if="error" class="app-page-state">
        <q-icon name="cloud_off" />
        <h1 class="app-section-title">{{ t('assets.portfolio.errors.loadTitle') }}</h1>
        <p class="app-body">{{ t('assets.portfolio.errors.load') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </section>

      <template v-else-if="investment">
        <AppPageHeader
          :title="investment.itemName"
          :back-label="t('assets.portfolio.backToInvestments')"
          :back-to="investmentsRoute"
        />

        <AppCard
          v-if="!configured || editing"
          class="setup-card"
          tone="positive"
          icon="table_view"
          :title="t(configured ? 'assets.portfolio.changeTitle' : 'assets.portfolio.connectTitle')"
          :subtitle="t('assets.portfolio.connectDescription')"
        >
          <q-btn
            outline
            no-caps
            color="primary"
            icon="content_copy"
            :label="t('assets.portfolio.copyTemplate')"
            :href="templateCopyUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="template-button"
          />

          <div class="app-separator form-separator app-caption">
            <span>{{ t('assets.portfolio.thenConnect') }}</span>
          </div>

          <q-form class="sheet-form" @submit="save">
            <q-input
              v-model="spreadsheetUrl"
              outlined
              type="url"
              :label="t('assets.portfolio.sheetUrl')"
              :placeholder="t('assets.portfolio.sheetUrlPlaceholder')"
              :rules="sheetUrlRules"
              lazy-rules
              hide-bottom-space
              autocomplete="url"
            >
              <template #prepend><q-icon name="link" /></template>
            </q-input>
            <div class="financial-form-actions">
              <q-btn
                v-if="configured"
                flat
                no-caps
                :label="t('common.cancel')"
                @click="cancelEditing"
              />
              <q-btn
                unelevated
                no-caps
                color="primary"
                icon-right="arrow_forward"
                :label="t('assets.portfolio.connect')"
                type="submit"
                :loading="saving"
              />
            </div>
          </q-form>
        </AppCard>

        <template v-else>
          <AppCard
            v-if="portfolioHoldings !== null"
            class="portfolio-kpis"
            role="region"
            :padded="false"
            :aria-label="t('assets.portfolio.kpis.label')"
          >
            <article class="portfolio-kpi">
              <div class="portfolio-kpi-heading">
                <span class="portfolio-kpi-icon"><q-icon name="account_balance_wallet" /></span>
                <span class="portfolio-kpi-label">
                  <b class="app-kpi-label">{{ t('assets.portfolio.kpis.portfolioValue') }}</b>
                  <small class="app-caption">{{
                    t('assets.portfolio.kpis.portfolioValueDescription')
                  }}</small>
                </span>
              </div>
              <strong class="app-kpi-value-secondary">{{
                portfolioMetrics.totalPortfolioValue
              }}</strong>
            </article>

            <article class="portfolio-kpi">
              <div class="portfolio-kpi-heading">
                <span class="portfolio-kpi-icon portfolio-kpi-icon--income">
                  <q-icon name="payments" />
                </span>
                <span class="portfolio-kpi-label">
                  <b class="app-kpi-label">{{ t('assets.portfolio.kpis.annualIncome') }}</b>
                  <small class="app-caption">{{
                    t('assets.portfolio.kpis.annualIncomeDescription')
                  }}</small>
                </span>
              </div>
              <div class="portfolio-kpi-values">
                <span>
                  <small class="app-caption">{{ t('assets.portfolio.kpis.gross') }}</small>
                  <strong class="app-kpi-value-secondary">{{
                    portfolioMetrics.grossDividendIncome
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('assets.portfolio.kpis.net') }}</small>
                  <strong class="app-kpi-value-secondary">{{
                    portfolioMetrics.netDividendIncome
                  }}</strong>
                </span>
              </div>
            </article>

            <article class="portfolio-kpi">
              <div class="portfolio-kpi-heading">
                <span class="portfolio-kpi-icon portfolio-kpi-icon--yield">
                  <q-icon name="percent" />
                </span>
                <span class="portfolio-kpi-label">
                  <b class="app-kpi-label">{{ t('assets.portfolio.kpis.dividendYield') }}</b>
                  <small class="app-caption">{{
                    t('assets.portfolio.kpis.dividendYieldDescription')
                  }}</small>
                </span>
              </div>
              <div class="portfolio-kpi-values">
                <span>
                  <small class="app-caption">{{ t('assets.portfolio.kpis.gross') }}</small>
                  <strong class="app-kpi-value-secondary">{{
                    portfolioMetrics.grossDividendYield
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('assets.portfolio.kpis.net') }}</small>
                  <strong class="app-kpi-value-secondary">{{
                    portfolioMetrics.netDividendYield
                  }}</strong>
                </span>
              </div>
            </article>
          </AppCard>

          <AppCard class="portfolio-content-card" :padded="false">
            <template v-if="portfolioHoldings !== null">
              <q-tabs
                v-model="portfolioView"
                dense
                no-caps
                inline-label
                align="left"
                indicator-color="transparent"
                class="portfolio-view-tabs"
              >
                <q-tab
                  name="holdings"
                  icon="table_chart"
                  :label="t('assets.portfolio.views.holdings')"
                />
                <q-tab
                  name="charts"
                  icon="donut_large"
                  :label="t('assets.portfolio.views.charts')"
                />
                <q-tab
                  name="historic-dividends"
                  icon="bar_chart"
                  :label="t('assets.portfolio.views.historicDividends')"
                />
              </q-tabs>

              <q-table
                v-if="portfolioView === 'holdings'"
                v-model:pagination="tablePagination"
                class="portfolio-table"
                flat
                dense
                row-key="id"
                :rows="tableRows"
                :columns="tableColumns"
                :loading="readingSheet"
                :rows-per-page-options="[10, 25, 50, 0]"
                :no-data-label="t('assets.portfolio.emptyPortfolio')"
              >
                <template #body-cell-ticker="props">
                  <q-td :props="props">
                    <a
                      class="ticker-link"
                      :href="`https://finance.yahoo.com/quote/${encodeURIComponent(props.value)}`"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <strong>{{ props.value }}</strong>
                    </a>
                  </q-td>
                </template>

                <template #body-cell-country="props">
                  <q-td :props="props">
                    <span class="country-value">
                      <span v-if="countryFlag(props.value)" class="country-flag" aria-hidden="true">
                        {{ countryFlag(props.value) }}
                      </span>
                      <span>{{ props.value || '—' }}</span>
                    </span>
                  </q-td>
                </template>

                <template #header-cell-marketValueBase="props">
                  <q-th :props="props">
                    <span class="combined-heading">
                      <span>{{ t('assets.portfolio.columns.marketValue') }}</span>
                      <span>{{ t('assets.portfolio.columns.portfolioWeight') }}</span>
                    </span>
                  </q-th>
                </template>

                <template #header-cell-annualDividendBase="props">
                  <q-th :props="props">
                    <span class="combined-heading">
                      <span>{{
                        t(
                          mobileTable
                            ? 'assets.portfolio.columns.annualIncome'
                            : 'assets.portfolio.columns.annualDividend',
                        )
                      }}</span>
                      <span>{{ t('assets.portfolio.columns.incomeWeight') }}</span>
                    </span>
                  </q-th>
                </template>

                <template #body-cell-dayChange="props">
                  <q-td :props="props">
                    <span class="daily-change" :class="`daily-change--${props.row.dayChangeTone}`">
                      {{ props.value || '—' }}
                    </span>
                  </q-td>
                </template>

                <template #body-cell-returnPercent="props">
                  <q-td :props="props">
                    <span class="daily-change" :class="`daily-change--${props.row.returnTone}`">
                      {{ props.value || '—' }}
                    </span>
                  </q-td>
                </template>

                <template #body-cell-marketValueBase="props">
                  <q-td :props="props">
                    <span class="combined-value">
                      <strong>{{ props.value || '—' }}</strong>
                      <small class="app-caption">{{ props.row.portfolioWeight || '—' }}</small>
                    </span>
                  </q-td>
                </template>

                <template #body-cell-annualDividendBase="props">
                  <q-td :props="props">
                    <span class="combined-value">
                      <strong>{{ props.value || '—' }}</strong>
                      <small class="app-caption">{{ props.row.incomeWeight || '—' }}</small>
                    </span>
                  </q-td>
                </template>
              </q-table>

              <div v-else-if="portfolioView === 'charts'" class="portfolio-charts-view">
                <AppPeriodSwitch
                  v-model="allocationDimension"
                  class="allocation-dimension-switch"
                  variant="compact"
                  :options="
                    allocationDimensions.map((dimension) => ({
                      value: dimension,
                      label: t(`assets.portfolio.allocation.dimensions.${dimension}`),
                    }))
                  "
                  :aria-label="t('assets.portfolio.views.charts')"
                />

                <div class="portfolio-allocation-charts">
                  <PortfolioAllocationChart
                    :groups="marketValueAllocation"
                    :color-labels="allocationColorLabels"
                    :title="t('assets.portfolio.allocation.marketValue')"
                    :subtitle="allocationSubtitle"
                    :base-currency="activePortfolioSummary.baseCurrency"
                    :aria-label="t('assets.portfolio.allocation.marketValueAria')"
                    :empty-label="t('assets.portfolio.allocation.empty')"
                    @select="openAllocationDetails($event, 'marketValueBase')"
                  />
                  <PortfolioAllocationChart
                    :groups="dividendAllocation"
                    :color-labels="allocationColorLabels"
                    :title="t('assets.portfolio.allocation.dividendIncome')"
                    :subtitle="allocationSubtitle"
                    :base-currency="activePortfolioSummary.baseCurrency"
                    :aria-label="t('assets.portfolio.allocation.dividendIncomeAria')"
                    :empty-label="t('assets.portfolio.allocation.emptyDividends')"
                    @select="openAllocationDetails($event, 'annualDividendBase')"
                  />
                </div>
              </div>

              <div v-else class="portfolio-charts-view">
                <HistoricDividendsChart
                  :values="historicDividendValues"
                  :selected-year="selectedDividendYear"
                  :title="t('assets.portfolio.historicDividends.title')"
                  :subtitle="t('assets.portfolio.historicDividends.subtitle')"
                  :base-currency="activePortfolioSummary.baseCurrency"
                  :aria-label="t('assets.portfolio.historicDividends.ariaLabel')"
                  :empty-label="t('assets.portfolio.historicDividends.empty')"
                  @select-year="selectedDividendYear = $event"
                />
                <DividendCompositionChart
                  :dividends="portfolioDividends || []"
                  :year="selectedDividendYear"
                  :base-currency="activePortfolioSummary.baseCurrency"
                />
              </div>
            </template>

            <div v-else class="app-page-state portfolio-table-empty">
              <q-spinner v-if="readingSheet" color="primary" size="2rem" />
              <q-icon v-else-if="!sheetError" name="table_view" />
              <p v-if="readingSheet">{{ t('assets.portfolio.loadingPositions') }}</p>
              <p v-else-if="!sheetError">{{ t('assets.portfolio.emptyPortfolio') }}</p>
            </div>

            <p v-if="sheetError" class="sheet-error">
              {{ sheetError }}
            </p>
            <p v-else-if="sheetWarningCount" class="sheet-warning">
              {{ t('assets.portfolio.partialImport', { count: sheetWarningCount }) }}
            </p>
          </AppCard>

          <div v-if="!demoPortfolio" class="portfolio-actions">
            <q-btn
              flat
              no-caps
              color="primary"
              icon="open_in_new"
              :label="t('assets.portfolio.openSheet')"
              :href="portfolio.spreadsheetUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="portfolio-action portfolio-action--open"
            />
            <div class="portfolio-management-actions">
              <q-btn
                flat
                no-caps
                color="primary"
                icon="refresh"
                :label="t('assets.portfolio.refresh')"
                :loading="readingSheet"
                class="portfolio-action"
                @click="readPortfolio(true)"
              />
              <q-btn
                flat
                no-caps
                color="primary"
                icon="edit"
                :label="t('assets.portfolio.changeSheet')"
                class="portfolio-action"
                @click="startEditing"
              />
              <q-btn
                flat
                no-caps
                color="negative"
                icon="link_off"
                :label="t('assets.portfolio.disconnect')"
                class="portfolio-action"
                @click="confirmDisconnect = true"
              />
            </div>
            <small v-if="lastCheckedLabel" class="portfolio-last-checked app-caption">
              {{ t('assets.portfolio.lastChecked', { value: lastCheckedLabel }) }}
            </small>
            <small v-if="dataUpdatedLabel" class="portfolio-last-checked app-caption">
              {{ t('assets.portfolio.dataUpdated', { value: dataUpdatedLabel }) }}
            </small>
            <small
              v-if="lastSyncFailed"
              class="portfolio-last-checked app-caption portfolio-sync-warning"
            >
              {{ t('assets.portfolio.lastSyncFailed') }}
            </small>
          </div>
        </template>
      </template>
    </main>

    <AppConfirmDialog
      v-model="confirmDisconnect"
      :title="t('assets.portfolio.disconnectTitle')"
      :message="t('assets.portfolio.disconnectDescription')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('assets.portfolio.disconnect')"
      confirm-color="negative"
      :loading="saving"
      @confirm="disconnect"
    />

    <q-dialog
      :model-value="Boolean(selectedAllocation)"
      @update:model-value="closeAllocationDetails"
    >
      <q-card v-if="selectedAllocation" class="allocation-detail-dialog">
        <q-card-section class="allocation-detail-heading">
          <div>
            <small class="app-caption">{{ allocationDetailMetricLabel }}</small>
            <h2 class="app-card-title">{{ selectedAllocation.name }}</h2>
            <p class="app-card-subtitle">
              {{
                formatCurrencyValue(
                  selectedAllocation.value,
                  activePortfolioSummary.baseCurrency,
                  0,
                )
              }}
              · {{ formatAllocationPercentage(selectedAllocation.percentage) }}
            </p>
          </div>
          <q-btn flat round dense icon="close" :aria-label="t('common.close')" v-close-popup />
        </q-card-section>
        <q-card-section class="allocation-detail-table-section">
          <q-table
            flat
            dense
            row-key="id"
            :rows="allocationDetailRows"
            :columns="allocationDetailColumns"
            :rows-per-page-options="[0]"
            hide-pagination
          />
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { useFinancialModel } from '@/composables/useFinancialModel'
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import DividendCompositionChart from '@/components/assets/DividendCompositionChart.vue'
import HistoricDividendsChart from '@/components/assets/HistoricDividendsChart.vue'
import PortfolioAllocationChart from '@/components/assets/PortfolioAllocationChart.vue'
import {
  investmentPortfolioCache,
  investmentPortfolioCacheIsFresh,
  isGoogleSheetsUrl,
  syncInvestmentPortfolio,
} from '@/services/firebase/investment-portfolios.service'
import {
  annualDividendTotals,
  countryFlag,
  dividendYears,
  formatCurrencyValue,
  portfolioAllocationGroups,
  portfolioKpis,
  portfolioTableRows,
} from '@/domain/financial/investment-portfolio'
import { useAssetsStore } from '@/stores/assets-store'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'

const templateCopyUrl =
  'https://docs.google.com/spreadsheets/d/1Aa2KFXI2ztdnL4SAxglvVQ8-ddfKum9GF-KGmf2xk4U/copy'

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const assetsStore = useAssetsStore()
const model = useFinancialModel()
const preparing = ref(false)
const pageError = ref(null)
const saving = ref(false)
const editing = ref(false)
const spreadsheetUrl = ref('')
const confirmDisconnect = ref(false)
const readingSheet = ref(false)
const portfolioHoldings = ref(null)
const portfolioSummary = ref(null)
const portfolioDividends = ref(null)
const selectedDividendYear = ref('')
const sheetError = ref('')
const sheetWarnings = ref([])
const sheetWarningCount = ref(0)
const tablePagination = ref({ sortBy: 'ticker', descending: false, page: 1, rowsPerPage: 50 })
const portfolioView = ref('holdings')
const allocationDimension = ref('country')
const selectedAllocation = ref(null)
const selectedAllocationMetric = ref('marketValueBase')
let preparationId = 0
let sheetReadId = 0

const allocationDimensions = ['country', 'currency', 'sector', 'industry']

const workspaceId = computed(() => String(route.params.workspaceId))
const assetId = computed(() => String(route.params.assetId))
const investmentsRoute = computed(() => ({
  name: 'asset-category',
  params: { workspaceId: workspaceId.value, category: 'investment' },
}))
const investment = computed(() =>
  assetsStore.itemsForCategory('investment').find((asset) => asset.id === assetId.value),
)
const portfolio = computed(() => investment.value?.detail?.portfolio || null)
const demoPortfolio = computed(() => isDemoWorkspaceId(workspaceId.value))
const configured = computed(() =>
  demoPortfolio.value
    ? Boolean(investmentPortfolioCache(portfolio.value))
    : Boolean(portfolio.value?.spreadsheetUrl),
)
const loading = computed(() => preparing.value || assetsStore.loading)
const error = computed(() => pageError.value || assetsStore.error)
const activePortfolioSummary = computed(
  () => portfolioSummary.value || portfolio.value?.summary || {},
)
const mobileTable = computed(() => $q.screen.lt.sm)
const portfolioMetrics = computed(() => portfolioKpis(activePortfolioSummary.value))
const marketValueAllocation = computed(() =>
  portfolioAllocationGroups(
    portfolioHoldings.value,
    allocationDimension.value,
    'marketValueBase',
    t('assets.portfolio.allocation.unknown'),
  ),
)
const dividendAllocation = computed(() =>
  portfolioAllocationGroups(
    portfolioHoldings.value,
    allocationDimension.value,
    'annualDividendBase',
    t('assets.portfolio.allocation.unknown'),
  ),
)
const historicDividendValues = computed(() => annualDividendTotals(portfolioDividends.value))
const availableDividendYears = computed(() => dividendYears(portfolioDividends.value))
const allocationColorLabels = computed(() =>
  [
    ...new Set(
      [...marketValueAllocation.value, ...dividendAllocation.value].map(({ name }) => name),
    ),
  ].sort((left, right) => left.localeCompare(right)),
)
const allocationSubtitle = computed(() =>
  t('assets.portfolio.allocation.groupedBy', {
    dimension: t(`assets.portfolio.allocation.dimensions.${allocationDimension.value}`),
  }),
)
const allocationDetailRows = computed(() =>
  portfolioTableRows(
    selectedAllocation.value?.holdings || [],
    activePortfolioSummary.value.baseCurrency,
  ),
)
const allocationDetailColumns = computed(() => [
  tableColumn('ticker', t('assets.portfolio.columns.ticker'), 'left', '34%'),
  tableColumn(
    'marketValueBase',
    t('assets.portfolio.columns.marketValue'),
    'right',
    '33%',
    'marketValueBaseValue',
  ),
  tableColumn(
    'annualDividendBase',
    t('assets.portfolio.columns.annualDividend'),
    'right',
    '33%',
    'annualDividendBaseValue',
  ),
])
const allocationDetailMetricLabel = computed(() =>
  t(
    selectedAllocationMetric.value === 'annualDividendBase'
      ? 'assets.portfolio.allocation.dividendIncome'
      : 'assets.portfolio.allocation.marketValue',
  ),
)
const lastCheckedLabel = computed(() => {
  return formatSyncDate(portfolio.value?.cache?.lastCheckedAt)
})
const dataUpdatedLabel = computed(() => {
  return formatSyncDate(portfolio.value?.cache?.dataUpdatedAt)
})
const lastSyncFailed = computed(() => {
  const errorAt = Number(portfolio.value?.sync?.lastErrorAt)
  const successAt = Number(portfolio.value?.sync?.lastSuccessAt)
  return Number.isFinite(errorAt) && (!Number.isFinite(successAt) || errorAt > successAt)
})

function formatSyncDate(timestamp) {
  const value = Number(timestamp)
  if (!Number.isFinite(value)) return ''
  return new Intl.DateTimeFormat('en-IE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}
const tableRows = computed(() =>
  portfolioTableRows(portfolioHoldings.value, activePortfolioSummary.value.baseCurrency),
)
const tableColumns = computed(() => {
  if (mobileTable.value) {
    return [
      tableColumn('ticker', t('assets.portfolio.columns.ticker'), 'left', '24%'),
      tableColumn('country', t('assets.portfolio.columns.country'), 'center', '18%'),
      tableColumn(
        'marketValueBase',
        t('assets.portfolio.columns.marketValue'),
        'center',
        '29%',
        'marketValueBaseValue',
      ),
      tableColumn(
        'annualDividendBase',
        t('assets.portfolio.columns.annualIncome'),
        'center',
        '29%',
        'annualDividendBaseValue',
      ),
    ]
  }

  return [
    tableColumn('ticker', t('assets.portfolio.columns.ticker'), 'left', '11%'),
    tableColumn('country', t('assets.portfolio.columns.country'), 'center', '9%'),
    tableColumn('shares', t('assets.portfolio.columns.shares'), 'center', '10%', 'sharesValue'),
    tableColumn(
      'avgCostLocal',
      t('assets.portfolio.columns.avgCostLocal'),
      'center',
      '12%',
      'avgCostLocalValue',
    ),
    tableColumn(
      'priceLocal',
      t('assets.portfolio.columns.priceLocal'),
      'center',
      '13%',
      'priceLocalValue',
    ),
    tableColumn(
      'dayChange',
      t('assets.portfolio.columns.dayChange'),
      'center',
      '12%',
      'dayChangeValue',
    ),
    tableColumn(
      'returnPercent',
      t('assets.portfolio.columns.returnPercent'),
      'center',
      '10%',
      'returnValue',
    ),
    tableColumn(
      'dividendYield',
      t('assets.portfolio.columns.dividendYield'),
      'center',
      '13%',
      'dividendYieldValue',
    ),
    tableColumn(
      'marketValueBase',
      t('assets.portfolio.columns.marketValue'),
      'center',
      '16%',
      'marketValueBaseValue',
    ),
    tableColumn(
      'annualDividendBase',
      t('assets.portfolio.columns.annualDividend'),
      'center',
      '16%',
      'annualDividendBaseValue',
    ),
  ]
})
const sheetUrlRules = [
  (value) => Boolean(String(value || '').trim()) || t('assets.portfolio.errors.urlRequired'),
  (value) => isGoogleSheetsUrl(value) || t('assets.portfolio.errors.urlInvalid'),
]

watch([workspaceId, assetId], () => prepare(), { immediate: true })
watch(
  availableDividendYears,
  (years) => {
    if (!years.includes(selectedDividendYear.value)) selectedDividendYear.value = years[0] || ''
  },
  { immediate: true },
)

async function prepare(force = false) {
  const currentPreparation = ++preparationId
  clearSheetResult()
  preparing.value = true
  pageError.value = null

  try {
    await model.ensureLoaded(workspaceId.value, { force })
    if (currentPreparation !== preparationId) return

    const investmentConfig = assetsStore.config?.categories?.investment
    if (!assetsStore.setupCompleted || !investmentConfig?.enabled) {
      await router.replace({ name: 'assets', params: { workspaceId: workspaceId.value } })
      return
    }

    if (!investment.value) {
      await router.replace(investmentsRoute.value)
      return
    }
    if (configured.value) void readPortfolio()
  } catch (loadError) {
    pageError.value = loadError
  } finally {
    if (currentPreparation === preparationId) preparing.value = false
  }
}

function startEditing() {
  spreadsheetUrl.value = portfolio.value?.spreadsheetUrl || ''
  editing.value = true
}

function cancelEditing() {
  spreadsheetUrl.value = ''
  editing.value = false
}

async function save() {
  if (saving.value || !isGoogleSheetsUrl(spreadsheetUrl.value)) return
  saving.value = true
  try {
    const result = await assetsStore.saveInvestmentPortfolio(
      workspaceId.value,
      assetId.value,
      spreadsheetUrl.value,
    )
    editing.value = false
    spreadsheetUrl.value = ''
    clearSheetResult()
    applyPortfolioResult(result)
    $q.notify({ type: 'positive', message: t('assets.portfolio.saved'), position: 'top' })
  } catch (error) {
    $q.notify({ type: 'negative', message: portfolioErrorMessage(error), position: 'top' })
  } finally {
    saving.value = false
  }
}

async function disconnect() {
  if (saving.value) return
  saving.value = true
  try {
    await assetsStore.disconnectInvestmentPortfolio(workspaceId.value, assetId.value)
    clearSheetResult()
    confirmDisconnect.value = false
    spreadsheetUrl.value = ''
    $q.notify({ type: 'positive', message: t('assets.portfolio.disconnected'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('assets.portfolio.errors.save'), position: 'top' })
  } finally {
    saving.value = false
  }
}

async function readPortfolio(force = false) {
  const currentRead = ++sheetReadId
  const currentWorkspaceId = workspaceId.value
  const currentAssetId = assetId.value
  sheetError.value = ''
  sheetWarnings.value = []
  sheetWarningCount.value = 0

  const cache = investmentPortfolioCache(portfolio.value)
  const needsClassificationRefresh = portfolioCacheNeedsClassifications(cache)
  if (cache) {
    portfolioHoldings.value = cache.holdings
    portfolioDividends.value = cache.dividends
    portfolioSummary.value = cache.summary
    sheetWarnings.value = cache.warnings || []
    sheetWarningCount.value = Number(cache.warningCount) || sheetWarnings.value.length
  }
  if (demoPortfolio.value) return
  if (!force && !needsClassificationRefresh && investmentPortfolioCacheIsFresh(portfolio.value)) {
    return
  }

  readingSheet.value = true
  try {
    const result = await syncInvestmentPortfolio(
      currentWorkspaceId,
      currentAssetId,
      force || needsClassificationRefresh,
    )
    if (currentRead !== sheetReadId) return
    assetsStore.applyInvestmentPortfolioSync(currentAssetId, result)
    applyPortfolioResult(result)
  } catch (error) {
    if (currentRead !== sheetReadId) return
    sheetError.value = portfolioErrorMessage(error)
  } finally {
    if (currentRead === sheetReadId) readingSheet.value = false
  }
}

function portfolioCacheNeedsClassifications(cache) {
  return Boolean(
    cache?.holdings?.some(
      (holding) => !Object.hasOwn(holding, 'sector') || !Object.hasOwn(holding, 'industry'),
    ),
  )
}

function applyPortfolioResult(result) {
  portfolioHoldings.value = Array.isArray(result?.holdings) ? result.holdings : []
  portfolioDividends.value = Array.isArray(result?.dividends) ? result.dividends : []
  portfolioSummary.value = result?.summary || null
  sheetWarnings.value = Array.isArray(result?.warnings)
    ? result.warnings
    : result?.portfolio?.cache?.warnings || []
  sheetWarningCount.value = Number(result?.warningCount) || sheetWarnings.value.length
}

function clearSheetResult() {
  sheetReadId += 1
  readingSheet.value = false
  portfolioHoldings.value = null
  portfolioDividends.value = null
  portfolioSummary.value = null
  sheetError.value = ''
  sheetWarnings.value = []
  sheetWarningCount.value = 0
  selectedAllocation.value = null
}

function portfolioErrorMessage(error) {
  const message = String(error?.message || '')
    .replace(/^Firebase:\s*/i, '')
    .trim()
  return message && message.length <= 240 ? message : t('assets.portfolio.errors.readSheet')
}

function openAllocationDetails(group, metric) {
  selectedAllocation.value = group
  selectedAllocationMetric.value = metric
}

function closeAllocationDetails(open) {
  if (!open) selectedAllocation.value = null
}

function formatAllocationPercentage(value) {
  return `${new Intl.NumberFormat('en-IE', { maximumFractionDigits: 1 }).format(value)}%`
}

function tableColumn(name, label, align, width, sortField = null) {
  const size = `width: ${width}`
  return {
    name,
    label,
    field: sortField || name,
    format: sortField ? (_value, row) => row[name] : undefined,
    align,
    sortable: true,
    style: size,
    headerStyle: size,
  }
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.portfolio-page {
  @include financial-page;
}

.portfolio-shell {
  @include financial-shell;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--page-section-gap);
}

.setup-card {
  width: 100%;
  max-width: 44rem;
  margin-inline: auto;
}

.form-separator {
  gap: var(--space-3);
  margin: var(--space-6) 0;
}

.portfolio-kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.portfolio-kpi {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--card-gap);
  min-width: 0;
  padding: var(--card-padding);
}

.portfolio-kpi + .portfolio-kpi {
  border-left: 1px solid var(--color-line);
}

.portfolio-kpi-heading {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
}

.portfolio-kpi-label {
  display: grid;
  gap: var(--card-title-subtitle-gap);
  min-width: 0;
}

.portfolio-kpi-icon {
  display: grid;
  place-items: center;
  flex: 0 0 var(--icon-size-kpi-overview);
  width: var(--icon-size-kpi-overview);
  height: var(--icon-size-kpi-overview);
  border-radius: var(--radius-button);
  background: var(--color-blue-soft);
  color: var(--color-primary);
  font-size: 1.375rem;
}

.portfolio-kpi-icon--income {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}

.portfolio-kpi-icon--yield {
  background: var(--color-purple-soft);
  color: var(--color-purple);
}

.portfolio-kpi-values {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);

  > span {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }
}

.portfolio-content-card {
  overflow: hidden;
}

// Navigation between the views of the portfolio: q-tabs with the geometry of the segmented controls.
.portfolio-view-tabs {
  width: fit-content;
  max-width: calc(100% - 2 * var(--space-4));
  min-height: 0;
  margin: var(--space-4) var(--space-4) 0;
  padding: var(--segmented-control-padding);
  border: 1px solid var(--color-line);
  border-radius: var(--segmented-control-radius);
  background: var(--color-surface-muted);

  :deep(.q-tab) {
    min-height: var(--button-height-sm);
    padding-inline: var(--space-4);
    border-radius: var(--segmented-control-radius);
    color: var(--color-copy);
  }

  :deep(.q-tab__content) {
    min-width: 0;
    gap: var(--space-2);
  }

  :deep(.q-tab__icon) {
    font-size: 1.125rem;
  }

  :deep(.q-tab__label) {
    padding: 0;
    font-size: var(--segmented-option-font-size-large);
  }

  :deep(.q-tab--active) {
    background: var(--color-surface);
    box-shadow: var(--shadow-control-selected);
    color: var(--color-primary-dark);
  }
}

.portfolio-charts-view {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-4);
}

.allocation-dimension-switch {
  justify-self: start;
}

.portfolio-allocation-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
}

.portfolio-table {
  width: auto;
  margin: var(--space-4);
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  color: var(--color-ink);

  :deep(table) {
    width: 100%;
    table-layout: fixed;
  }

  :deep(th) {
    height: 3.5rem;
    padding-block: var(--space-2);
    background: var(--color-surface-soft);
    color: var(--color-copy);
    font-size: var(--font-size-table-header);
    font-weight: var(--font-weight-semibold);
    line-height: 1.25;
    text-align: center !important;
    vertical-align: top;
    white-space: normal;
  }

  :deep(th .q-table__sort-icon) {
    flex: 0 0 auto;
  }

  :deep(td) {
    height: 3.2rem;
    padding-inline: 0.85rem;
    border-color: var(--color-line);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  :deep(tbody tr:hover td) {
    background: var(--color-surface-soft);
  }
}

.combined-heading {
  display: inline-grid;
  place-items: center;
}

.combined-value {
  display: grid;
}

.daily-change {
  font-weight: var(--font-weight-bold);
}

.daily-change--positive {
  color: var(--color-success-dark);
}

.daily-change--negative {
  color: var(--color-danger-dark);
}

.daily-change--neutral {
  color: var(--color-copy);
}

.ticker-link {
  color: inherit;
  text-decoration: none;
}

.ticker-link:hover {
  text-decoration: underline;
}

.country-value {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  // Long names wrap instead of covering the next column.
  white-space: normal;
}

.country-flag {
  font-size: 1.15rem;
  line-height: 1;
}

.portfolio-table-empty {
  min-height: 13rem;
  padding: var(--space-8);
}

.sheet-error,
.sheet-warning {
  margin: 0;
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid color-mix(in srgb, var(--color-warning) 25%, transparent);
  background: var(--color-warning-soft);
  color: var(--color-ink);
}

.sheet-error {
  border-top-color: color-mix(in srgb, var(--color-danger) 25%, transparent);
  background: var(--color-red-soft);
  color: var(--color-danger-dark);
}

.portfolio-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-3);
}

.portfolio-management-actions {
  display: flex;
  gap: var(--space-2);
}

.portfolio-action {
  min-height: var(--touch-target-min);
}

.portfolio-last-checked {
  width: 100%;
  text-align: right;
}

.portfolio-sync-warning {
  color: var(--color-danger-dark);
}

.allocation-detail-dialog {
  @include financial-dialog-card(38rem);
  display: flex;
  flex-direction: column;
  max-width: none;
}

.allocation-detail-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--card-padding);
  border-bottom: 1px solid var(--color-line);

  p {
    margin-top: var(--card-title-subtitle-gap);
  }
}

.allocation-detail-table-section {
  min-height: 0;
  padding: 0;
  overflow-y: auto;
}

// The full set of columns scrolls inside the table instead of overlapping.
@media (min-width: bp.$xs-max + 1px) {
  .portfolio-table :deep(table) {
    min-width: 60rem;
  }
}

@media (max-width: bp.$content-compact-max) {
  // Same reading order as the financial overviews: main KPI, then two secondary columns.
  .portfolio-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .portfolio-kpi {
    gap: var(--space-3);
  }

  .portfolio-kpi:first-child {
    grid-column: 1 / -1;
    flex-direction: row;
    align-items: center;
    border-bottom: 1px solid var(--color-line);
  }

  .portfolio-kpi:nth-child(2) {
    border-left: 0;
  }

  .portfolio-kpi:not(:first-child) .portfolio-kpi-label small {
    display: none;
  }

  .portfolio-kpi-values {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);

    > span {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
    }

    strong {
      font-size: var(--font-size-hero-kpi-secondary);
    }
  }

  .portfolio-allocation-charts {
    grid-template-columns: minmax(0, 1fr);
  }

  .portfolio-charts-view {
    padding: var(--space-3);
  }

  .portfolio-table {
    margin: var(--space-3);

    :deep(th),
    :deep(td) {
      padding-inline: var(--space-1);
      letter-spacing: normal;
    }
  }

  .portfolio-management-actions {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
  }

  .portfolio-action {
    width: 100%;
    padding-inline: var(--space-1);
    font-size: var(--font-size-caption);
  }

  .portfolio-action--open {
    border: 1px solid var(--color-line);
    background: var(--color-surface);
  }

  .portfolio-last-checked {
    text-align: center;
  }
}

@media (max-width: bp.$xs-max) {
  .country-value {
    font-size: var(--font-size-caption);
  }

  .portfolio-view-tabs {
    :deep(.q-tab) {
      padding-inline: var(--space-2);
    }

    :deep(.q-tab__icon) {
      display: none;
    }
  }
}
</style>
