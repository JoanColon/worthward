<template>
  <q-page class="cash-model-page">
    <main class="cash-model-shell">
      <div v-if="pageLoading" class="app-page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('assets.cashModel.loading') }}</span>
      </div>
      <section v-else-if="pageError || assetsStore.error" class="app-page-state">
        <q-icon name="cloud_off" />
        <h1 class="app-section-title">{{ t('assets.errors.loadTitle') }}</h1>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </section>

      <template v-else-if="asset">
        <AppPageHeader
          :title="asset.itemName"
          :subtitle="t('assets.cashModel.subtitle')"
          :back-label="t('assets.cashModel.back')"
          :back-to="cashRoute"
        />

        <AppCard class="balance-card" tone="positive">
          <span class="app-card__icon"><q-icon name="account_balance" /></span>
          <div>
            <span class="app-kpi-label">{{ t('assets.cashModel.currentBalance') }}</span>
            <strong class="app-kpi-value">{{ formatCurrency(asset.currentValue) }}</strong>
            <p class="app-kpi-supporting">{{ t('assets.cashModel.balanceNotice') }}</p>
          </div>
        </AppCard>

        <AppCard
          :title="t('assets.cashModel.projection')"
          :subtitle="t('assets.cashModel.projectionDescription')"
        >
          <template #actions>
            <StrategyHorizonSwitch v-model="horizonYears" :options="horizonOptions" />
          </template>
          <CashProjectionChart
            :projection="projection"
            :aria-label="t('assets.cashModel.chartAria')"
          />
        </AppCard>

        <ModelParametersCard
          v-if="!readOnly"
          icon="percent"
          tone="positive"
          :title="t('assets.cashModel.parameters')"
          :summary="parametersSummary"
        >
          <div class="financial-form-grid">
            <div class="dialog-field">
              <label>{{ t('assets.cashModel.annualReturn') }}</label>
              <q-input
                v-model.number="annualReturnPercent"
                outlined
                dense
                type="number"
                min="-100"
                max="100"
                step="0.1"
                suffix="%"
                :rules="[returnRule]"
              />
            </div>
            <p class="app-caption full-row">{{ t('assets.cashModel.parametersDescription') }}</p>
          </div>
          <div class="financial-form-actions">
            <q-btn
              v-if="hasModel"
              flat
              no-caps
              color="negative"
              :label="t('assets.cashModel.remove')"
              :disable="saving"
              @click="removeModel"
            />
            <q-btn
              unelevated
              no-caps
              color="primary"
              :label="t('common.save')"
              :loading="saving"
              @click="saveModel"
            />
          </div>
        </ModelParametersCard>
      </template>
    </main>
  </q-page>
</template>

<script setup>
import { useFinancialModel } from '@/composables/useFinancialModel'
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import CashProjectionChart from '@/components/assets/CashProjectionChart.vue'
import ModelParametersCard from '@/components/financial/ModelParametersCard.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppCard from '@/components/ui/AppCard.vue'
import StrategyHorizonSwitch from '@/components/what-if/StrategyHorizonSwitch.vue'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { projectCashValue } from '../../functions/shared/assets/cash.js'
import { normalizeAnnualReturnPercent } from '../../functions/shared/core/rates.js'
import { useAssetsStore } from '@/stores/assets-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'

const $q = useQuasar()
const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const assetsStore = useAssetsStore()
const model = useFinancialModel()
const workspaceStore = useWorkspaceStore()
const preparing = ref(false)
const pageError = ref(null)
const saving = ref(false)
const annualReturnPercent = ref(0)
const horizonYears = ref(10)
let preparationId = 0

const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const assetId = computed(() => String(route.params.assetId))
const asset = computed(
  () => assetsStore.itemsForCategory('cash').find(({ id }) => id === assetId.value) || null,
)
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const memberIds = computed(() => getWorkspaceMembers(workspace.value).map(({ id }) => id))
const cashRoute = computed(() => ({
  name: 'asset-category',
  params: { workspaceId: workspaceId.value, category: 'cash' },
}))
const pageLoading = computed(() => preparing.value || assetsStore.loading)
const hasModel = computed(() => asset.value?.detail?.cash?.schemaVersion === 1)
const horizonOptions = [5, 10, 20]
const projection = computed(() =>
  Array.from({ length: horizonYears.value + 1 }, (_, years) => ({
    years,
    value: projectCashValue({
      currentBalance: asset.value?.currentValue || 0,
      annualReturnPercent: normalizeAnnualReturnPercent(annualReturnPercent.value, 0),
      months: years * 12,
    }),
  })),
)
const parametersSummary = computed(() =>
  t('assets.cashModel.parametersSummary', {
    rate: Number(annualReturnPercent.value || 0).toLocaleString(locale.value, {
      maximumFractionDigits: 1,
    }),
    years: horizonYears.value,
  }),
)

watch([workspaceId, assetId], () => prepare(), { immediate: true })
watch(asset, resetFields, { immediate: true })

async function prepare(force = false) {
  const current = ++preparationId
  preparing.value = true
  pageError.value = null
  try {
    await model.ensureLoaded(workspaceId.value, { force })
    if (current !== preparationId) return
    if (!asset.value) await router.replace(cashRoute.value)
  } catch (error) {
    pageError.value = error
  } finally {
    if (current === preparationId) preparing.value = false
  }
}

async function saveModel() {
  const rate = normalizeAnnualReturnPercent(annualReturnPercent.value)
  if (saving.value || !asset.value || rate == null) return
  await persist({
    ...(asset.value.detail || {}),
    cash: { schemaVersion: 1, annualReturnPercent: rate },
  })
}

async function removeModel() {
  if (saving.value || !asset.value) return
  const detail = { ...(asset.value.detail || {}) }
  delete detail.cash
  const saved = await persist(detail)
  if (saved) annualReturnPercent.value = 0
}

async function persist(detail) {
  saving.value = true
  try {
    await assetsStore.editAsset(
      workspaceId.value,
      asset.value.id,
      { ...asset.value, detail },
      memberIds.value,
    )
    $q.notify({ type: 'positive', message: t('assets.cashModel.saved'), position: 'top' })
    return true
  } catch {
    $q.notify({ type: 'negative', message: t('assets.errors.save'), position: 'top' })
    return false
  } finally {
    saving.value = false
  }
}

function resetFields() {
  annualReturnPercent.value = asset.value?.detail?.cash?.annualReturnPercent ?? 0
}

function returnRule(value) {
  return normalizeAnnualReturnPercent(value) != null || t('assets.cashModel.invalidReturn')
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.cash-model-page {
  @include financial-page;
}

.cash-model-shell {
  @include financial-shell;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--page-section-gap);
}

.balance-card {
  display: flex;
  align-items: center;
  gap: var(--card-header-gap);

  > div {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  p {
    margin: 0;
  }
}

.dialog-field {
  @include financial-dialog-field;
}

.financial-form-grid p {
  margin: 0;
}
</style>
