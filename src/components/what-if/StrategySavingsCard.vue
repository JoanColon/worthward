<template>
  <AppCard compact class="strategy-savings-card" :title="t('whatIf.strategy.savingsAllocation')">
    <template #actions>
      <AppPeriodSwitch
        v-model="period"
        size="responsive"
        :aria-label="t('plan.periodSelector')"
        :options="periodOptions"
      />
    </template>

    <div class="strategy-savings">
      <div class="strategy-savings__total">
        <strong class="app-kpi-value-secondary" :class="{ 'app-tone-negative': savings < 0 }">{{
          formatCurrency(savings * months)
        }}</strong>
        <span class="app-caption">
          {{ t(annual ? 'plan.perYear' : 'whatIf.perMonth') }}
          <template v-if="savings < 0">· {{ t('plan.shortfall') }}</template>
        </span>
      </div>

      <div class="strategy-savings__split">
        <StrategyAllocationBar
          :allocation="allocation"
          :debt-available="hasDebts"
          :labels="labels"
          :aria-label="t('whatIf.strategy.allocation')"
          :show-shares="false"
        />
        <ul>
          <li v-for="row in rows" :key="row.id">
            <span class="app-caption">{{ row.label }}</span>
            <strong class="app-row-value" :class="row.id">{{ row.percent }}%</strong>
            <span class="app-caption">{{ row.amount }}</span>
          </li>
        </ul>
      </div>

      <q-btn
        v-if="!compact"
        class="strategy-savings__edit"
        flat
        round
        color="primary"
        icon="edit"
        :aria-label="t('whatIf.strategy.savingsCard.edit')"
        @click="emit('edit')"
      />
    </div>

    <div v-if="compact" class="app-card__footer">
      <q-btn
        flat
        no-caps
        no-wrap
        color="primary"
        icon="edit"
        :label="t('whatIf.strategy.allocationTab')"
        @click="emit('edit')"
      />
      <q-btn
        flat
        no-caps
        no-wrap
        color="primary"
        icon="sync_alt"
        :label="t('whatIf.strategy.financialParameters')"
        @click="emit('assumptions')"
      />
    </div>
  </AppCard>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import StrategyAllocationBar from '@/components/what-if/StrategyAllocationBar.vue'
import { useCompactLayout } from '@/composables/useCompactLayout'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  // Monthly savings capacity today; negative when the expenses exceed the income.
  savings: { type: Number, required: true },
  // Percentages of the savings: { cash, invest, debt }.
  allocation: { type: Object, required: true },
  labels: { type: Object, required: true },
  hasDebts: { type: Boolean, default: false },
})
const emit = defineEmits(['edit', 'assumptions'])
const { t } = useI18n()
const compact = useCompactLayout()

// Only changes the period the amounts are shown in.
const period = ref('monthly')
const periodOptions = computed(() => [
  { value: 'annual', label: t('dashboard.costOfLife.annual') },
  { value: 'monthly', label: t('dashboard.costOfLife.monthly') },
])
const annual = computed(() => period.value === 'annual')
const months = computed(() => (annual.value ? 12 : 1))

const rows = computed(() => {
  const unit = t(annual.value ? 'whatIf.perYearShort' : 'whatIf.perMonthShort')
  // A shortfall leaves nothing to allocate.
  const available = Math.max(0, props.savings) * months.value
  return ['cash', 'invest', ...(props.hasDebts ? ['debt'] : [])].map((id) => ({
    id,
    label: props.labels[id],
    percent: props.allocation[id],
    amount: `${formatCurrency((available * props.allocation[id]) / 100)}${unit}`,
  }))
})
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

/* The period stays beside the title on every width. */
.strategy-savings-card :deep(.app-card__header) {
  flex-wrap: nowrap;
  align-items: center;
}
.strategy-savings-card :deep(.app-card__heading) {
  flex: 1 1 auto;
}
.strategy-savings {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3) var(--space-6);
}
.strategy-savings__total {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--space-1);
}
.strategy-savings__split {
  display: grid;
  gap: var(--space-2);
}
/* Centred on the bar, not on the whole row. */
.strategy-savings__edit {
  align-self: start;
  margin-block: calc((var(--financial-chart-bar-height) - var(--button-height-md)) / 2);
}
.strategy-savings__split ul {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.strategy-savings__split li {
  display: grid;
  min-width: 0;
}
.strategy-savings__split .cash {
  color: var(--color-success-dark);
}
.strategy-savings__split .invest {
  color: var(--color-primary);
}
.strategy-savings__split .debt {
  color: var(--color-warning-dark);
}

/* The bar goes below the amount; the actions are at the foot of the card. */
@media (max-width: bp.$content-compact-max) {
  .strategy-savings {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
