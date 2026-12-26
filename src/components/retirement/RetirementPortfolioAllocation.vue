<template>
  <div class="portfolio-allocation">
    <p v-if="allocation.originalPortfolio <= 0" class="app-caption">
      {{ t('retirement.compositionEmpty') }}
    </p>
    <template v-else>
      <q-option-group
        :model-value="allocation.mode"
        type="radio"
        color="primary"
        :options="modeOptions"
        @update:model-value="emit('update', { allocationMode: $event })"
      />
      <template v-if="allocation.mode === 'custom'">
        <div class="mix-list sheet-mix-list">
          <div v-for="row in rows" :key="row.type" class="investment-mix-card">
            <span :class="['mix-card-icon', row.tone]"><q-icon :name="row.icon" /></span>
            <span class="mix-card-identity">
              <strong class="app-row-title">{{ row.label }}</strong>
              <small v-if="valid" class="app-caption">{{ row.description }}</small>
            </span>
            <q-input
              class="portfolio-allocation__input return-metric"
              :model-value="draft[row.type]"
              type="number"
              inputmode="decimal"
              outlined
              dense
              hide-bottom-space
              suffix="%"
              min="0"
              max="100"
              step="1"
              :error="!valid"
              no-error-icon
              :aria-label="row.label"
              @update:model-value="setShare(row.type, $event)"
            />
          </div>
        </div>
        <div>
          <AssumptionRow
            total
            :label="text('total')"
            :display="totalText"
            :restorable="!allocation.linked || !valid"
            :restore-label="text('restore')"
            @restore="restore"
          />
          <p v-if="!valid" class="app-body text-negative" role="alert">{{ errorText }}</p>
          <template v-else>
            <AssumptionRow
              :label="text('original')"
              :help="text('originalHelp')"
              :display="formatCurrency(allocation.originalPortfolio)"
            />
            <AssumptionRow
              :label="text('tax')"
              :help="taxHelp"
              :display="formatCurrency(-allocation.capitalGainsTax || 0)"
            />
            <AssumptionRow
              total
              :label="text('starting')"
              :display="formatCurrency(allocation.startingPortfolio)"
            />
          </template>
        </div>
        <p class="app-caption">{{ text('note') }}</p>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AssumptionRow from '@/components/financial/AssumptionRow.vue'
import { INVESTMENT_TYPE_META } from '@/config/investment-types'
import { ALLOCATION_MODES } from '@/domain/financial/retirement-plan'
import { formatCurrency, formatPercentage } from '@/utils/formatters'
import {
  normalizeRetirementAllocation,
  roundedShares,
} from '../../../functions/shared/plan/retirement-allocation.js'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const emit = defineEmits(['update', 'reset-field'])
const { t } = useI18n()

const text = (key, params) => t(`retirement.allocation.${key}`, params)
const allocation = computed(() => props.plan.allocation)
const modeOptions = computed(() =>
  ALLOCATION_MODES.map((value) => ({ value, label: text(`modes.${value}`) })),
)

// What the fields hold, each on its own. The plan only receives it when it is a valid allocation.
const draft = ref(roundedShares(allocation.value.shares))
const shares = computed(() =>
  Object.fromEntries(
    Object.entries(draft.value).map(([type, share]) => [type, Number(share) || 0]),
  ),
)
const valid = computed(() => normalizeRetirementAllocation(shares.value) != null)
const total = computed(() => Object.values(shares.value).reduce((sum, share) => sum + share, 0))
// With every decimal the fields have, so a total that is not 100% never reads as 100%.
const totalText = computed(() => `${Number(total.value.toFixed(6))}%`)
const errorText = computed(() =>
  Object.values(shares.value).every((share) => share >= 0 && share <= 100)
    ? text('invalidTotal', { total: totalText.value })
    : text('invalidShare'),
)
const sameShares = (left, right) => Object.keys(left).every((type) => left[type] === right[type])

function setShare(type, value) {
  draft.value = { ...draft.value, [type]: value }
  if (!valid.value) return
  // The original shares are shown rounded: typing them again is keeping them, not a small sale.
  const original = sameShares(shares.value, roundedShares(allocation.value.originalShares))
  emit('update', { allocation: original ? null : shares.value })
}
function restore() {
  draft.value = roundedShares(allocation.value.originalShares)
  emit('reset-field', 'allocation')
}
// Another source of the shares (the mode, a reset, the projection) replaces the fields; the echo of an
// edit does not, so it never rewrites what is being typed.
watch(
  () => allocation.value.shares,
  (next, previous) => {
    if (sameShares(next, previous) || sameShares(next, shares.value)) return
    draft.value = roundedShares(next)
  },
)

const rows = computed(() =>
  Object.entries(allocation.value.classes).map(([type, { value, sold, purchase }]) => ({
    type,
    ...INVESTMENT_TYPE_META[type],
    label: t(`retirement.financial.classes.${type}`),
    description: `${formatCurrency(value)} · ${operation(sold, purchase)}`,
  })),
)
function operation(sold, purchase) {
  if (sold > 0) return text('sell', { amount: formatCurrency(sold) })
  if (purchase > 0) return text('buy', { amount: formatCurrency(purchase) })
  return text('unchanged')
}
const taxHelp = computed(() =>
  text('taxHelp', {
    sales: formatCurrency(allocation.value.sales),
    gains: formatCurrency(allocation.value.realizedGains),
    rate: formatPercentage(props.plan.taxes.capitalGainsTaxPercent, 1),
  }),
)
</script>

<style scoped>
.portfolio-allocation {
  display: grid;
  gap: var(--space-3);
}
.portfolio-allocation p,
.portfolio-allocation .mix-list {
  margin: 0;
}
.portfolio-allocation__input {
  width: 6.5rem;
}
</style>
