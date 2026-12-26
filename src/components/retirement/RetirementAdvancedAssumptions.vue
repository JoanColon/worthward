<template>
  <div class="advanced-assumptions">
    <RetirementAssumptionSection
      :title="t('retirement.allocation.title')"
      :caption="allocationSummary"
      :default-opened="allocationOpened"
    >
      <RetirementPortfolioAllocation
        :plan="plan"
        @update="emit('update', $event)"
        @reset-field="emit('reset-field', $event)"
      />
    </RetirementAssumptionSection>

    <RetirementAssumptionSection
      :title="t('retirement.financial.withdrawalTitle')"
      :caption="withdrawalSummary"
    >
      <div>
        <AssumptionRow
          :label="t('retirement.targetRate.label')"
          :help="t('retirement.targetRate.help')"
          :note="targetRate === 0 ? t('retirement.targetRate.zero') : ''"
          :display="formatPercentage(targetRate, 2)"
          :restorable="targetRate !== defaults.targetWithdrawalRatePercent"
          :restore-label="t('retirement.targetRate.useDefault')"
          @restore="emit('reset-field', 'targetWithdrawalRatePercent')"
        />
        <q-slider
          class="advanced-assumptions__slider"
          :model-value="targetRate"
          :min="rateRange.min"
          :max="rateRange.max"
          :step="rateRange.step"
          color="primary"
          :aria-label="t('retirement.targetRate.label')"
          @update:model-value="emit('update', { targetWithdrawalRatePercent: $event })"
        />
      </div>
      <div class="advanced-assumptions__surplus">
        <span class="app-body">
          {{ t('retirement.surplus.title') }}
          <q-icon name="info_outline" tabindex="0" :aria-label="t('retirement.surplus.help')">
            <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">
              {{ t('retirement.surplus.help') }}
            </q-tooltip>
          </q-icon>
        </span>
        <AppPeriodSwitch
          variant="compact"
          :model-value="state.surplusDestination"
          :options="surplusOptions"
          :aria-label="t('retirement.surplus.title')"
          @update:model-value="emit('update', { surplusDestination: $event })"
        />
      </div>
    </RetirementAssumptionSection>

    <RetirementAssumptionSection :title="t('retirement.financial.taxTitle')" :caption="taxSummary">
      <div>
        <AssumptionRow
          v-for="row in taxRows"
          :key="row.field"
          suffix="%"
          :label="row.label"
          :help="row.help"
          :value="row.value"
          :display="percent(row.value)"
          :parse="percentInRange(row.range)"
          :min="row.range[0]"
          :max="row.range[1]"
          :linked="row.linked"
          :restorable="!row.linked"
          :restore-label="`${row.restoreLabel} · ${percent(row.reference)}`"
          @save="emit('update', { [row.field]: $event })"
          @restore="emit('reset-field', row.field)"
        />
      </div>
    </RetirementAssumptionSection>

    <RetirementAssumptionSection
      v-if="heldClasses.length"
      :title="t('retirement.financial.costBasisTitle')"
      :caption="t('retirement.financial.costBasisCaption')"
    >
      <p class="app-caption">
        {{ t('retirement.financial.costBasisHelp') }}
        <template v-if="plan.allocation.changed">
          {{ t('retirement.allocation.costBasisNote') }}
        </template>
      </p>
      <div v-for="row in heldClasses" :key="row.type" class="advanced-assumptions__basis">
        <AssumptionRow
          :label="t('retirement.financial.costBasis', { asset: classLabel(row.type) })"
          :prefix="currencySymbol"
          :step="1"
          :min="0"
          :value="row.original.costBasis"
          :display="formatCurrency(row.original.costBasis)"
          :parse="basisParser(row)"
          :linked="row.gainLinked"
          @save="emit('set-class', 'gainPercent', row.type, $event)"
        />
        <AssumptionRow
          :label="t(`retirement.financial.${row.gainLinked ? 'estimatedGain' : 'gain'}`)"
          :context="classLabel(row.type)"
          suffix="%"
          :step="1"
          :min="GAIN_RANGE[0]"
          :max="GAIN_RANGE[1]"
          :value="row.gainPercent"
          :display="percent(row.gainPercent)"
          :parse="percentInRange(GAIN_RANGE)"
          :linked="row.gainLinked"
          :restorable="!row.gainLinked"
          :restore-label="`${t('retirement.financial.useProjectionBasis')} · ${percent(row.referenceGainPercent)}`"
          @save="emit('set-class', 'gainPercent', row.type, $event)"
          @restore="emit('set-class', 'gainPercent', row.type, null)"
        />
      </div>
    </RetirementAssumptionSection>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import AssumptionRow from '@/components/financial/AssumptionRow.vue'
