<template>
  <q-dialog
    :model-value="modelValue"
    persistent
    :maximized="$q.screen.lt.sm"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <ExpenseBreakdownDialog
      v-if="step === 'breakdown'"
      :source="source"
      :category="category"
      :members="members"
      :existing-items="categoryItems"
      :initial-subcategory-id="selectedId"
      :saving="saving"
      :stale="stale"
      @save="saveBreakdown"
      @refresh="refreshPreview"
      @cancel="step = 'list'"
    />
    <ExpenseForm
      v-else-if="step === 'form'"
      :category="category"
      :defaults="defaults"
      :members="members"
      fixed-subcategory
      fixed-item-name
      :warning="t('expenseTracker.manage.createCopy')"
      :saving="saving"
      :sibling-expenses="subcategoryItems"
      @save="createAndEnable"
      @cancel="step = 'list'"
    />
    <AppFormDialog
      v-else
      :title="t('expenseTracker.manage.title')"
      :cancel-label="t('common.close')"
      :disabled="saving"
      @cancel="close"
      @submit="selectSubcategory"
    >
      <q-spinner v-if="loading" color="primary" />
      <p v-else-if="error" class="text-negative" role="alert">
        {{ error }} <q-btn flat no-caps :label="t('common.retry')" @click="load" />
      </p>
      <template v-else>
        <p class="app-body">{{ t('expenseTracker.manage.intro') }}</p>
        <q-banner v-if="!expenses.setupCompleted">{{
          t('expenses.redesign.setupRequired')
        }}</q-banner>
        <template v-else-if="step === 'disable'">
          <p class="app-body">{{ t('expenseTracker.manage.disableCopy') }}</p>
          <q-btn
            unelevated
            no-caps
            color="primary"
            :loading="saving"
            :label="t('expenseTracker.manage.disable')"
            @click="configure(false)"
          />
          <q-btn
            flat
            no-caps
            :label="t('common.cancel')"
            :disable="saving"
            @click="step = 'list'"
          />
        </template>
        <template v-else-if="step === 'remaining'">
          <p class="app-body">{{ t('expenseTracker.manage.remainingChoice') }}</p>
          <q-btn
            outline
            no-caps
            color="primary"
            :label="t('expenses.planning.continueBreakdown')"
            @click="beginBreakdown"
          />
          <q-btn
            flat
            no-caps
            color="primary"
            :label="t('expenseTracker.manage.additional')"
            @click="step = 'form'"
          />
        </template>
        <template v-else>
          <q-list v-if="configured.length" separator>
            <q-item v-for="subcategory in configured" :key="subcategory.id">
              <q-item-section avatar><q-icon :name="subcategory.icon" /></q-item-section>
              <q-item-section
                ><q-item-label>{{ t(subcategory.nameKey) }}</q-item-label>
                <q-item-label caption
                  >{{ t(subcategory.categoryNameKey)
                  }}<template v-if="!eligible(subcategory.id)">
                    · {{ t('expenseTracker.manage.unavailable') }}</template
                  ></q-item-label
                ></q-item-section
              >
              <q-item-section side
                ><q-toggle
                  :model-value="tracking.enabledSubcategories.includes(subcategory.id)"
                  :aria-label="t(subcategory.nameKey)"
                  :disable="
                    saving ||
                    readOnly ||
                    (!eligible(subcategory.id) &&
                      !tracking.enabledSubcategories.includes(subcategory.id))
                  "
                  @update:model-value="toggle(subcategory.id, $event)"
              /></q-item-section>
            </q-item>
          </q-list>
          <q-btn
            v-if="step === 'list' && !readOnly"
            flat
            no-caps
            color="primary"
            icon="add"
            :label="t('expenseTracker.manage.add')"
            @click="step = 'select'"
          />
          <div v-if="step === 'select'" class="q-gutter-y-md q-mt-md">
            <q-select
              v-model="selectedCategoryId"
              outlined
              emit-value
              map-options
              :options="categoryOptions"
              :label="t('expenseTracker.manage.category')"
              @update:model-value="selectedId = null"
            />
            <q-select
              v-model="selectedId"
              outlined
              emit-value
              map-options
              :options="subcategoryOptions"
              :label="t('expenses.form.subcategory')"
            />
            <q-btn
              unelevated
              no-caps
              color="primary"
              :disable="!selectedId || saving"
              :label="t('common.continue')"
              @click="selectSubcategory"
            />
          </div>
        </template>
      </template>
      <template #actions
        ><q-btn flat no-caps :label="t('common.close')" :disable="saving" @click="close"
      /></template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import ExpenseForm from './ExpenseForm.vue'
import ExpenseBreakdownDialog from './ExpenseBreakdownDialog.vue'
import { expenseCategories, getExpenseCategory } from '@/config/expense-categories'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { useExpensesStore } from '@/stores/expenses-store'
import { useExpenseTrackingStore } from '@/stores/expense-tracking-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { isExpenseTrackingEligible } from '../../../functions/shared/expenses/tracker-ux.js'
import { expensePlanningPreviewState } from '../../../functions/shared/expenses/planning.js'
import { createEqualMemberOwnership } from '../../../functions/shared/core/ownership.js'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
const props = defineProps({
  modelValue: Boolean,
  workspaceId: { type: String, required: true },
  members: { type: Array, required: true },
  initialSubcategoryId: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'changed'])
