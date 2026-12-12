<template>
  <section class="monthly-amounts">
    <div v-if="allocation" class="monthly-amounts__allocation" aria-live="polite">
      <q-icon :name="allocation.status === 'complete' ? 'check_circle' : 'info'" />
      <div>
        <strong>{{ allocationTitle }}</strong>
        <span>
          {{
            t('financialForm.allocation.summary', {
              allocated: formatCurrency(allocation.allocated),
              total: formatCurrency(allocation.annual),
            })
          }}
        </span>
      </div>
      <q-btn
        v-if="canAdoptAllocated && allocation.status !== 'complete'"
        flat
        dense
        no-caps
        type="button"
        class="monthly-amounts__adopt"
        :label="t('financialForm.allocation.useAllocated')"
        @click="emit('adopt-allocated', allocation.allocated)"
      />
    </div>
    <q-markup-table flat bordered dense class="monthly-amounts__table">
      <thead>
        <tr>
          <th class="text-left app-table-header">{{ t('financialForm.month') }}</th>
          <th
            v-for="column in leadingColumns"
            :key="column.key"
            class="text-right app-table-header"
          >
            {{ column.label }}
          </th>
          <th class="text-right app-table-header">{{ amountLabel }}</th>
          <th
            v-for="column in trailingColumns"
            :key="column.key"
            class="text-right app-table-header"
          >
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="month in CALENDAR_MONTH_IDS" :key="month">
          <td>{{ t(`income.months.${month}`) }}</td>
          <td v-for="column in leadingColumns" :key="column.key" class="text-right">
            {{ formatCurrency(column.amounts[month] ?? 0) }}
          </td>
          <td class="monthly-amounts__cell">
            <q-btn
              v-if="editable"
              flat
              dense
              no-caps
              class="monthly-amounts__value"
              :label="formatCurrency(amounts[month] ?? 0)"
              :aria-label="t('financialForm.editMonth', { month: monthName(month) })"
            >
              <q-popup-edit
                :model-value="amounts[month]"
                buttons
                :label-set="t('common.save')"
                :label-cancel="t('common.cancel')"
                @save="emit('update:month', { month, value: $event })"
              >
                <template #default="scope">
                  <q-input
                    v-model="scope.value"
                    autofocus
                    dense
                    type="number"
                    min="0"
                    step="0.01"
                    :prefix="currencySymbol"
                    :label="t('financialForm.amountForMonth', { month: monthName(month) })"
                    @keyup.enter="scope.set"
                  />
                </template>
              </q-popup-edit>
            </q-btn>
            <span v-else class="monthly-amounts__readonly">{{
              formatCurrency(amounts[month] ?? 0)
            }}</span>
          </td>
          <td v-for="column in trailingColumns" :key="column.key" class="text-right">
            {{ formatCurrency(column.amounts[month] ?? 0) }}
          </td>
        </tr>
      </tbody>
      <tfoot>
        <tr class="monthly-amounts__total">
          <th class="text-left app-table-header">{{ t('financialForm.total') }}</th>
          <th
            v-for="column in leadingColumns"
            :key="column.key"
            class="text-right app-table-header"
          >
            {{ formatCurrency(sum(column.amounts)) }}
          </th>
          <th class="text-right app-table-header">{{ formatCurrency(sum(amounts)) }}</th>
          <th
            v-for="column in trailingColumns"
            :key="column.key"
            class="text-right app-table-header"
          >
            {{ formatCurrency(sum(column.amounts)) }}
          </th>
        </tr>
      </tfoot>
    </q-markup-table>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
import { sumMonthlyAmounts } from '../../../functions/shared/core/payment-schedule.js'
import { currencySymbol, formatCurrency } from '@/utils/formatters'

/**
 * Presentational twelve-month table for Income and Expenses. It owns no financial rules: schedules,
 * allocation summaries and the annual total come from the shared payment-schedule engine.
 */
const props = defineProps({
  amounts: { type: Object, required: true },
  amountLabel: { type: String, required: true },
  editable: Boolean,
  // Read-only companion columns `{ key, label, amounts, after? }`: before the main amount (the base
  // salary) or, with `after`, following it (the available income of a dividend).
  extraColumns: { type: Array, default: () => [] },
  // `summarizeAllocation` result for irregular distributions; hidden when absent.
  allocation: { type: Object, default: null },
  // Whether the annual amount is typed by the user (and may therefore adopt the allocated total).
  canAdoptAllocated: Boolean,
})
const emit = defineEmits(['update:month', 'adopt-allocated'])
const { t } = useI18n()

const allocationTitle = computed(() => {
  const { status, remaining } = props.allocation
  if (status === 'complete') return t('financialForm.allocation.complete')
  const amount = formatCurrency(Math.abs(remaining))
  return status === 'under'
    ? t('financialForm.allocation.remaining', { amount })
    : t('financialForm.allocation.overallocated', { amount })
})

const leadingColumns = computed(() => props.extraColumns.filter((column) => !column.after))
const trailingColumns = computed(() => props.extraColumns.filter((column) => column.after))
const monthName = (month) => t(`income.months.${month}`)
const sum = (amounts) => sumMonthlyAmounts(amounts) ?? 0
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.monthly-amounts__allocation {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  margin-bottom: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-surface-soft);

  > .q-icon {
    color: var(--color-copy);
    font-size: 1.25rem;
  }

  div {
    display: grid;
    flex: 1 1 auto;
    gap: 0.125rem;
  }
}

.monthly-amounts__table {
  overflow: visible;
}

.monthly-amounts__table td {
  color: var(--color-ink);
  font-size: var(--font-size-caption);
  font-variant-numeric: tabular-nums;
}

.monthly-amounts__cell {
  width: 8rem;
  text-align: right;
}

.monthly-amounts__total {
  background: var(--color-surface-soft);
}

.monthly-amounts__total th {
  border-top: 2px solid var(--color-line);
  color: var(--color-ink);
  font-variant-numeric: tabular-nums;
}

.monthly-amounts__value {
  min-width: 6.5rem;
  color: var(--color-ink);
  font-weight: var(--font-weight-semibold);
}

.monthly-amounts__value :deep(.q-btn__content) {
  justify-content: flex-end;
}

@media (max-width: bp.$xs-max) {
  .monthly-amounts__cell {
    width: auto;
  }

  .monthly-amounts__value {
    min-width: 4.75rem;
  }
}
</style>
