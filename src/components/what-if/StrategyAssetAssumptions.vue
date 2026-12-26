<template>
  <div class="asset-assumptions">
    <div v-if="showModelRow" class="asset-assumptions__row">
      <span class="asset-assumptions__label">
        <q-checkbox
          color="primary"
          :model-value="useModelReturn"
          :disable="!modelSelectable"
          :aria-label="t('whatIf.strategy.modelReturn.label')"
          @update:model-value="selectSource(true)"
        />
        <span class="app-row-title">{{ t('whatIf.strategy.modelReturn.label') }}</span>
        <q-icon
          name="info_outline"
          class="asset-assumptions__info"
          tabindex="0"
          :aria-label="modelHelp"
        >
          <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
            modelHelp
          }}</q-tooltip>
        </q-icon>
      </span>
      <span class="asset-assumptions__value asset-assumptions__value--static">
        <strong class="app-row-value">{{ modelTotalText }}</strong>
        <q-icon name="edit" class="invisible" aria-hidden="true" />
      </span>
    </div>
    <!-- What the model's return is made of: its valuation (appreciation) and the income it pays. -->
    <template v-if="appreciation != null && useModelReturn">
      <div class="asset-assumptions__row asset-assumptions__row--nested">
        <span class="app-body">{{ t('whatIf.strategy.capitalAppreciation') }}</span>
        <!-- Following the model's income, the appreciation is the part of the total the yield leaves. -->
        <InlineValueEdit
          v-if="incomeModel && useModelReturn"
          class="asset-assumptions__value"
          :value="appreciation"
          :label="`${label} · ${t('whatIf.strategy.capitalAppreciation')}`"
          :aria-label="`${label} · ${t('whatIf.strategy.capitalAppreciation')}`"
          :parse="parseDecimalPercent"
          :min="-100"
          :max="100"
          :step="0.1"
          suffix="%"
          @save="emit('update:appreciation', $event)"
        >
          <span class="app-body asset-assumptions__detail-value"
            >{{ appreciation.toFixed(1) }}%</span
          >
          <q-icon name="edit" aria-hidden="true" />
        </InlineValueEdit>
        <span v-else class="asset-assumptions__value asset-assumptions__value--static">
          <span class="app-body asset-assumptions__detail-value">{{
            modelReturn == null || incomeModel ? '—' : `${modelReturn.toFixed(1)}%`
          }}</span>
          <q-icon name="edit" class="invisible" aria-hidden="true" />
        </span>
      </div>
      <div v-if="incomeModel" class="asset-assumptions__row asset-assumptions__row--nested">
        <span class="asset-assumptions__label">
          <span class="app-body">{{ yieldLabel }}</span>
          <q-icon
            name="info_outline"
            class="asset-assumptions__info"
            tabindex="0"
            :aria-label="modelYieldHelp"
          >
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
              modelYieldHelp
            }}</q-tooltip>
          </q-icon>
        </span>
        <span class="asset-assumptions__value asset-assumptions__value--static">
          <span class="app-body asset-assumptions__detail-value"
            >{{ incomeYield.toFixed(1) }}%</span
          >
          <q-icon name="edit" class="invisible" aria-hidden="true" />
        </span>
      </div>
      <!-- A property valued by its model: its rent is income, never part of the return. -->
      <p v-else class="app-caption asset-assumptions__note">
        {{ t('whatIf.strategy.incomeYield.rentIsIncome') }}
      </p>
      <template v-if="incomeModel && taxable">
        <div class="asset-assumptions__row asset-assumptions__row--nested">
          <span class="asset-assumptions__label">
            <span class="app-body">{{ t(`whatIf.strategy.dividendTax.${type}`) }}</span>
            <q-icon
              name="info_outline"
              class="asset-assumptions__info"
              tabindex="0"
              :aria-label="taxHelp"
            >
              <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
                taxHelp
              }}</q-tooltip>
            </q-icon>
            <!-- A rate of the user's own goes back to the one of the portfolios (or the estimate). -->
            <q-btn
              v-if="taxSource === 'manual'"
              flat
              round
              dense
              size="sm"
              icon="link"
              :aria-label="linkedTaxLabel"
              @click="emit('update:tax', null)"
            >
              <q-tooltip>{{ linkedTaxLabel }}</q-tooltip>
            </q-btn>
          </span>
          <InlineValueEdit
            class="asset-assumptions__value"
            :value="tax"
            :label="`${label} · ${t(`whatIf.strategy.dividendTax.${type}`)}`"
            :aria-label="`${label} · ${t(`whatIf.strategy.dividendTax.${type}`)}`"
            :parse="parseDecimalPercent"
            :min="0"
            :max="MAX_DIVIDEND_TAX_PERCENT"
            :step="1"
            suffix="%"
            @save="emit('update:tax', $event)"
          >
            <span class="app-body asset-assumptions__detail-value">{{ tax.toFixed(1) }}%</span>
            <q-icon :name="taxSource === 'manual' ? 'edit' : 'link'" aria-hidden="true" />
          </InlineValueEdit>
        </div>
      </template>
    </template>
    <div class="asset-assumptions__row">
      <span class="asset-assumptions__label">
        <q-checkbox
          color="primary"
          :class="{ invisible: !showModelRow }"
          :model-value="!useModelReturn"
          :disable="!modelSelectable"
          :aria-label="t('whatIf.strategy.expectedAnnualReturn')"
          @update:model-value="selectSource(false)"
        />
        <span class="app-row-title">{{ t('whatIf.strategy.expectedAnnualReturn') }}</span>
      </span>
      <!-- Following the model's income, the scenario's own total is not in use. -->
      <span
        v-if="scenarioInactive"
        class="asset-assumptions__value asset-assumptions__value--static"
      >
        <strong class="app-row-value">—</strong>
        <q-icon name="edit" class="invisible" aria-hidden="true" />
      </span>
      <InlineValueEdit
        v-else
        class="asset-assumptions__value"
        :value="annualReturn"
        :label="`${label} · ${t('whatIf.strategy.expectedAnnualReturn')}`"
        :aria-label="`${label} · ${t('whatIf.strategy.expectedAnnualReturn')}`"
        :parse="parseDecimalPercent"
        :min="minReturn"
        :max="100"
        :step="0.1"
        suffix="%"
        @save="emit('update:annualReturn', $event)"
      >
        <strong class="app-row-value">{{ annualReturn.toFixed(1) }}%</strong>
        <q-icon name="edit" aria-hidden="true" />
      </InlineValueEdit>
    </div>
    <!-- Cash: the interest is taxed whichever return is chosen, so the tax is its own row. -->
    <template v-if="type === 'cash'">
      <div class="asset-assumptions__row">
        <span class="asset-assumptions__label">
          <span class="app-body">{{ t('whatIf.strategy.dividendTax.cash') }}</span>
          <q-icon
            name="info_outline"
            class="asset-assumptions__info"
            tabindex="0"
            :aria-label="t('whatIf.strategy.dividendTax.cashHelp')"
          >
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
              t('whatIf.strategy.dividendTax.cashHelp')
            }}</q-tooltip>
          </q-icon>
        </span>
        <InlineValueEdit
          class="asset-assumptions__value"
          :value="tax"
          :label="`${label} · ${t('whatIf.strategy.dividendTax.cash')}`"
          :aria-label="`${label} · ${t('whatIf.strategy.dividendTax.cash')}`"
          :parse="parseDecimalPercent"
          :min="0"
          :max="MAX_DIVIDEND_TAX_PERCENT"
          :step="1"
          suffix="%"
          @save="emit('update:tax', $event)"
        >
          <strong class="app-row-value">{{ tax.toFixed(1) }}%</strong>
          <q-icon name="edit" aria-hidden="true" />
        </InlineValueEdit>
      </div>
      <div v-if="tax > 0" class="asset-assumptions__row">
        <span class="app-body">{{ t('whatIf.strategy.dividendTax.cashNet') }}</span>
        <span class="asset-assumptions__value asset-assumptions__value--static">
          <strong class="app-row-value">{{ netYield.toFixed(1) }}%</strong>
          <q-icon name="edit" class="invisible" aria-hidden="true" />
        </span>
      </div>
    </template>
    <template v-if="volatility != null">
      <div class="asset-assumptions__row">
        <span class="app-body">{{ t('whatIf.strategy.monteCarlo.volatility.label') }}</span>
        <InlineValueEdit
          class="asset-assumptions__value"
          :value="volatility"
          :label="`${label} · ${t('whatIf.strategy.monteCarlo.volatility.label')}`"
          :aria-label="`${label} · ${t('whatIf.strategy.monteCarlo.volatility.label')}`"
          :parse="parseDecimalPercent"
          :min="0"
          :max="maxInvestmentVolatilityPercent"
          :step="0.5"
          suffix="%"
          @save="emit('update:volatility', $event)"
        >
          <strong class="app-row-value">{{ volatility.toFixed(1) }}%</strong>
          <q-icon name="edit" aria-hidden="true" />
        </InlineValueEdit>
      </div>
      <div>
        <q-btn
          flat
          dense
          no-caps
          color="primary"
          icon="restart_alt"
          :label="t('whatIf.strategy.restoreDefaults')"
          :disable="isDefault"
          @click="emit('restore-defaults')"
        />
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import {
  defaultInvestmentReturns,
  defaultInvestmentVolatilities,
  MAX_DIVIDEND_TAX_PERCENT,
  maxInvestmentVolatilityPercent,
} from '../../../functions/shared/plan/what-if.js'

