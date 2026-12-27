<template>
  <q-page class="model-page">
    <main class="model-shell">
      <div v-if="pageLoading" class="app-page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('assets.realEstate.loading') }}</span>
      </div>
      <section
        v-else-if="pageError || model.hasError.value || assetsStore.error || liabilitiesStore.error"
        class="app-page-state"
      >
        <q-icon name="cloud_off" />
        <h1 class="app-section-title">{{ t('assets.errors.loadTitle') }}</h1>
        <q-btn
          color="primary"
          unelevated
          no-caps
          icon="refresh"
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </section>
      <template v-else-if="asset">
        <AppPageHeader
          :title="asset.itemName"
          :back-label="t('assets.realEstate.back')"
          :back-to="propertiesRoute"
        />

        <AppCard class="equity-card">
          <span class="equity-label app-kpi-label">{{
            t('assets.realEstate.currentHomeEquity')
          }}</span>
          <strong class="equity-value app-kpi-value">{{ formatCurrency(currentEquity) }}</strong>
          <div class="equity-ratio">
            <b class="app-row-value">{{ formatPercentage(currentEquityRatio) }}</b>
            <span class="app-caption">{{ t('assets.realEstate.ofPropertyValue') }}</span>
          </div>
          <div class="equity-breakdown">
            <div>
              <q-icon name="home" />
              <span>
                <span class="app-caption">{{ t('assets.realEstate.propertyValue') }}</span>
                <strong class="app-row-value">{{ formatCurrency(asset.currentValue) }}</strong>
              </span>
            </div>
            <div v-if="linkedMortgage">
              <q-icon name="layers" />
              <span>
                <span class="app-caption">{{ t('assets.realEstate.mortgageBalance') }}</span>
                <strong class="app-row-value">{{ formatCurrency(linkedMortgage.balance) }}</strong>
              </span>
            </div>
          </div>
        </AppCard>

        <q-banner
          v-if="linkedMortgage && !mortgageProjection.available"
          rounded
          class="warning-banner"
        >
          <template #avatar><q-icon name="warning_amber" color="warning" /></template>
          {{ t('assets.realEstate.missingMortgageModel') }}
          <template #action
            ><q-btn
              flat
              no-caps
              color="primary"
              :label="t('assets.realEstate.openMortgage')"
              :to="mortgageRoute"
          /></template>
        </q-banner>
        <q-banner v-else-if="missingLinkedMortgage" rounded class="warning-banner">
          <template #avatar><q-icon name="link_off" color="warning" /></template>
          {{ t('assets.realEstate.missingMortgage') }}
        </q-banner>

        <AppCard :title="t('assets.realEstate.chartTitle')" :subtitle="chartDescription">
          <template #actions>
            <StrategyHorizonSwitch v-model="horizonYears" :options="horizonOptions" />
            <q-btn
              v-if="linkedMortgage"
              class="mortgage-link"
              flat
              no-caps
              color="primary"
              icon-right="open_in_new"
              :label="linkedMortgage.itemName"
              :to="mortgageRoute"
            />
          </template>
          <RealEstateProjectionChart
            :projection="projection"
            :show-mortgage="mortgageProjection.available"
            :show-equity="equityAvailable"
            :aria-label="t('assets.realEstate.chartAria')"
          />
        </AppCard>

        <ModelParametersCard
          v-if="!readOnly"
          :title="t('assets.realEstate.parameters')"
          :summary="parametersSummary"
        >
          <div class="financial-form-grid">
            <div class="dialog-field">
              <label>{{ t('assets.realEstate.purchasePrice') }}</label>
              <q-input
                v-model="purchasePrice"
                outlined
                dense
                type="number"
                min="0"
                step="0.01"
                :prefix="currencySymbol"
                :rules="[purchasePriceRule]"
              />
            </div>
            <div class="dialog-field">
              <label>{{ t('assets.realEstate.purchaseDate') }}</label>
              <q-input
                v-model="purchaseDate"
                outlined
                dense
                type="date"
                :max="today"
                :rules="[purchaseDateRule]"
              />
            </div>
            <div class="dialog-field">
              <label>{{ t('assets.realEstate.appreciationRate') }}</label>
              <q-input
                v-model.number="appreciationRate"
                outlined
                dense
                type="number"
                min="-100"
                max="100"
                step="0.1"
                suffix="%"
                :rules="[rateRule]"
              />
            </div>
            <p class="app-caption full-row">{{ t('assets.realEstate.estimateNotice') }}</p>
          </div>
          <div class="financial-form-actions">
            <q-btn
              unelevated
              no-caps
              color="primary"
              :label="t('common.save')"
              :loading="saving"
              @click="saveRealEstateModel"
            />
          </div>
        </ModelParametersCard>
      </template>
    </main>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { calculateFinancialSharePercent } from '../../functions/shared/positions/overview-metrics.js'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import RealEstateProjectionChart from '@/components/assets/RealEstateProjectionChart.vue'
