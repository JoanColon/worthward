<template>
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
  <AssumptionRow
    v-for="row in rows"
    :key="row.id"
    :label="row.label"
    :context="label"
    :help="row.help"
    :note="row.source && t(`whatIf.strategy.assetReturns.source.${row.source}`)"
    :total="row.total"
    :value="row.value"
    :display="formatPercentage(row.value, 2)"
    :parse="row.save && percentInRange(row.range)"
    :invalid-message="
      row.range && t('whatIf.strategy.percentRange', { min: row.range[0], max: row.range[1] })
    "
    :min="row.range?.[0]"
    :max="row.range?.[1]"
    suffix="%"
    :restorable="row.source === 'user'"
    :restore-label="t('whatIf.strategy.assetReturns.restoreValue')"
    @save="row.save($event)"
    @restore="emit('update', { [row.field]: null })"
  />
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
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AssumptionRow from '@/components/financial/AssumptionRow.vue'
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
</script>