const props = defineProps({
  type: { type: String, required: true },
  label: { type: String, required: true },
  annualReturn: { type: Number, required: true },
  // Without a volatility (Cash) the volatility rows are not shown.
  volatility: { type: Number, default: null },
  minReturn: { type: Number, default: -100 },
  // Capital appreciation and Investment Income Yield behind the total return (`annualReturn`); the
  // source of the yield is 'manual', 'model' (income linked in the model) or 'none'.
  appreciation: { type: Number, default: null },
  incomeYield: { type: Number, default: 0 },
  // What the type grows by once the tax on its income has left it: the appreciation plus the net yield.
  returnAfterTax: { type: Number, default: 0 },
  // The tax on that income (stock market and fixed income) and the yield left after it.
  taxable: { type: Boolean, default: false },
  tax: { type: Number, default: 0 },
  // Where the tax on the income comes from: the user's, the synced portfolios' or the estimate.
  taxSource: { type: String, default: 'default' },
  linkedTax: { type: Number, default: 0 },
  linkedTaxFromPortfolio: { type: Boolean, default: false },
  netYield: { type: Number, default: 0 },
  // Share of the yield the model counts as available income, and the return left for the position.
  availableShare: { type: Number, default: 0 },
  effective: { type: Number, default: 0 },
  // The return the financial model gives this type, `null` when none of its assets has one.
  modelReturn: { type: Number, default: null },
  useModelReturn: { type: Boolean, default: false },
  // 'valuation': the model values the type and gives its whole return (real estate). 'income': the
  // model gives the income it pays (the yield) and the appreciation is the user's (stock, fixed income).
  modelSource: { type: String, default: 'valuation' },
  modelIncomeAvailable: { type: Boolean, default: true },
  hasAssets: { type: Boolean, default: true },
})

