<template>
  <div class="asset-assumptions">
    <div class="asset-assumptions__row">
      <span class="app-body">{{ t('whatIf.strategy.expectedAnnualReturn') }}</span>
      <InlineValueEdit
        class="asset-assumptions__value"
        :value="annualReturn"
        :label="`${label} · ${t('whatIf.strategy.expectedAnnualReturn')}`"
        :aria-label="`${label} · ${t('whatIf.strategy.expectedAnnualReturn')}`"
        :parse="parseDecimalPercent"
        :min="0"
        :max="100"
        :step="0.1"
        suffix="%"
        @save="emit('update:annualReturn', $event)"
      >
        <strong class="app-row-value">{{ annualReturn.toFixed(1) }}%</strong>
        <q-icon name="edit" aria-hidden="true" />
      </InlineValueEdit>
    </div>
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
    <p class="app-caption">{{ t('whatIf.strategy.monteCarlo.volatility.description') }}</p>
    <div>
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        icon="restart_alt"
        :label="t('whatIf.strategy.monteCarlo.volatility.restore', { value: defaultVolatility })"
        :disable="volatility === defaultVolatility"
        @click="emit('update:volatility', defaultVolatility)"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import {
  defaultInvestmentVolatilities,
  maxInvestmentVolatilityPercent,
} from '../../../functions/shared/plan/what-if.js'

const props = defineProps({
  type: { type: String, required: true },
  label: { type: String, required: true },
  annualReturn: { type: Number, required: true },
  volatility: { type: Number, required: true },
})

const emit = defineEmits(['update:annualReturn', 'update:volatility'])
const { t } = useI18n()
const defaultVolatility = computed(() => defaultInvestmentVolatilities[props.type])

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

.asset-assumptions__value:hover,
.asset-assumptions__value:focus-visible {
  background: var(--color-surface-soft);
  color: var(--color-primary);
}

.asset-assumptions__value:focus-visible {
  outline: 2px solid var(--color-primary-focus);
  outline-offset: 1px;
}
</style>
