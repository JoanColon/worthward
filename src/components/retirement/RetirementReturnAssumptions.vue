<template>
  <section>
    <div class="mix-list sheet-mix-list">
      <AssetReturnItem
        v-for="asset in assets"
        :key="asset.type"
        group="retirement-asset-assumptions"
        :type="asset.type"
        :label="asset.label"
        :caption="formatCurrency(asset.value)"
        :value="percent(asset.netPercent)"
      >
        <AssumptionRow
          v-for="row in asset.rows"
          :key="row.id"
          :context="asset.label"
          suffix="%"
          :label="row.label"
          :help="row.help"
          :note="row.note"
          :total="row.total"
          :value="row.value"
          :display="percent(row.value)"
          :parse="row.parse"
          :min="row.min"
          :max="row.max"
          :linked="row.linked"
          :restorable="row.linked === false"
          :restore-label="row.restoreLabel"
          @save="row.save($event)"
          @restore="row.restore()"
        />
      </AssetReturnItem>
    </div>
    <AssumptionRow
      class="return-assumptions__inflation"
      suffix="%"
      :label="t('retirement.financial.inflation')"
      :help="t('retirement.financial.inflationHelp')"
      :value="plan.effective.inflationPercent"
      :display="percent(plan.effective.inflationPercent)"
      :parse="percentInRange(SCALAR_RANGE)"
      :min="SCALAR_RANGE[0]"
      :max="SCALAR_RANGE[1]"
      :linked="plan.linked.inflation"
      :restorable="!plan.linked.inflation"
      :restore-label="scenarioValue(plan.reference.inflationPercent)"
      @save="emit('update', { inflationPercent: $event })"
      @restore="emit('reset-field', 'inflationPercent')"
    />
    <q-btn
      flat
      dense
      no-caps
      color="primary"
      icon-right="open_in_new"
      :label="t('retirement.editInStrategy')"
      :to="strategyRoute"
    />
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AssetReturnItem from '@/components/financial/AssetReturnItem.vue'
import AssumptionRow from '@/components/financial/AssumptionRow.vue'
import { percentInRange } from '@/domain/financial/strategy-settings'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  strategyRoute: { type: Object, required: true },
})
const emit = defineEmits(['update', 'reset-field', 'set-class'])
const { t } = useI18n()

const SCALAR_RANGE = [-10, 30]
const YIELD_RANGE = [0, 100]
const GROWTH_RANGE = [-50, 100]
const TOTAL_RETURN_RANGE = [-50, 100]

const percent = (value) => `${Number(value).toFixed(1)}%`
const text = (key, params) => t(`retirement.financial.${key}`, params)
const scenarioValue = (value) => `${t('retirement.useScenario')} · ${percent(value)}`
const source = (linked) => text(linked ? 'fromScenario' : 'ownValue')

/** An assumption of a class: linked to its source, or the user's own value. */
function editable(asset, id, field, { value, linked, range, ...rest }) {
  return {
    id,
    label: text(id),
    note: source(linked),
    value,
    linked,
    min: range[0],
    max: range[1],
    parse: percentInRange(range),
    save: (next) => emit('set-class', field, asset.type, next),
    restore: () => emit('set-class', field, asset.type, null),
    ...rest,
  }
}

function classRows(asset) {
  const {
    type,
    linked,
    reference,
    grossKnown,
    taxPercent,
    capitalAppreciationPercent,
    dividendYieldPercent,
    netDividendYieldPercent,
    dividendGrowthPercent,
    totalReturnPercent,
    finalDividendYieldPercent,
  } = asset
  // The appreciation is what the total return leaves after the yield: editing it sets the total.
  const appreciationRange = TOTAL_RETURN_RANGE.map((limit) => limit - dividendYieldPercent)
  const taxed = taxPercent > 0
  // Only shares grow their dividend: the income of the other classes (interest, coupons) does not.
  const growsDividend = type === 'stockMarket' && dividendYieldPercent > 0
  // The yield only moves from its starting point when the dividend grows apart from the capital.
  const yieldMoves =
    finalDividendYieldPercent != null &&
    Math.abs(dividendGrowthPercent - capitalAppreciationPercent) > 0.05
  return [
    editable(asset, 'appreciation', 'returnPercent', {
      help: text('appreciationHelp'),
      value: capitalAppreciationPercent,
      linked: linked.totalReturn,
      range: appreciationRange,
      restoreLabel: scenarioValue(reference.totalReturnPercent - dividendYieldPercent),
      save: (next) => emit('set-class', 'returnPercent', type, next + dividendYieldPercent),
    }),
    editable(asset, grossKnown ? 'grossYield' : 'netYield', 'dividendYieldPercent', {
      help: text('dividendYieldHelp'),
      value: dividendYieldPercent,
      linked: linked.dividendYield,
      range: YIELD_RANGE,
      restoreLabel: scenarioValue(reference.dividendYieldPercent ?? 0),
    }),
    ...(taxed
      ? [
          {
            id: 'incomeTax',
            label: text('incomeTax'),
            help: text('incomeTaxHelp'),
            note: text('fromScenario'),
            value: taxPercent,
          },
          { id: 'netYield', label: text('netYield'), value: netDividendYieldPercent },
        ]
      : []),
    ...(growsDividend
      ? [
          editable(asset, 'dividendGrowth', 'dividendGrowthPercent', {
            help: text('dividendGrowthHelp'),
            value: dividendGrowthPercent,
            linked: linked.dividendGrowth,
            range: GROWTH_RANGE,
            restoreLabel: `${text('useAppreciation')} · ${percent(reference.dividendGrowthPercent)}`,
            note: [
              text(linked.dividendGrowth ? 'followsAppreciation' : 'ownValue'),
              ...(yieldMoves
                ? [text('finalYield', { value: percent(finalDividendYieldPercent) })]
                : []),
            ].join(' · '),
          }),
        ]
      : []),
    ...(taxed
      ? [{ id: 'totalReturn', label: text('totalReturnBeforeTax'), value: totalReturnPercent }]
      : []),
    { id: 'netTotal', label: text('netTotalReturn'), value: netReturn(asset), total: true },
  ]
}
const netReturn = ({ capitalAppreciationPercent, netDividendYieldPercent }) =>
  capitalAppreciationPercent + netDividendYieldPercent

// Only what is held at retirement: a class without a balance has nothing to assume a return for.
const assets = computed(() => {
  const { classes, effective, linked, reference } = props.plan
  return [
    ...classes
      .filter(({ value }) => value > 0)
      .map((asset) => ({
        type: asset.type,
        label: t(`retirement.financial.classes.${asset.type}`),
        value: asset.value,
        netPercent: netReturn(asset),
        rows: classRows(asset),
      })),
    {
      type: 'cash',
      label: t('whatIf.cash.title'),
      value: effective.cash,
      netPercent: effective.cashReturnPercent,
      rows: [
        {
          id: 'cashReturn',
          label: text('cashReturn'),
          help: text('cashReturnHelp'),
          note: source(linked.cashReturn),
          value: effective.cashReturnPercent,
          linked: linked.cashReturn,
          restoreLabel: scenarioValue(reference.cashReturnPercent),
          min: SCALAR_RANGE[0],
          max: SCALAR_RANGE[1],
          parse: percentInRange(SCALAR_RANGE),
          save: (next) => emit('update', { cashReturnPercent: next }),
          restore: () => emit('reset-field', 'cashReturnPercent'),
        },
      ],
    },
  ]
})
</script>

<style scoped>
.return-assumptions__inflation {
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-line);
}
</style>
