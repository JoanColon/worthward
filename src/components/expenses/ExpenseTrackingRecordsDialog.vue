<template>
  <q-dialog v-model="dialogModel">
    <AppFormDialog
      v-if="subcategory"
      class="records-dialog"
      :class="`tracking-category--${subcategory.categoryId}`"
      :title="t(subcategory.nameKey)"
      :subtitle="periodLabel"
      :cancel-label="t('common.close')"
      width="34rem"
      @submit="$emit('add', subcategory)"
      @cancel="dialogModel = false"
    >
      <dl class="records-dialog__kpis">
        <div>
          <dt class="app-kpi-label">{{ t('expenseTracker.summary.spent') }}</dt>
          <dd class="app-kpi-value-secondary" :class="{ 'app-tone-negative': progress.over }">
            {{ formatCurrency(summary.recorded) }}
          </dd>
        </div>
        <div>
          <dt class="app-kpi-label">{{ t('expenseTracker.summary.planned') }}</dt>
          <dd class="app-kpi-value-secondary">{{ formatCurrency(summary.planned) }}</dd>
        </div>
      </dl>
      <span
        class="financial-progress records-dialog__bar"
        :class="{
          'financial-progress--over': progress.over,
          'financial-progress--none': !progress.hasBudget,
        }"
        :style="{ '--financial-progress-value': progress.fill }"
        aria-hidden="true"
      >
        <i />
      </span>
      <p
        class="financial-progress__label records-dialog__percent"
        :class="{ 'financial-progress__label--over': progress.over }"
      >
        {{
          progress.hasBudget
            ? t('expenseTracker.card.percent', { percent: progress.percent })
            : t('expenseTracker.card.noBudget')
        }}
      </p>

      <h3 class="app-section-label records-dialog__heading">
        {{ t('expenseTracker.records.title') }}
      </h3>
      <ExpenseRecentEntries
        :entries="entries"
        :members="members"
        :read-only="readOnly"
        :saving="saving"
        @edit="$emit('edit', $event)"
        @delete="$emit('delete', $event)"
      />

      <template v-if="canAdd && !readOnly" #actions>
        <q-btn
          type="submit"
          unelevated
          no-caps
          color="primary"
          icon="add"
          :label="t('expenseTracker.records.add')"
          :disable="saving"
        />
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ExpenseRecentEntries from '@/components/expenses/ExpenseRecentEntries.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { trackingProgress } from '@/domain/financial/expense-tracker-cards'
import { formatCurrency } from '@/utils/formatters'

// Shared records dialog: it shows what it is given, so another entry point (for example Monthly
// Summary) can pass the entries of a subcategory or of a single item without changing it.
const props = defineProps({
  modelValue: Boolean,
  subcategory: { type: Object, default: null },
  periodLabel: { type: String, default: '' },
  summary: { type: Object, default: () => ({ recorded: 0, planned: 0 }) },
  entries: { type: Array, default: () => [] },
  members: { type: Array, required: true },
  canAdd: Boolean,
  readOnly: Boolean,
  saving: Boolean,
})
const emit = defineEmits(['update:modelValue', 'add', 'edit', 'delete'])
const { t } = useI18n()

const dialogModel = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})
const progress = computed(() => trackingProgress(props.summary))
</script>

<style scoped lang="scss">
@use '@/css/themes/expense-categories' as tracking;

@include tracking.category-colors;

.records-dialog__kpis {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin: 0 0 var(--space-3);
}

.records-dialog__kpis dd {
  margin: var(--space-1) 0 0;
  overflow-wrap: anywhere;
}

.records-dialog__bar {
  --financial-progress-color: var(--tracking-color, var(--color-primary));
}

.records-dialog__percent {
  margin: var(--space-2) 0 0;
}

.records-dialog__heading {
  margin: var(--space-5) 0 var(--space-1);
}
</style>