import RetirementAssumptionSection from '@/components/retirement/RetirementAssumptionSection.vue'
import RetirementPortfolioAllocation from '@/components/retirement/RetirementPortfolioAllocation.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import {
  DEFAULT_RETIREMENT_STATE,
  TARGET_WITHDRAWAL_RATE_RANGE,
} from '@/domain/financial/retirement-plan'
import { percentInRange } from '@/domain/financial/strategy-settings'
import { currencySymbol, formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  state: { type: Object, required: true },
  // Starts with the portfolio allocation open; every section is closed otherwise.
  allocationOpened: Boolean,
})
const emit = defineEmits(['update', 'reset-field', 'set-class'])
const { t } = useI18n()

const GAIN_RANGE = [-200, 100]
const defaults = DEFAULT_RETIREMENT_STATE
const rateRange = TARGET_WITHDRAWAL_RATE_RANGE
const targetRate = computed(() => props.state.targetWithdrawalRatePercent)
const surplusOptions = computed(() =>
  ['cash', 'portfolio'].map((value) => ({ value, label: t(`retirement.surplus.${value}`) })),
)
const percent = (value) => `${Number(value).toFixed(1)}%`
const classLabel = (type) => t(`retirement.financial.classes.${type}`)

const taxRows = computed(() => {
  const { taxes } = props.plan
  return [
    {
      field: 'capitalGainsTaxPercent',
      label: t('retirement.financial.tax'),
      help: t('retirement.financial.taxHelp'),
      value: taxes.capitalGainsTaxPercent,
      linked: taxes.capitalGainsTaxPercent === defaults.capitalGainsTaxPercent,
      reference: defaults.capitalGainsTaxPercent,
      range: [0, 100],
      restoreLabel: t('retirement.financial.useDefaultTax'),
    },
    {
      field: 'currentGainPercent',
      label: t('retirement.financial.currentGain'),
      help: t('retirement.financial.currentGainHelp'),
      value: taxes.currentGainPercent,
      linked: taxes.currentGainLinked,
      reference: taxes.estimatedGainPercent,
      range: GAIN_RANGE,
      restoreLabel: t('retirement.financial.useEstimate'),
    },
  ]
})

// What each section holds, to read it without opening it.
const allocationSummary = computed(() =>
  t(`retirement.allocation.modes.${props.plan.allocation.mode}`),
)
const withdrawalSummary = computed(() =>
  t('retirement.financial.withdrawalSummary', {
    rate: formatPercentage(targetRate.value, 2),
    destination: t(`retirement.surplus.${props.state.surplusDestination}`),
  }),
)
const taxSummary = computed(() =>
  t('retirement.financial.taxSummary', {
    tax: percent(props.plan.taxes.capitalGainsTaxPercent),
    gain: percent(props.plan.taxes.currentGainPercent),
  }),
)

// Those of the projected portfolio: what the initial redistribution buys enters at its cost.
const heldClasses = computed(() => props.plan.classes.filter(({ original }) => original.value > 0))
const parseGain = percentInRange(GAIN_RANGE)
// Editing the cost basis sets the gain of the class: both stay in sync.
const basisParser = (row) => (raw) => {
  const basis = percentInRange([0, Infinity])(raw)
  return basis == null ? null : parseGain((1 - basis / row.original.value) * 100)
}
</script>

<style scoped lang="scss">
.advanced-assumptions p {
  margin: 0;
}
// The thumb needs half its width at both ends of the track.
.advanced-assumptions__slider {
  padding: 0 var(--space-2);
}
.advanced-assumptions__surplus {
  display: grid;
  gap: var(--space-2);
}
.advanced-assumptions__basis + .advanced-assumptions__basis {
  border-top: 1px solid var(--color-line);
}
</style>