const emit = defineEmits([
  'update:annualReturn',
  'update:appreciation',
  'update:tax',
  'reset-yield',
  'update:volatility',
  'update:useModelReturn',
  'restore-defaults',
])
const { t } = useI18n()
// The yield of an income type is what the model records for it, grossed up with the tax.
const modelYieldHelp = computed(() => t('whatIf.strategy.incomeYield.linkedHelp'))
const incomeModel = computed(() => props.modelSource === 'income')
// With a tax on the income, the yield the total return splits on is the gross one.
const yieldName = computed(() => t(`whatIf.strategy.incomeYield.${props.type}`))
const yieldLabel = computed(() =>
  props.taxable
    ? t('whatIf.strategy.dividendTax.gross', { name: yieldName.value })
    : yieldName.value,
)
// Where the rate comes from, and where the link button takes a rate of the user's own back to.
const linkedTaxKind = computed(() => (props.linkedTaxFromPortfolio ? 'portfolio' : 'default'))
const taxHelp = computed(() => {
  const key = props.taxSource === 'manual' ? `manual.${linkedTaxKind.value}` : linkedTaxKind.value
  return t(`whatIf.strategy.dividendTax.source.${key}`, { rate: props.linkedTax.toFixed(1) })
})
const linkedTaxLabel = computed(() =>
  t(`whatIf.strategy.dividendTax.useLinked.${linkedTaxKind.value}`, {
    rate: props.linkedTax.toFixed(1),
  }),
)
const modelSelectable = computed(() =>
  incomeModel.value ? props.modelIncomeAvailable : props.modelReturn != null,
)
// With no model and no asset of the type, the model row would only say that it is unavailable.
const showModelRow = computed(() => props.hasAssets || modelSelectable.value)
// Only the source in use shows its detail rows. Following the model's income, the scenario's own
// total is not in use either.
const scenarioInactive = computed(() => incomeModel.value && props.useModelReturn)
const modelTotalText = computed(() => {
  if (incomeModel.value) return props.useModelReturn ? `${props.returnAfterTax.toFixed(1)}%` : '—'
  return props.modelReturn == null ? '—' : `${props.modelReturn.toFixed(1)}%`
})
// The defaults of an income type follow the scenario; real estate follows its model.
const isDefault = computed(
  () =>
    props.annualReturn === defaultInvestmentReturns[props.type] &&
    props.taxSource !== 'manual' &&
    props.volatility === defaultInvestmentVolatilities[props.type] &&
    (incomeModel.value ? !props.useModelReturn : props.modelReturn == null || props.useModelReturn),
)
const modelHelp = computed(() => {
  if (incomeModel.value) {
    return t(
      props.modelIncomeAvailable
        ? 'whatIf.strategy.modelReturn.incomeHelp'
        : 'whatIf.strategy.modelReturn.noIncome',
    )
  }
  return props.modelReturn == null
    ? t('whatIf.strategy.modelReturn.none')
    : t(`whatIf.strategy.modelReturn.help.${props.type}`)
})