import ModelParametersCard from '@/components/financial/ModelParametersCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import StrategyHorizonSwitch from '@/components/what-if/StrategyHorizonSwitch.vue'
import { mortgageDetailFromLiability } from '@/domain/financial/mortgage-liability-adapter'
import { buildFrenchMortgageScheduleFromBalance } from '../../functions/shared/liabilities/mortgage.js'
import {
  DEFAULT_APPRECIATION_RATE,
  projectRealEstate,
} from '../../functions/shared/assets/real-estate-projection.js'
import { normalizeNonNegativeMoneyOrNull } from '../../functions/shared/core/money.js'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { currencySymbol, formatCurrency, formatPercentage } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'

const $q = useQuasar()
const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const workspaceStore = useWorkspaceStore()
const model = useFinancialModel()
const preparing = ref(false)
const pageError = ref(null)
const purchasePrice = ref('')
const purchaseDate = ref('')
const appreciationRate = ref(DEFAULT_APPRECIATION_RATE)
const horizonYears = ref(20)
const saving = ref(false)
let preparationId = 0

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const assetId = computed(() => String(route.params.assetId))
const asset = computed(
  () => assetsStore.itemsForCategory('real_estate').find(({ id }) => id === assetId.value) || null,
)
const linkedMortgage = computed(
  () =>
    liabilitiesStore
      .itemsForCategory('mortgage')
      .find(({ id }) => id === asset.value?.mortgageLiabilityId) || null,
)
const missingLinkedMortgage = computed(() =>
  Boolean(asset.value?.mortgageLiabilityId && !linkedMortgage.value),
)
const mortgageModel = computed(() => mortgageDetailFromLiability(linkedMortgage.value))
const mortgageProjection = computed(() => {
  if (!mortgageModel.value) return { available: false, schedule: [] }
  if (mortgageModel.value.currentBalance === 0) return { available: true, schedule: [] }
  try {
    return {
      available: true,
      schedule: buildFrenchMortgageScheduleFromBalance({ ...mortgageModel.value, asOfDate: today }),
    }
  } catch {
    return { available: false, schedule: [] }
  }
})
const originalMortgageSchedule = computed(() => {
  if (!mortgageModel.value) return []
  try {
    return buildFrenchMortgageScheduleFromBalance({
      currentBalance: mortgageModel.value.originalPrincipal,
      annualInterestRate: mortgageModel.value.annualInterestRate,
      monthlyPayment: mortgageModel.value.monthlyPayment,
      asOfDate: mortgageModel.value.startDate,
      termMonths: mortgageModel.value.termMonths,
    })
  } catch {
    return []
  }
})
const mortgageTimeline = computed(() => {
  if (!mortgageProjection.value.available || !mortgageModel.value) return []
  return [
    { date: mortgageModel.value.startDate, balance: mortgageModel.value.originalPrincipal },
    ...originalMortgageSchedule.value
      .filter(({ date }) => date < today)
      .map(({ date, remainingBalance }) => ({ date, balance: remainingBalance })),
    { date: today, balance: mortgageModel.value.currentBalance },
    ...mortgageProjection.value.schedule.map(({ date, remainingBalance }) => ({
      date,
      balance: remainingBalance,
    })),
  ]
})
const equityAvailable = computed(
  () => !asset.value?.mortgageLiabilityId || mortgageProjection.value.available,
)
const currentEquity = computed(
  () => Number(asset.value?.currentValue || 0) - Number(linkedMortgage.value?.balance || 0),
)
const currentEquityRatio = computed(() =>
  calculateFinancialSharePercent(currentEquity.value, asset.value?.currentValue),
)
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const memberIds = computed(() => getWorkspaceMembers(workspace.value).map(({ id }) => id))
const propertiesRoute = computed(() => ({
  name: 'asset-category',
  params: { workspaceId: workspaceId.value, category: 'real_estate' },
}))
const mortgageRoute = computed(() => ({
  name: 'mortgage-detail',
  params: { workspaceId: workspaceId.value, liabilityId: linkedMortgage.value?.id },
}))
const today = financialAsOfDate(workspaceId.value)
const projection = computed(() => {
  if (
    normalizeNonNegativeMoneyOrNull(purchasePrice.value) === null ||
    !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate.value)
  ) {
    return []
  }
  return projectRealEstate({
    purchasePrice: normalizeNonNegativeMoneyOrNull(purchasePrice.value),
    purchaseDate: purchaseDate.value,
    currentDate: today,
    annualAppreciationRate: appreciationRate.value,
    hasMortgage: mortgageProjection.value.available,
    mortgageTimeline: mortgageTimeline.value,
    horizonMonths: horizonYears.value * 12,
  })
})
const horizonOptions = [10, 20, 30]
const parametersSummary = computed(() =>
  t('assets.realEstate.parameterSummary', {
    rate: Number(appreciationRate.value || 0).toLocaleString(locale.value, {
      maximumFractionDigits: 2,
    }),
    years: horizonYears.value,
  }),
)
const chartDescription = computed(() =>
  equityAvailable.value
    ? t('assets.realEstate.chartDescription')
    : t('assets.realEstate.propertyOnlyDescription'),
)
const pageLoading = computed(
  () => preparing.value || assetsStore.loading || liabilitiesStore.loading,
)

