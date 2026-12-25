<template>
  <div class="asset-assumptions">
    <div class="asset-assumptions__row">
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
      <div
        v-if="modelYield != null || incomeModel"
        class="asset-assumptions__row asset-assumptions__row--nested"
      >
        <span class="asset-assumptions__label">
          <span class="app-body">{{ t(`whatIf.strategy.incomeYield.${type}`) }}</span>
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
            >{{ (modelYield ?? 0).toFixed(1) }}%</span
          >
          <q-icon name="edit" class="invisible" aria-hidden="true" />
        </span>
      </div>
    </template>
    <div class="asset-assumptions__row">
      <span class="asset-assumptions__label">
        <q-checkbox
          color="primary"
          :model-value="!useModelReturn"
          :disable="!modelSelectable"
          :aria-label="t('whatIf.strategy.expectedAnnualReturn')"
          @update:model-value="selectSource(false)"
        />
        <span class="app-row-title">{{ t('whatIf.strategy.expectedAnnualReturn') }}</span>
      </span>
      <!-- An investment type edits its appreciation and yield below: the total is their sum. -->
      <span
        v-if="appreciation != null"
        class="asset-assumptions__value asset-assumptions__value--static"
      >
        <strong class="app-row-value">{{
          scenarioInactive ? '—' : `${annualReturn.toFixed(1)}%`
        }}</strong>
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
    <template v-if="appreciation != null && !useModelReturn">
      <div class="asset-assumptions__row asset-assumptions__row--nested">
        <span class="app-body">{{ t('whatIf.strategy.capitalAppreciation') }}</span>
        <InlineValueEdit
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
      </div>
      <div class="asset-assumptions__row asset-assumptions__row--nested">
        <span class="asset-assumptions__label">
          <span class="app-body">{{ t(`whatIf.strategy.incomeYield.${type}`) }}</span>
          <q-icon
            name="info_outline"
            class="asset-assumptions__info"
            tabindex="0"
            :aria-label="t('whatIf.strategy.incomeYield.help')"
          >
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
              t('whatIf.strategy.incomeYield.help')
            }}</q-tooltip>
          </q-icon>
          <small class="app-caption">{{ t(`whatIf.strategy.incomeYield.${yieldSource}`) }}</small>
        </span>
        <span class="asset-assumptions__value-group">
          <q-btn
            v-if="yieldSource === 'manual'"
            flat
            round
            dense
            size="sm"
            icon="link"
            :aria-label="t('whatIf.strategy.incomeYield.useModel')"
            @click="emit('reset-yield')"
          >
            <q-tooltip>{{ t('whatIf.strategy.incomeYield.useModel') }}</q-tooltip>
          </q-btn>
          <InlineValueEdit
            class="asset-assumptions__value"
            :value="incomeYield"
            :label="`${label} · ${t(`whatIf.strategy.incomeYield.${type}`)}`"
            :aria-label="`${label} · ${t(`whatIf.strategy.incomeYield.${type}`)}`"
            :parse="parseDecimalPercent"
            :min="0"
            :max="100"
            :step="0.1"
            suffix="%"
            @save="emit('update:yield', $event)"
          >
            <span class="app-body asset-assumptions__detail-value"
              >{{ incomeYield.toFixed(1) }}%</span
            >
            <q-icon name="edit" aria-hidden="true" />
          </InlineValueEdit>
        </span>
      </div>
    </template>
    <template v-if="appreciation != null">
      <p v-if="availableShare > 0" class="app-caption">
        {{ t('whatIf.strategy.effectiveReturn') }}: <strong>{{ effective.toFixed(1) }}%</strong> ·
        {{
          t('whatIf.strategy.effectiveReturnHelp', {
            share: `${Math.round(availableShare * 100)}%`,
          })
        }}
      </p>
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
  yieldSource: { type: String, default: 'none' },
  // Share of the yield the model counts as available income, and the return left for the position.
  availableShare: { type: Number, default: 0 },
  effective: { type: Number, default: 0 },
  // The return the financial model gives this type, `null` when none of its assets has one.
  modelReturn: { type: Number, default: null },
  // The yield the financial model's properties pay in rent (they are valued by their own model).
  modelYield: { type: Number, default: null },
  useModelReturn: { type: Boolean, default: false },
  // 'valuation': the model values the type and gives its whole return (real estate). 'income': the
  // model gives the income it pays (the yield) and the appreciation is the user's (stock, fixed income).
  modelSource: { type: String, default: 'valuation' },
})

const emit = defineEmits([
  'update:annualReturn',
  'update:appreciation',
  'update:yield',
  'reset-yield',
  'update:volatility',
  'update:useModelReturn',
  'restore-defaults',
])
const { t } = useI18n()
// A property that follows its model is valued by it, so its rent is only income; for the rest, the
// income linked in the model is the yield.
const modelYieldHelp = computed(() =>
  t(
    props.modelReturn != null
      ? 'whatIf.strategy.incomeYield.modelHelp'
      : 'whatIf.strategy.incomeYield.linkedHelp',
  ),
)
const incomeModel = computed(() => props.modelSource === 'income')
const modelSelectable = computed(() => incomeModel.value || props.modelReturn != null)
// Only the source in use shows its detail rows. Following the model's income, the scenario's own
// total is not in use either.
const scenarioInactive = computed(() => incomeModel.value && props.useModelReturn)
const modelTotalText = computed(() => {
  if (incomeModel.value) return props.useModelReturn ? `${props.annualReturn.toFixed(1)}%` : '—'
  return props.modelReturn == null ? '—' : `${props.modelReturn.toFixed(1)}%`
})
// The defaults of an income type follow the scenario; real estate follows its model.
const isDefault = computed(
  () =>
    props.annualReturn === defaultInvestmentReturns[props.type] &&
    props.yieldSource !== 'manual' &&
    props.volatility === defaultInvestmentVolatilities[props.type] &&
    (incomeModel.value ? !props.useModelReturn : props.modelReturn == null || props.useModelReturn),
)
const modelHelp = computed(() => {
  if (incomeModel.value) return t('whatIf.strategy.modelReturn.incomeHelp')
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
