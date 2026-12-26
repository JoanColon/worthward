<template>
  <q-page class="portfolio-page">
    <main class="portfolio-shell">
      <div v-if="loading" class="app-page-state app-page-state--packed">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('assets.portfolio.loading') }}</span>
      </div>

      <section v-else-if="error" class="app-page-state app-page-state--packed error-state">
        <q-icon name="cloud_off" />
        <h1>{{ t('assets.portfolio.errors.loadTitle') }}</h1>
        <p>{{ t('assets.portfolio.errors.load') }}</p>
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

        <section v-if="!configured || editing" class="setup-card">
          <span class="setup-icon"><q-icon name="table_view" /></span>
          <div class="setup-copy">
            <h2>
              {{ t(configured ? 'assets.portfolio.changeTitle' : 'assets.portfolio.connectTitle') }}
            </h2>
            <p>{{ t('assets.portfolio.connectDescription') }}</p>
          </div>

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

          <div class="app-separator form-separator">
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
            <div class="form-actions">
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
        </section>

        <template v-else>
          <section
            v-if="portfolioHoldings !== null"
            class="portfolio-kpis"
            :aria-label="t('assets.portfolio.kpis.label')"
          >
            <article class="portfolio-kpi">
              <div class="portfolio-kpi-heading">
                <span class="portfolio-kpi-icon"><q-icon name="account_balance_wallet" /></span>
                <span class="portfolio-kpi-label">
                  <b>{{ t('assets.portfolio.kpis.portfolioValue') }}</b>
                  <small>{{ t('assets.portfolio.kpis.portfolioValueDescription') }}</small>
                </span>
              </div>
              <strong>{{ portfolioMetrics.totalPortfolioValue }}</strong>
            </article>

            <article class="portfolio-kpi">
              <div class="portfolio-kpi-heading">
                <span class="portfolio-kpi-icon portfolio-kpi-icon--income">
                  <q-icon name="payments" />
                </span>
                <span class="portfolio-kpi-label">
                  <b>{{ t('assets.portfolio.kpis.annualIncome') }}</b>
                  <small>{{ t('assets.portfolio.kpis.annualIncomeDescription') }}</small>
                </span>
              </div>
              <div class="portfolio-kpi-values">
                <span>
                  <small>{{ t('assets.portfolio.kpis.gross') }}</small>
                  <strong>{{ portfolioMetrics.grossDividendIncome }}</strong>
                </span>
                <span>
                  <small>{{ t('assets.portfolio.kpis.net') }}</small>
                  <strong>{{ portfolioMetrics.netDividendIncome }}</strong>
                </span>
              </div>
            </article>

            <article class="portfolio-kpi">
              <div class="portfolio-kpi-heading">
                <span class="portfolio-kpi-icon portfolio-kpi-icon--yield">
                  <q-icon name="percent" />
                </span>
                <span class="portfolio-kpi-label">
                  <b>{{ t('assets.portfolio.kpis.dividendYield') }}</b>
                  <small>{{ t('assets.portfolio.kpis.dividendYieldDescription') }}</small>
                </span>
              </div>
              <div class="portfolio-kpi-values">
                <span>
                  <small>{{ t('assets.portfolio.kpis.gross') }}</small>
                  <strong>{{ portfolioMetrics.grossDividendYield }}</strong>
                </span>
                <span>
                  <small>{{ t('assets.portfolio.kpis.net') }}</small>
                  <strong>{{ portfolioMetrics.netDividendYield }}</strong>
                </span>
              </div>
            </article>
          </section>

          <section class="portfolio-content-card">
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
                      <small>{{ props.row.portfolioWeight || '—' }}</small>
                    </span>
                  </q-td>
                </template>

                <template #body-cell-annualDividendBase="props">
                  <q-td :props="props">
                    <span class="combined-value">
                      <strong>{{ props.value || '—' }}</strong>
                      <small>{{ props.row.incomeWeight || '—' }}</small>
                    </span>
                  </q-td>
                </template>
              </q-table>

              <div v-else-if="portfolioView === 'charts'" class="portfolio-allocation-view">
                <q-tabs
                  v-model="allocationDimension"
                  dense
                  no-caps
                  outside-arrows
                  mobile-arrows
                  align="left"
                  active-color="primary"
                  indicator-color="primary"
                  class="allocation-dimension-tabs"
                >
                  <q-tab
                    v-for="dimension in allocationDimensions"
                    :key="dimension"
                    :name="dimension"
                    :label="t(`assets.portfolio.allocation.dimensions.${dimension}`)"
                  />
                </q-tabs>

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

              <div v-else class="historic-dividends-view">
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

            <div v-else class="portfolio-table-empty">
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
          </section>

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
            <small v-if="lastCheckedLabel" class="portfolio-last-checked">
              {{ t('assets.portfolio.lastChecked', { value: lastCheckedLabel }) }}
            </small>
            <small v-if="dataUpdatedLabel" class="portfolio-last-checked">
              {{ t('assets.portfolio.dataUpdated', { value: dataUpdatedLabel }) }}
            </small>
            <small v-if="lastSyncFailed" class="portfolio-sync-warning">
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
            <small>{{ allocationDetailMetricLabel }}</small>
            <h2>{{ selectedAllocation.name }}</h2>
            <p>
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
  @include financial-shell(wide);
}
.error-state > .q-icon {
  font-size: 3rem;
}
.setup-card,
.portfolio-content-card {
  @include dashboard-card;
  margin-top: 0.75rem;
}
.setup-card {
  display: grid;
  max-width: 44rem;
  margin-right: auto;
  margin-left: auto;
  padding: clamp(1.4rem, 4vw, 2.5rem);
}
.setup-icon {
  display: grid;
  place-items: center;
  width: 3.5rem;
  height: 3.5rem;
  border-radius: 1rem;
  background: var(--color-green-soft);
  color: var(--color-success-dark);
  font-size: 1.65rem;
}
.setup-copy h2 {
  margin: 1rem 0 0;
  color: var(--color-ink);
  font-size: 1.65rem;
}
.setup-copy p {
  color: var(--color-copy);
}
.template-button {
  justify-self: start;
  margin-top: 0.5rem;
}
.form-separator {
  gap: 0.8rem;
  margin: 1.5rem 0;
  color: var(--color-muted);
  font-size: 0.78rem;
}
.sheet-form {
  display: grid;
  gap: 1rem;
}
.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}
.portfolio-content-card {
  overflow: hidden;
}
.portfolio-kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
  margin-top: 1.5rem;
}
.portfolio-kpi {
  display: flex;
  min-width: 0;
  min-height: 9rem;
  flex-direction: column;
  padding: 1.25rem;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.portfolio-kpi + .portfolio-kpi {
  border-left: 1px solid var(--color-line);
}
.portfolio-kpi-heading {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  color: var(--color-copy);
  font-size: 0.82rem;
}
.portfolio-kpi-label {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}
.portfolio-kpi-label b {
  color: var(--color-copy);
  font-size: 0.82rem;
}
.portfolio-kpi-label small {
  color: var(--color-copy);
  font-size: 0.72rem;
  font-weight: 400;
  line-height: 1.3;
}
.portfolio-kpi-icon {
  display: grid;
  width: 2.35rem;
  height: 2.35rem;
  place-items: center;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--color-blue-soft);
  color: var(--color-primary);
  font-size: 1.05rem;
}
.portfolio-kpi-icon--income {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}
.portfolio-kpi-icon--yield {
  background: var(--color-purple-soft);
  color: var(--color-purple);
}
.portfolio-kpi > strong,
.portfolio-kpi-values {
  margin-top: auto;
  padding-top: 0.9rem;
}
.portfolio-kpi strong {
  overflow: hidden;
  color: var(--color-ink);
  font-size: clamp(1.7rem, 3vw, 2.35rem);
  line-height: 1;
  letter-spacing: -0.04em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.portfolio-kpi-values {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.portfolio-kpi-values > span {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}
.portfolio-kpi-values small {
  color: var(--color-copy);
  font-size: var(--font-size-caption);
}
.portfolio-kpi-values strong {
  font-size: clamp(1.4rem, 2.2vw, 2rem);
}
.portfolio-kpis + .portfolio-content-card {
  margin-top: 1rem;
}
.portfolio-view-tabs {
  width: fit-content;
  max-width: calc(100% - 2rem);
  min-height: 2.75rem;
  margin: 1rem 1rem 0;
  padding: 0.25rem;
  border: 1px solid var(--color-line);
  border-radius: 0.85rem;
  background: var(--color-surface-soft);
}
.portfolio-view-tabs :deep(.q-tab) {
  min-height: 2.2rem;
  padding: 0 1rem;
  border-radius: 0.62rem;
  color: var(--color-copy);
  transition:
    background-color 160ms ease,
    box-shadow 160ms ease,
    color 160ms ease;
}
.portfolio-view-tabs :deep(.q-tab__content) {
  min-width: 0;
  gap: 0.4rem;
  font-size: 0.82rem;
  font-weight: 700;
}
.portfolio-view-tabs :deep(.q-tab__icon) {
  font-size: 1.05rem;
}
.portfolio-view-tabs :deep(.q-tab--active) {
  background: var(--color-surface);
  box-shadow: 0 1px 3px rgb(15 36 72 / 10%);
  color: var(--color-primary);
}
.portfolio-allocation-view {
  padding: 1rem;
}
.allocation-dimension-tabs {
  width: fit-content;
  max-width: 100%;
  min-height: 2.5rem;
  padding: 0 0.25rem;
  border: 1px solid var(--color-line);
  border-radius: 0.7rem;
  background: var(--color-surface-soft);
}
.portfolio-allocation-charts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.8rem;
  margin-top: 0.8rem;
}
.portfolio-table {
  width: calc(100% - 2rem);
  margin: 1rem;
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  color: var(--color-ink);
}
.portfolio-table :deep(.q-table__middle) {
  max-width: 100%;
}
.portfolio-table :deep(table) {
  width: 100%;
  table-layout: fixed;
}
.portfolio-table :deep(th) {
  height: 3.5rem;
  padding-top: 0.65rem;
  padding-bottom: 0.35rem;
  background: var(--color-surface-soft);
  color: var(--color-copy);
  font-size: 0.72rem;
  font-weight: 750;
  letter-spacing: 0.025em;
  line-height: 1.25;
  text-align: center !important;
  vertical-align: top;
  white-space: normal;
}
.portfolio-table :deep(th .q-table__sort-icon) {
  flex: 0 0 auto;
}
.combined-heading {
  display: inline-grid;
  gap: 0.08rem;
  place-items: center;
  line-height: 1.15;
  text-align: center;
}
.combined-heading > span {
  white-space: nowrap;
}
.portfolio-table :deep(td) {
  height: 3.2rem;
  padding-right: 0.85rem;
  padding-left: 0.85rem;
  border-color: var(--color-line);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.portfolio-table :deep(tbody tr:hover td) {
  background: var(--color-surface-soft);
}
.daily-change {
  font-weight: 700;
}
.daily-change--positive {
  color: var(--color-success-dark);
}
.daily-change--negative {
  color: var(--color-danger);
}
.daily-change--neutral {
  color: var(--color-copy);
}
.combined-value {
  display: grid;
  gap: 0.05rem;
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
  gap: 0.35rem;
}
.country-flag {
  font-size: 1.15rem;
  line-height: 1;
}
.combined-value strong {
  color: var(--color-ink);
  font-weight: 700;
}
.combined-value small {
  color: var(--color-copy);
  font-size: 0.72rem;
}
.portfolio-table-empty {
  display: grid;
  min-height: 13rem;
  padding: 2rem;
  place-content: center;
  justify-items: center;
  color: var(--color-copy);
  text-align: center;
}
.portfolio-table-empty .q-icon {
  color: var(--color-muted);
  font-size: 2.4rem;
}
.portfolio-table-empty p {
  margin: 0.65rem 0 0;
}
.portfolio-content-card .sheet-error {
  margin: 0;
  padding: 0.8rem 1.5rem;
  border-top: 1px solid color-mix(in srgb, var(--color-danger) 25%, transparent);
  background: color-mix(in srgb, var(--color-danger) 7%, white);
  color: var(--color-danger);
}
.portfolio-content-card .sheet-warning {
  margin: 0;
  padding: 0.8rem 1.5rem;
  border-top: 1px solid color-mix(in srgb, #b7791f 25%, transparent);
  background: #fff8e8;
  color: #7a4b00;
}
.portfolio-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: 0.75rem;
  padding: 0.25rem 0.5rem;
}
.portfolio-management-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.portfolio-action {
  min-height: 2.75rem;
}
.portfolio-last-checked {
  width: 100%;
  color: var(--color-muted);
  font-size: 0.7rem;
  text-align: right;
}
.portfolio-sync-warning {
  width: 100%;
  color: var(--color-danger);
  font-size: 0.72rem;
  text-align: right;
}
.allocation-detail-dialog {
  width: min(38rem, calc(100vw - 2rem));
  max-width: none;
  overflow: hidden;
  border-radius: var(--radius-card);
}
.allocation-detail-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.8rem;
  border-bottom: 1px solid var(--color-line);
}
.allocation-detail-heading small,
.allocation-detail-heading h2,
.allocation-detail-heading p {
  margin: 0;
}
.allocation-detail-heading small,
.allocation-detail-heading p {
  color: var(--color-copy);
}
.allocation-detail-heading h2 {
  margin-top: 0.1rem;
  font-size: 1.25rem;
}
.allocation-detail-heading p {
  margin-top: 0.25rem;
  font-size: 0.8rem;
}
.allocation-detail-table-section {
  padding: 0;
}

@media (max-width: bp.$content-compact-max) {
  .portfolio-table :deep(th) {
    padding-right: 0.2rem;
    padding-left: 0.2rem;
    font-size: 0.62rem;
  }
  .portfolio-kpis {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-top: 1rem;
  }
  .portfolio-allocation-view {
    padding: 0.75rem;
  }
  .portfolio-allocation-charts {
    grid-template-columns: 1fr;
  }
  .portfolio-kpi {
    min-height: 8rem;
    padding: 0.75rem 0.45rem;
  }
  .portfolio-kpi + .portfolio-kpi {
    border-left: 1px solid var(--color-line);
  }
  .portfolio-kpi-heading {
    min-height: 3.25rem;
    gap: 0.3rem;
    font-size: 0.78rem;
    line-height: 1.2;
  }
  .portfolio-kpi-label b {
    font-size: 0.78rem;
    line-height: 1.2;
    white-space: normal;
  }
  .portfolio-kpi-icon {
    width: 1.5rem;
    height: 1.5rem;
    font-size: 0.72rem;
  }
  .portfolio-kpi > strong {
    display: flex;
    width: 100%;
    flex: 1;
    align-items: center;
    justify-content: center;
    margin-top: 0;
    padding-top: 0;
    font-size: clamp(1.15rem, 5vw, 1.5rem);
    text-align: center;
  }
  .portfolio-kpi-values {
    grid-template-columns: 1fr;
    gap: var(--space-2);
    margin-top: 0;
    padding-top: var(--space-2);
  }
  .portfolio-kpi-values > span {
    gap: 0;
    text-align: center;
  }
  .portfolio-kpi-values strong {
    font-size: clamp(1rem, 4vw, 1.25rem);
  }
  .portfolio-kpi-values small {
    font-size: 0.65rem;
  }
  .portfolio-kpi-label small {
    display: none;
  }
  .portfolio-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem;
    padding: 0;
  }
  .portfolio-action--open {
    grid-column: 1 / -1;
    border: 1px solid var(--color-line);
    border-radius: 0.75rem;
    background: var(--color-surface);
  }
  .portfolio-management-actions {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.35rem;
  }
  .portfolio-actions > .q-btn,
  .portfolio-management-actions > .q-btn {
    width: 100%;
    min-width: 0;
    padding-inline: 0.35rem;
    font-size: 0.72rem;
  }
  .portfolio-last-checked,
  .portfolio-sync-warning {
    grid-column: 1 / -1;
    text-align: center;
  }
}
</style>