const { t } = useI18n()
const $q = useQuasar()
const expenses = useExpensesStore()
const tracking = useExpenseTrackingStore()
const years = useFinancialYearsStore()
const step = ref('list')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const selectedId = ref(null)
const selectedCategoryId = ref(null)
const source = ref(null)
const expected = ref(null)
const stale = ref(false)
const readOnly = computed(() => isDemoWorkspaceId(props.workspaceId))
const allItems = computed(() =>
  Object.keys(expenses.config?.categories || {}).flatMap((id) => expenses.itemsForCategory(id)),
)
const configured = computed(() =>
  expenseTrackingCategories
    .filter(
      (subcategory) =>
        tracking.enabledSubcategories.includes(subcategory.id) || eligible(subcategory.id),
    )
    .sort(
      (a, b) =>
        Number(tracking.enabledSubcategories.includes(b.id)) -
        Number(tracking.enabledSubcategories.includes(a.id)),
    ),
)
const category = computed(() => getExpenseCategory(selectedCategoryId.value))
const categoryItems = computed(() =>
  allItems.value.filter((item) => item.categoryId === selectedCategoryId.value),
)
const subcategoryItems = computed(() =>
  categoryItems.value.filter((item) => item.subcategoryId === selectedId.value),
)
const categoryOptions = computed(() =>
  [...expenseCategories]
    .sort(
      (a, b) =>
        Number(Boolean(expenses.config?.categories?.[b.id]?.enabled)) -
        Number(Boolean(expenses.config?.categories?.[a.id]?.enabled)),
    )
    .map((entry) => ({ value: entry.id, label: t(entry.nameKey) })),
)
const subcategoryOptions = computed(
  () =>
    category.value?.suggestions.map((entry) => ({ value: entry.id, label: t(entry.nameKey) })) ||
    [],
)
const defaults = computed(() => ({
  subcategoryId: selectedId.value,
  itemName: 'General',
  estimate: { amount: 0, frequency: 'monthly' },
  ownership: createEqualMemberOwnership(props.members.map((member) => member.id)),
}))
watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      step.value = 'list'
      load()
    }
  },
  { immediate: true },
)
function eligible(id) {
  return allItems.value.some(
    (item) => item.subcategoryId === id && isExpenseTrackingEligible(item, expenses.config),
  )
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    await Promise.all([
      expenses.loadConfig(props.workspaceId, true),
      tracking.loadPreferences(props.workspaceId, true),
      years.load(props.workspaceId),
    ])
    if (expenses.error) throw expenses.error
    await Promise.all(
      Object.keys(expenses.config?.categories || {}).map((id) =>
        expenses.loadCategory(props.workspaceId, id, true),
      ),
    )
    if (expenses.error) throw expenses.error
    if (props.initialSubcategoryId) {
      selectedId.value = props.initialSubcategoryId
      selectedCategoryId.value = expenseTrackingCategories.find(
        (entry) => entry.id === selectedId.value,
      )?.categoryId
    }
  } catch {
    error.value = t('expenseTracker.errors.load')
  } finally {
    loading.value = false
  }
}
function toggle(id, enabled) {
  selectedId.value = id
  selectedCategoryId.value = expenseTrackingCategories.find((entry) => entry.id === id).categoryId
  if (enabled) configure(true)
  else step.value = 'disable'
}
function selectSubcategory() {
  if (!selectedId.value || readOnly.value || !expenses.setupCompleted) return
  if (eligible(selectedId.value)) return configure(true)
  source.value =
    categoryItems.value.find((item) => item.entryMode === 'simple' && !item.archived) ||
    categoryItems.value.find((item) => item.isRemainingEstimate && !item.archived)
  if (source.value?.entryMode === 'simple') beginBreakdown()
  else step.value = source.value ? 'remaining' : 'form'
}
function beginBreakdown() {
  expected.value = expensePlanningPreviewState(categoryItems.value, expenses.config)
  stale.value = false
  step.value = 'breakdown'
}
async function refreshPreview() {
  const id = source.value.id
  await load()
  const updated = categoryItems.value.find((item) => item.id === id && !item.archived)
  if (!updated || (updated.entryMode !== 'simple' && !updated.isRemainingEstimate)) {
    step.value = 'list'
    return
  }
  source.value = updated
  beginBreakdown()
}
async function commit(operation, planning, itemId) {
  if (saving.value || readOnly.value) return
  saving.value = true
  try {
    const result = await expenses.planMutation(props.workspaceId, operation, planning, itemId)
    tracking.acceptCommittedPreferences(props.workspaceId, result.enabledSubcategories)
    step.value = 'list'
    emit('changed')
    $q.notify({ type: 'positive', message: t('expenseTracker.saved') })
  } catch (failure) {
    if (failure.message?.includes('stale-preview')) stale.value = true
    else
      $q.notify({
        type: 'negative',
        message: t('expenseTracker.errors.save'),
        caption: failure.message,
      })
  } finally {
    saving.value = false
  }
}
function configure(enabled) {
  return commit('configureExpenseTracking', { subcategoryId: selectedId.value, enabled })
}
function createAndEnable(item) {
  return commit('configureExpenseTracking', {
    subcategoryId: selectedId.value,
    enabled: true,
    item,
  })
}
function saveBreakdown(items) {
  return commit(
    'breakdownExpense',
    { expected: expected.value, items, enableSubcategoryId: selectedId.value },
    source.value.id,
  )
}
function close() {
  if (!saving.value) emit('update:modelValue', false)
}
</script>
