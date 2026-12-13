<template>
  <div>
    <template v-if="detail">
      <dl class="config-summary">
        <div>
          <dt class="app-caption">{{ t('breakdown.original') }}</dt>
          <dd class="app-row-value">{{ formatCurrency(original) }}</dd>
        </div>
        <div>
          <dt class="app-caption">{{ allocatedLabel }}</dt>
          <dd class="app-row-value">{{ formatCurrency(allocated) }}</dd>
        </div>
        <div>
          <dt class="app-caption">{{ t('breakdown.remaining') }}</dt>
          <dd class="app-row-value">{{ formatCurrency(remaining) }}</dd>
        </div>
      </dl>
      <p class="app-caption config-note">
        {{ t('breakdown.historyKept') }}
        {{ delta > 0 ? increaseText : unchangedText }}
      </p>
      <q-checkbox
        v-if="delta > 0"
        :model-value="confirmed"
        :label="t('breakdown.confirmIncrease')"
        :disable="disabled"
        @update:model-value="$emit('update:confirmed', $event)"
      />
    </template>
    <div v-else-if="remainingRow" class="config-value config-value--remaining">
      <span class="app-caption">{{ t('breakdown.unclassified') }}</span>
      <span class="config-value__inline">
        <strong class="app-row-value">{{ formatCurrency(remaining) }}</strong>
        <span v-if="periodic" class="app-caption">/ {{ t('dashboard.year') }}</span>
      </span>
    </div>
    <div class="config-value config-value--total">
      <span class="app-row-title">{{ t('breakdown.totalEstimate') }}</span>
      <span class="config-value__amount">
        <strong class="app-row-value"
          >{{ formatCurrency(total)
          }}<template v-if="periodic"> / {{ t('dashboard.year') }}</template></strong
        >
        <span v-if="periodic" class="app-caption">{{
          t('breakdown.monthlyAverage', { amount: formatCurrency(total / 12) })
        }}</span>
      </span>
    </div>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { formatCurrency } from '@/utils/formatters'

/**
 * Review block shared by the progressive-configuration dialogs: original, assigned and remaining
 * annual amounts, the effect of the breakdown, and the resulting total. It only presents; every
 * figure comes from the canonical breakdown calculation.
 */
defineProps({
  original: { type: Number, default: 0 },
  allocated: { type: Number, default: 0 },
  remaining: { type: Number, default: 0 },
  delta: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  allocatedLabel: { type: String, required: true },
  unchangedText: { type: String, required: true },
  increaseText: { type: String, required: true },
  // Full review (continue/breakdown of an existing estimate) instead of the plain remaining row.
  detail: Boolean,
  remainingRow: Boolean,
  // Flows are annual amounts with a monthly average; a position is a single value.
  periodic: { type: Boolean, default: true },
  confirmed: Boolean,
  disabled: Boolean,
})
defineEmits(['update:confirmed'])
const { t } = useI18n()
</script>
