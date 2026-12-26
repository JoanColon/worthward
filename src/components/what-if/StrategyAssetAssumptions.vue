<template>
  <div class="asset-assumptions">
    <template v-if="modeledProperties > 0">
      <q-toggle
        :model-value="followsPropertyModels"
        color="primary"
        :label="t('whatIf.strategy.assetReturns.followPropertyModels')"
        @update:model-value="emit('update:followsPropertyModels', $event)"
      />
      <p class="app-caption">
        {{
          t(
            `whatIf.strategy.assetReturns.${followsPropertyModels ? 'propertyModelsHelp' : 'propertyScenarioHelp'}`,
          )
        }}
      </p>
    </template>
    <div v-for="row in rows" :key="row.id" class="asset-assumptions__row">
      <span class="asset-assumptions__label">
        <span :class="row.total ? 'app-row-title' : 'app-body'">
          {{ row.label }}
          <q-icon
            v-if="row.help"
            name="info_outline"
            class="asset-assumptions__info"
            tabindex="0"
            :aria-label="row.help"
          >
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
              row.help
            }}</q-tooltip>
          </q-icon>
        </span>
        <small v-if="row.source" class="app-caption">{{
          t(`whatIf.strategy.assetReturns.source.${row.source}`)
        }}</small>
      </span>
      <span class="asset-assumptions__actions">
        <q-btn
          v-if="row.source === 'user'"
          flat
          round
          dense
          size="sm"
          icon="restart_alt"
          :aria-label="`${row.label} · ${t('whatIf.strategy.assetReturns.restoreValue')}`"
          @click="emit('update', { [row.field]: null })"
        >
          <q-tooltip>{{ t('whatIf.strategy.assetReturns.restoreValue') }}</q-tooltip>
        </q-btn>
        <InlineValueEdit
          v-if="row.save"
          class="asset-assumptions__value"
          :value="rounded(row.value)"
          :label="`${label} · ${row.label}`"
          :parse="percentInRange(row.range)"
          :invalid-message="
            t('whatIf.strategy.percentRange', { min: row.range[0], max: row.range[1] })
          "
          :min="row.range[0]"
          :max="row.range[1]"
          :step="0.1"
          suffix="%"
          @save="row.save"
        >
          <strong class="app-row-value">{{ formatPercentage(row.value, 2) }}</strong>
          <q-icon name="edit" aria-hidden="true" />
        </InlineValueEdit>
        <span v-else class="asset-assumptions__value asset-assumptions__value--static">
          <strong class="app-row-value">{{ formatPercentage(row.value, 2) }}</strong>
          <q-icon name="edit" class="invisible" aria-hidden="true" />
        </span>
      </span>
    </div>
    <p v-if="type === 'realEstate'" class="app-caption">
      {{ t('whatIf.strategy.assetReturns.rentIsIncome') }}
    </p>
    <div>
      <q-btn
        v-if="!assumptions.grossKnown"
        flat
        dense
        no-caps
        color="primary"
        icon="add"
        :label="t('whatIf.strategy.assetReturns.configureGross')"
        @click="emit('update', initialGrossYield(assumptions))"
      />
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        icon="restart_alt"
        :label="t('whatIf.strategy.restoreDefaults')"
        :disable="isDefault"
        @click="emit('restore')"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import { initialGrossYield, percentInRange } from '@/domain/financial/strategy-settings'
import { formatPercentage } from '@/utils/formatters'
import {
  defaultInvestmentVolatilities,
  maxInvestmentVolatilityPercent,
  STRATEGY_ASSUMPTION_RANGES,
  strategyClassPaysIncome,
} from '../../../functions/shared/plan/what-if.js'

const props = defineProps({
  // An investment type or 'cash'.
  type: { type: String, required: true },
  label: { type: String, required: true },
  // The resolved assumptions of the type (`resolveStrategyAssumptions`).
  assumptions: { type: Object, required: true },
  // Without a volatility (Cash) its row is not shown.
  volatility: { type: Number, default: null },
  // Real estate: properties with a valuation model, and whether the scenario follows it.
  modeledProperties: { type: Number, default: 0 },
  followsPropertyModels: { type: Boolean, default: true },
})
// `update` carries `{ field: value }`; a `null` value goes back to the model or the estimate.
const emit = defineEmits(['update', 'update:volatility', 'update:followsPropertyModels', 'restore'])
const { t } = useI18n()

const editable = (id, field, { value, source }, help) => ({
  id,
  field,
  value,
  source,
  help: help && t(`whatIf.strategy.assetReturns.help.${help}`),
  label: t(`whatIf.strategy.assetReturns.${id}`),
  range: STRATEGY_ASSUMPTION_RANGES[field],
  save: (next) => emit('update', { [field]: next }),
})
const derived = (id, value, options = {}) => ({
  id,
  value,
  ...options,
  label: t(`whatIf.strategy.assetReturns.${id}`),
})

// The gross yield and its tax are shown only when the gross is known or the user sets it.
// Only the fields that apply: some types pay no investment income, and Cash only loses value when an
// account or the user says so.
const rows = computed(() => {
  const { assumptions, type } = props
  const paysIncome = strategyClassPaysIncome(type)
  return [
    ...(type === 'cash' && !assumptions.appreciation.value
      ? []
      : [
          editable(
            'appreciation',
            'appreciationPercent',
            assumptions.appreciation,
            assumptions.grossKnown || type === 'cash' ? 'appreciation' : 'appreciationNetIncome',
          ),
        ]),
    ...(paysIncome
      ? [
          ...(assumptions.grossKnown
            ? [
                editable('grossYield', 'grossYieldPercent', assumptions.grossYield, 'grossYield'),
                editable('incomeTax', 'incomeTaxPercent', assumptions.incomeTax, 'incomeTax'),
                derived('netYield', assumptions.netYieldPercent),
              ]
            : [
                derived('netYield', assumptions.netYieldPercent, {
                  source: assumptions.grossYield.source,
                }),
              ]),
          editable('reinvestment', 'reinvestmentPercent', assumptions.reinvestment, 'reinvestment'),
          derived('netTotal', assumptions.netTotalPercent, { total: true }),
        ]
      : []),
    ...(props.volatility == null
      ? []
      : [
          {
            id: 'volatility',
            value: props.volatility,
            label: t('whatIf.strategy.monteCarlo.volatility.label'),
            range: [0, maxInvestmentVolatilityPercent],
            save: (next) => emit('update:volatility', next),
          },
        ]),
  ]
})
const isDefault = computed(
  () =>
    rows.value.every(({ source }) => source !== 'user') &&
    (props.volatility == null || props.volatility === defaultInvestmentVolatilities[props.type]),
)
// A value of the model can have many decimals; the editor starts from what the row shows.
const rounded = (value) => Math.round(value * 100) / 100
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

.asset-assumptions__label {
  display: grid;
  min-width: 0;
}

.asset-assumptions__actions {
  display: inline-flex;
  align-items: center;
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
