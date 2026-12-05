<template>
  <ExpenseForm
    v-if="editingIndex !== null"
    :category="category"
    :defaults="items[editingIndex]"
    :members="members"
    @save="saveItem"
    @cancel="cancelItem"
  />
  <AppFormDialog
    v-else
    class="expense-breakdown"
    :title="
      t(
        source.isRemainingEstimate
          ? 'expenses.planning.continueBreakdown'
          : 'expenses.planning.breakdown',
      )
    "
    :cancel-label="t('common.cancel')"
    width="56rem"
    :disabled="saving"
    @cancel="requestCancel"
    @submit="confirm"
  >
    <p class="app-body">{{ t('expenses.planning.breakdownCopy') }}</p>
    <q-banner v-if="stale" class="q-mb-md" role="alert">
      {{ t('expenses.planning.stalePreview') }}
      <template #action
        ><q-btn
          flat
          no-caps
          :label="t('expenses.planning.reviewChanges')"
          @click="$emit('refresh')"
      /></template>
    </q-banner>
    <div v-for="(item, index) in items" :key="index" class="known-item">
      <div>
        <strong>{{ item.itemName }}</strong>
        <div class="app-caption">{{ subcategoryName(item.subcategoryId) }}</div>
      </div>
      <strong>{{
        formatCurrency(calculateAnnualExpenseScheduleAmount(item.monthlyAmounts))
      }}</strong>
      <q-btn
        flat
        round
        icon="edit"
        class="touch-icon"
        :aria-label="t('common.edit')"
        :disable="saving"
        @click="editingIndex = index"
      />
      <q-btn
        flat
        round
        icon="close"
        class="touch-icon"
        :aria-label="t('common.delete')"
        :disable="saving"
        @click="items.splice(index, 1)"
      />
    </div>
    <q-btn
      flat
      no-caps
      icon="add"
      color="primary"
      :label="t('expenses.planning.addKnown')"
      :disable="saving"
      @click="addKnown"
    />
    <template v-if="preview">
      <h3 class="app-section-title q-mt-lg">{{ t('expenses.planning.preview') }}</h3>
      <p class="app-caption">{{ t('expenses.planning.historyKept') }}</p>
      <dl class="preview-summary">
        <div v-for="key in ['original', 'allocated', 'remaining', 'total']" :key="key">
          <dt class="app-caption">
            {{ t(`expenses.planning.${key === 'total' ? 'newTotal' : key}`) }}
          </dt>
          <dd class="app-row-value">
            {{ formatCurrency(preview.annual[key]) }} / {{ t('dashboard.year') }}
          </dd>
        </div>
      </dl>
      <p class="app-body">
        {{ t('expenses.planning.categoryTotal', { amount: formatCurrency(categoryTotal) }) }}
      </p>
      <p v-for="general in overlappingGeneralItems" :key="general.id" class="app-body" role="note">
        {{
          t('expenses.planning.generalWarning', {
            amount: formatCurrency(expensePlanningAnnualAmount([general])),
          })
        }}
      </p>
      <q-markup-table flat dense class="q-mt-md">
        <thead>
          <tr>
            <th>{{ t('income.form.month') }}</th>
            <th>{{ t('expenses.planning.original') }}</th>
            <th>{{ t('expenses.planning.allocated') }}</th>
            <th>{{ t('expenses.planning.remaining') }}</th>
            <th>{{ t('expenses.planning.newTotal') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="month in CALENDAR_MONTH_IDS" :key="month">
            <td>{{ t(`income.months.${month}`) }}</td>
            <td v-for="key in ['original', 'allocated', 'remaining', 'total']" :key="key">
              {{ formatCurrency(preview[key][month]) }}
            </td>
          </tr>
          <tr>
            <th>{{ t('dashboard.year') }}</th>
            <th v-for="key in ['original', 'allocated', 'remaining', 'total']" :key="key">
              {{ formatCurrency(preview.annual[key]) }}
            </th>
          </tr>
        </tbody>
      </q-markup-table>
      <p :class="preview.annual.delta > 0 ? 'text-warning' : 'app-body'" aria-live="polite">
        {{
          preview.annual.delta > 0
            ? t('expenses.planning.increase', { amount: formatCurrency(preview.annual.delta) })
            : t('expenses.planning.unchanged')
        }}
      </p>
      <p v-if="preview.annual.delta" class="app-caption">
        {{
          t('expenses.planning.breakdownCurrentImpact', { amount: formatCurrency(currentImpact) })
        }}
      </p>
      <q-checkbox
        v-if="preview.annual.delta > 0"
        v-model="confirmedIncrease"
        :label="t('expenses.planning.confirmIncrease')"
        :disable="saving"
      />
    </template>
    <template #actions>
      <q-btn flat no-caps :label="t('common.cancel')" :disable="saving" @click="requestCancel" />
      <q-btn
        unelevated
        no-caps
        color="primary"
        type="submit"
        :label="t('expenses.planning.saveBreakdown')"
        :loading="saving"
        :disable="stale || !preview || (preview.annual.delta > 0 && !confirmedIncrease)"
      />
    </template>
    <AppConfirmDialog
      v-model="discardDialog"
      persistent
      :title="t('expenses.planning.discardTitle')"
      :message="t('expenses.planning.discardCopy')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('expenses.planning.discardAction')"
      confirm-color="negative"
      @confirm="confirmDiscard"
    />
  </AppFormDialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import ExpenseForm from './ExpenseForm.vue'
import { defaultExpenseNecessity } from '@/config/expense-categories'
import { formatCurrency } from '@/utils/formatters'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'
import {
  buildMonthlyExpenseSchedule,
  calculateAnnualExpenseScheduleAmount,
} from '../../../functions/shared/expenses/calculations.js'
import {
  calculateExpenseBreakdown,
  expensePlanningAnnualAmount,
} from '../../../functions/shared/expenses/planning.js'
import { currentFinancialMonth } from '../../../functions/shared/positions/annual-projection.js'
const props = defineProps({
  source: { type: Object, required: true },
  category: { type: Object, required: true },
  members: { type: Array, required: true },
  saving: Boolean,
  stale: Boolean,
  existingItems: { type: Array, default: () => [] },
  initialSubcategoryId: { type: String, default: '' },
})
const emit = defineEmits(['save', 'cancel', 'refresh'])
const { t } = useI18n()
const items = ref([])
const editingIndex = ref(null)
const confirmedIncrease = ref(false)
const discardDialog = ref(false)
const preview = computed(() =>
  items.value.length ? calculateExpenseBreakdown(props.source, items.value) : null,
)
const categoryTotal = computed(() =>
  expensePlanningAnnualAmount([
    ...props.existingItems.filter((item) => item.id !== props.source.id),
    ...items.value,
    { ...props.source, monthlyAmounts: preview.value?.remaining },
  ]),
)
const overlappingGeneralItems = computed(() =>
  props.existingItems.filter(
    (item) =>
      !item.archived &&
      !item.isRemainingEstimate &&
      item.itemName.toLowerCase() === 'general' &&
      items.value.some((entry) => entry.subcategoryId === item.subcategoryId),
  ),
)
const currentImpact = computed(() =>
  expensePlanningAnnualAmount(
    [{ monthlyAmounts: preview.value?.delta }],
    'all',
    Number(currentFinancialMonth()) - 1,
  ),
)
watch(
  items,
  () => {
    confirmedIncrease.value = false
  },
  { deep: true },
)
function subcategoryName(id) {
  return t(
    props.category.suggestions.find((subcategory) => subcategory.id === id)?.nameKey ||
      'expenses.suggestions.other',
  )
}
function addKnown() {
  const estimate = { amount: 0, frequency: 'monthly' }
  const subcategoryId = props.initialSubcategoryId || props.category.suggestions[0].id
  items.value.push({
    subcategoryId,
    itemName: '',
    notes: '',
    estimate,
    monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
    ownership: props.source.ownership,
    variability: props.source.variability,
    recurrence: props.source.recurrence,
    // A new item takes its subcategory's default, not the classification of the source estimate.
    necessity: defaultExpenseNecessity(props.category.id, subcategoryId),
    liabilityId: null,
  })
  editingIndex.value = items.value.length - 1
}
function saveItem(item) {
  items.value[editingIndex.value] = item
  editingIndex.value = null
}
function cancelItem() {
  if (!items.value[editingIndex.value]?.itemName.trim()) items.value.splice(editingIndex.value, 1)
  editingIndex.value = null
}
function requestCancel() {
  if (props.saving) return
  if (items.value.length) discardDialog.value = true
  else emit('cancel')
}
function confirmDiscard() {
  discardDialog.value = false
  emit('cancel')
}
function confirm() {
  if (preview.value && !props.stale && (!preview.value.annual.delta || confirmedIncrease.value))
    emit('save', items.value)
}
</script>

<style scoped>
.expense-breakdown {
  max-width: calc(100vw - 2rem);
}
.touch-icon {
  min-width: var(--touch-target-min);
  min-height: var(--touch-target-min);
}
.preview-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.preview-summary dd {
  margin: var(--space-1) 0 0;
  overflow-wrap: anywhere;
}
.known-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-block: var(--space-3);
  border-bottom: 1px solid var(--color-line);
}
.known-item > div:first-child {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
th,
td {
  text-align: right;
}
th:first-child,
td:first-child {
  text-align: left;
}
</style>