watch([workspaceId, assetId], () => prepare(), { immediate: true })
watch([asset, mortgageModel], resetModelFields, { immediate: true })

async function prepare(force = false) {
  const current = ++preparationId
  preparing.value = true
  pageError.value = null
  try {
    await model.ensureLoaded(workspaceId.value, { force })
    if (current !== preparationId) return
    if (!asset.value) await router.replace(propertiesRoute.value)
  } catch (error) {
    pageError.value = error
  } finally {
    if (current === preparationId) preparing.value = false
  }
}

async function saveRealEstateModel() {
  if (
    saving.value ||
    !asset.value ||
    purchasePriceRule(purchasePrice.value) !== true ||
    purchaseDateRule(purchaseDate.value) !== true ||
    rateRule(appreciationRate.value) !== true
  ) {
    return
  }
  saving.value = true
  try {
    await assetsStore.editAsset(
      workspaceId.value,
      asset.value.id,
      {
        ...asset.value,
        detail: {
          ...(asset.value.detail || {}),
          realEstate: {
            schemaVersion: 2,
            purchasePrice: normalizeNonNegativeMoneyOrNull(purchasePrice.value),
            purchaseDate: purchaseDate.value,
            annualAppreciationRate: Number(appreciationRate.value),
          },
        },
      },
      memberIds.value,
    )
    $q.notify({ type: 'positive', message: t('assets.realEstate.saved'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('assets.errors.save'), position: 'top' })
  } finally {
    saving.value = false
  }
}

function resetModelFields() {
  const model = asset.value?.detail?.realEstate
  purchasePrice.value =
    model?.schemaVersion === 2 ? model.purchasePrice : (asset.value?.currentValue ?? '')
  purchaseDate.value =
    model?.schemaVersion === 2 ? model.purchaseDate : mortgageModel.value?.startDate || ''
  appreciationRate.value = model?.annualAppreciationRate ?? DEFAULT_APPRECIATION_RATE
}

function purchasePriceRule(value) {
  return (
    normalizeNonNegativeMoneyOrNull(value) !== null || t('assets.realEstate.invalidPurchasePrice')
  )
}

function purchaseDateRule(value) {
  const date = String(value || '')
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match || date > today) return t('assets.realEstate.invalidPurchaseDate')
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return (
    (parsed.getUTCFullYear() === Number(match[1]) &&
      parsed.getUTCMonth() === Number(match[2]) - 1 &&
      parsed.getUTCDate() === Number(match[3])) ||
    t('assets.realEstate.invalidPurchaseDate')
  )
}

function rateRule(value) {
  const number = Number(value)
  return (
    (Number.isFinite(number) && number >= -100 && number <= 100) ||
    t('assets.realEstate.invalidRate')
  )
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.model-page {
  @include financial-page;
}

.model-shell {
  @include financial-shell;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--page-section-gap);
}

.equity-card {
  display: grid;
  grid-template-areas:
    'label breakdown ratio'
    'value breakdown ratio';
  grid-template-columns: minmax(13rem, 0.8fr) minmax(20rem, 1.2fr) auto;
  gap: var(--space-2) var(--space-8);
  align-items: center;
}

.equity-label {
  grid-area: label;
}

.equity-value {
  grid-area: value;
}

.equity-ratio {
  grid-area: ratio;
  display: grid;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  background: var(--color-green-soft);
  text-align: center;

  > * {
    color: var(--color-success-dark);
  }
}

.equity-breakdown {
  grid-area: breakdown;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);

  > div {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }

  > div + div {
    padding-left: var(--space-4);
    border-left: 1px solid var(--color-line);
  }

  > div > span {
    display: grid;
    min-width: 0;
  }

  .q-icon {
    flex: 0 0 auto;
    color: var(--color-copy);
    font-size: 1.5rem;
  }
}

.dialog-field {
  @include financial-dialog-field;
}

.financial-form-grid p {
  margin: 0;
}

.warning-banner {
  border-radius: var(--radius-card);
  background: var(--color-warning-soft);
  color: var(--color-ink);
}

@media (min-width: bp.$md-max + 1px) {
  .financial-form-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: bp.$content-compact-max) {
  .mortgage-link {
    display: none;
  }

  .equity-card {
    grid-template-areas:
      'label ratio'
      'value value'
      'breakdown breakdown';
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-3);
  }

  .equity-ratio {
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
  }
}
</style>
