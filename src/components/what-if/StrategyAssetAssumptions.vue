<template>
  <div class="asset-assumptions">
    <div class="asset-assumptions__row">
      <span class="asset-assumptions__label">
        <q-checkbox
          color="primary"
          :model-value="useModelReturn"
          :disable="modelReturn == null"
          :aria-label="t('whatIf.strategy.modelReturn.label')"
          @update:model-value="selectSource(true)"
        />
        <span class="app-body">{{ t('whatIf.strategy.modelReturn.label') }}</span>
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
        <strong class="app-row-value">{{
          modelReturn == null ? '—' : `${modelReturn.toFixed(1)}%`
        }}</strong>
        <q-icon name="edit" class="invisible" aria-hidden="true" />
      </span>
    </div>
    <div class="asset-assumptions__row">
      <span class="asset-assumptions__label">
        <q-checkbox
          color="primary"
          :model-value="!useModelReturn"
          :disable="modelReturn == null"
          :aria-label="t('whatIf.strategy.expectedAnnualReturn')"
          @update:model-value="selectSource(false)"
        />
        <span class="app-body">{{ t('whatIf.strategy.expectedAnnualReturn') }}</span>
      </span>
      <InlineValueEdit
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
  minReturn: { type: Number, default: 0 },
  // The return the financial model gives this type, `null` when none of its assets has one.
  modelReturn: { type: Number, default: null },
  useModelReturn: { type: Boolean, default: false },
})

const emit = defineEmits([
  'update:annualReturn',
  'update:volatility',
  'update:useModelReturn',
  'restore-defaults',
])
const { t } = useI18n()
const isDefault = computed(
  () =>
    props.annualReturn === defaultInvestmentReturns[props.type] &&
    props.volatility === defaultInvestmentVolatilities[props.type] &&
    (props.modelReturn == null || props.useModelReturn),
)
const modelHelp = computed(() =>
  props.modelReturn == null
    ? t('whatIf.strategy.modelReturn.none')
    : t(`whatIf.strategy.modelReturn.help.${props.type}`),
)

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