// The two sources are exclusive: choosing the one in use changes nothing.
function selectSource(useModel) {
  if (useModel !== props.useModelReturn) emit('update:useModelReturn', useModel)
}

// The settings helpers clamp to each field's range; only non-numeric input is rejected here.
function parseDecimalPercent(raw) {
  return raw === '' || raw === null || !Number.isFinite(Number(raw)) ? null : Number(raw)
}
</script>

<style scoped>
/* Indented under the row's text column, with the quiet left rule of nested Strategy rows. */
.asset-assumptions {
  display: grid;
  gap: var(--space-2);
  margin: 0 0 var(--space-3) var(--space-5);
  padding-left: var(--space-4);
  border-left: 1px solid var(--color-line);
}

.asset-assumptions p {
  margin: 0;
}

.asset-assumptions__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: 2.75rem;
}

.asset-assumptions__value {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 2.75rem;
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-button);
  cursor: pointer;
}

.asset-assumptions__label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

.asset-assumptions__info {
  color: var(--color-copy);
  cursor: help;
}

.asset-assumptions__detail-value {
  /* A level below the total return: regular weight, quieter colour. */
  font-weight: 400;
  color: var(--color-copy);
}

.asset-assumptions__note {
  /* Under the text of the option above, like its nested rows. */
  padding-left: 2.75rem;
}

.asset-assumptions__row--nested {
  /* Under the text of the option above, past its checkbox. */
  padding-left: 2.75rem;
  min-height: 2.25rem;
}

.asset-assumptions__value-group {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}

.asset-assumptions__value--static {
  cursor: default;
}

.asset-assumptions__value:not(.asset-assumptions__value--static):hover,
.asset-assumptions__value:focus-visible {
  background: var(--color-surface-soft);
  color: var(--color-primary);
}

.asset-assumptions__value:focus-visible {
  outline: 2px solid var(--color-primary-focus);
  outline-offset: 1px;
}
</style>
