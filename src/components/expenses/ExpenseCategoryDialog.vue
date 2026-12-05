<template>
  <q-dialog
    :model-value="modelValue"
    persistent
    :maximized="$q.screen.lt.sm"
    @update:model-value="!$event && requestClose()"
  >
    <ExpenseForm
      v-if="view === 'form' && editingItem"
      :category="category"
      :expense="editingItem"
      :members="members"
      :financial-year="financialYear"
      :mortgages="mortgages"
      :saving="saving"
      :read-only="readOnly"
      :fixed-subcategory="true"
      hide-subcategory
      :fixed-item-name="editingKind !== 'item'"
      :hide-identity="editingKind !== 'item'"
      :creating="Boolean(pendingItem) && editingItem === pendingItem"
      draft-mode
      @save="acceptForm"
      @cancel="returnFromForm"
    />

    <AppFormDialog
      v-else-if="view === 'discard'"
      :title="t('expenses.planning.discardTitle')"
      :cancel-label="t('common.cancel')"
      width="32rem"
      @cancel="cancelDiscard"
    >
      <p class="app-body">{{ t('expenses.planning.discardCopy') }}</p>
      <template #actions>
        <q-btn flat no-caps :label="t('common.cancel')" @click="cancelDiscard" />
        <q-btn
          unelevated
          no-caps
          color="negative"
          :label="t('expenses.planning.discardAction')"
          @click="close"
        />
      </template>
    </AppFormDialog>

    <AppFormDialog
      v-else-if="category"
      :title="panelTitle"
      :cancel-label="t('common.cancel')"
      width="42rem"
      :disabled="saving"
      @cancel="requestClose"
      @submit="submit"
    >
      <template #title>
        <div class="dialog-title">
          <q-btn
            v-if="view !== rootView || canReturnToSimple"
            flat
            round
            dense
            icon="arrow_back"
            class="touch-icon"
            :aria-label="t('common.back')"
            :disable="saving"
            @click="back"
          />
          <q-icon :name="panelIcon" />
          <div>
            <h2>{{ panelTitle }}</h2>
            <small v-if="panelContext" class="app-caption">{{ panelContext }}</small>
          </div>
        </div>
      </template>

      <template #default>
        <template v-if="view === 'simple' && simpleItem">
          <h3 class="app-section-title">{{ t('expenses.simpleTotal') }}</h3>
          <ExpenseEstimateInput
            :model-value="simpleItem"
            :disabled="saving || readOnly"
            @update:model-value="replaceItem(simpleItem, $event)"
            @edit="openForm(simpleItem, 'simple')"
          />
          <q-separator class="q-my-md" />
          <q-btn
            outline
            no-caps
            color="primary"
            icon-right="chevron_right"
            class="full-width"
            :disable="readOnly"
            :label="t('expenses.planning.breakdown')"
            @click="beginCategoryBreakdown"
          />
        </template>

        <template v-else-if="view === 'breakdown'">
          <h3 class="app-section-title">{{ t('expenses.planning.selectSubcategories') }}</h3>
          <div class="subcategory-list">
            <article
              v-for="subcategory in visibleSubcategories"
              :key="subcategory.id"
              class="subcategory-row"
              :class="{ selected: subcategorySelected(subcategory.id) }"
            >
              <div class="subcategory-heading">
                <q-checkbox
                  :model-value="subcategorySelected(subcategory.id)"
                  :disable="saving || persistedSubcategory(subcategory.id)"
                  :label="t(subcategory.nameKey)"
                  @update:model-value="toggleSubcategory(subcategory, $event)"
                />
              </div>
              <template v-if="subcategorySelected(subcategory.id)">
                <ExpenseEstimateInput
                  v-if="quickItem(subcategory.id)"
                  :model-value="quickItem(subcategory.id)"
                  :disabled="saving || readOnly"
                  @update:model-value="replaceItem(quickItem(subcategory.id), $event)"
                  @edit="openForm(quickItem(subcategory.id), 'general')"
                />
                <div v-else class="subcategory-total">
                  <span class="app-caption">{{
                    itemSummary(rowItems(subcategory.id).length)
                  }}</span>
                  <strong>{{ formatCurrency(subcategoryTotal(subcategory.id)) }}</strong>
                </div>
                <q-btn
                  v-if="canBreakDownSubcategory(subcategory.id)"
                  flat
                  dense
                  no-caps
                  color="primary"
                  icon-right="chevron_right"
                  :label="t('expenses.planning.breakdownIntoItems')"
                  @click="openItems(subcategory.id, true)"
                />
                <q-btn
                  v-else
                  flat
                  dense
                  no-caps
                  color="primary"
                  icon-right="chevron_right"
                  :label="t('expenses.planning.itemsTitle')"
                  @click="openItems(subcategory.id, false)"
                />
              </template>
            </article>
          </div>
          <template v-if="operation === 'continue' && residualSource">
            <dl class="breakdown-summary">
              <div>
                <dt class="app-caption">{{ t('expenses.planning.original') }}</dt>
                <dd>
                  {{ formatCurrency(itemAnnual(residualSource)) }} / {{ t('dashboard.year') }}
                </dd>
              </div>
              <div>
                <dt class="app-caption">{{ t('expenses.planning.allocated') }}</dt>
                <dd>
                  {{ formatCurrency(continuePreview?.annual.allocated || 0) }} /
                  {{ t('dashboard.year') }}
                </dd>
              </div>
              <div>
                <dt class="app-caption">{{ t('expenses.planning.remaining') }}</dt>
                <dd>{{ formatCurrency(unallocatedAnnual) }} / {{ t('dashboard.year') }}</dd>
              </div>
            </dl>
            <p v-if="continuePreview" class="app-caption">
              {{ t('expenses.planning.historyKept') }}
              {{
                continuePreview.annual.delta > 0
                  ? t('expenses.planning.increase', {
                      amount: formatCurrency(continuePreview.annual.delta),
                    })
                  : t('expenses.planning.unchanged')
              }}
            </p>
            <q-checkbox
              v-if="continuePreview?.annual.delta > 0"
              v-model="confirmedIncrease"
              :label="t('expenses.planning.confirmIncrease')"
              :disable="saving"
            />
          </template>
          <div v-else-if="unallocatedAnnual > 0" class="subcategory-total unallocated-total">
            <span class="app-caption">{{ t('expenses.planning.remaining') }}</span>
            <strong>{{ formatCurrency(unallocatedAnnual) }} / {{ t('dashboard.year') }}</strong>
          </div>
          <div class="configuration-total">
            <div>
              <span class="app-caption">{{ t('expenses.planning.totalEstimate') }}</span>
              <small class="app-caption"
                >{{ formatCurrency(draftTotal) }} / {{ t('dashboard.year') }}</small
              >
            </div>
            <strong>{{ formatCurrency(draftTotal / 12) }} / {{ t('dashboard.month') }}</strong>
          </div>
        </template>

        <template v-else-if="view === 'items'">
          <div class="items-list">
            <div v-for="item in visibleItems" :key="itemKey(item)" class="item-row">
              <div>
                <strong>{{ item.itemName }}</strong>
                <small class="app-caption"
                  >{{ formatCurrency(itemAnnual(item)) }} / {{ t('dashboard.year') }}</small
                >
              </div>
              <q-btn
                flat
                round
                dense
                icon="edit"
                class="touch-icon"
                :aria-label="t('common.edit')"
                @click="openForm(item, 'item')"
              />
            </div>
          </div>
          <q-btn
            outline
            no-caps
            color="primary"
            icon="add"
            class="full-width q-mt-md"
            :label="t('expenses.planning.addItem')"
            :disable="saving || readOnly"
            @click="addItem"
          />
          <div
            v-if="activeSubcategoryRemaining !== null"
            class="subcategory-total unallocated-total"
          >
            <span class="app-caption">{{ t('expenses.planning.remaining') }}</span>
            <strong
              >{{ formatCurrency(activeSubcategoryRemaining) }} / {{ t('dashboard.year') }}</strong
            >
          </div>
          <div class="configuration-total">
            <span class="app-caption">{{ t('expenses.planning.totalEstimate') }}</span>
            <strong
              >{{ formatCurrency(activeSubcategoryTotal) }} / {{ t('dashboard.year') }}</strong
            >
          </div>
        </template>
      </template>

      <template #actions>
        <q-btn flat no-caps :label="t('common.cancel')" :disable="saving" @click="requestClose" />
        <q-btn
          v-if="view === rootView"
          unelevated
          no-caps
          color="primary"
          type="submit"
          :label="t('expenses.planning.saveChanges')"
          :loading="saving"
          :disable="readOnly || !dirty || !canSave"
        />
        <q-btn v-else unelevated no-caps color="primary" :label="t('common.done')" @click="back" />
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import ExpenseEstimateInput from './ExpenseEstimateInput.vue'
import ExpenseForm from './ExpenseForm.vue'
import { defaultExpenseNecessity, getExpenseCategory } from '@/config/expense-categories'
import { useExpensesStore } from '@/stores/expenses-store'
import { formatCurrency } from '@/utils/formatters'
import { createEqualMemberOwnership } from '../../../functions/shared/core/ownership.js'
import { buildMonthlyExpenseSchedule } from '../../../functions/shared/expenses/calculations.js'
import {
  calculateExpenseBreakdown,
  expensePlanningAnnualAmount,
  expensePlanningPreviewState,
  isExhaustedRemainingEstimate,
} from '../../../functions/shared/expenses/planning.js'

const props = defineProps({
  modelValue: Boolean,
  workspaceId: { type: String, required: true },
  categoryId: { type: String, default: '' },
  members: { type: Array, required: true },
  financialYear: { type: Object, default: null },
  mortgages: { type: Array, default: () => [] },
  readOnly: Boolean,
  // Optional operation: 'add' creates subcategories on top of the plan; 'continue' allocates
  // them from the category residual. Both show only subcategories without active expenses.
  operation: { type: String, default: '' },
  // Subcategory whose General estimate 'breakdownSubcategory' opens directly in the items view.
  subcategoryId: { type: String, default: '' },
  // Optional entry view: 'simple' (quick estimate) or 'breakdown'; empty keeps the default.
  initialView: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'saved'])
const { t } = useI18n()
const $q = useQuasar()
const expenses = useExpensesStore()
const view = ref('simple')
const rootView = ref('simple')
const draftItems = ref([])
const baseline = ref(null)
const dirty = ref(false)
const saving = ref(false)
const editingKey = ref('')
const editingKind = ref('item')
// View to restore after ExpenseForm closes; the discard confirmation keeps its own.
const returnView = ref('simple')
const discardReturnView = ref('simple')
const activeSubcategoryId = ref('')
const breakingDownSourceId = ref('')
const subcategoryBreakdowns = ref(new Map())
// A new item lives outside the draft until ExpenseForm accepts it, so cancelling leaves no trace.
const pendingItem = ref(null)
const startedFromSimple = ref(false)
const dirtyBeforeBreakdown = ref(false)
const confirmedIncrease = ref(false)
let temporaryId = 0

const category = computed(() => getExpenseCategory(props.categoryId))
const activeItems = computed(() =>
  draftItems.value.filter((item) => !item.archived && !isExhaustedRemainingEstimate(item)),
)
const simpleItem = computed(() => activeItems.value.find((item) => item.entryMode === 'simple'))
const editingItem = computed(() =>
  pendingItem.value && itemKey(pendingItem.value) === editingKey.value
    ? pendingItem.value
    : draftItems.value.find((item) => itemKey(item) === editingKey.value),
)
const panelTitle = computed(() => {
  if (view.value === 'items') return subcategoryName(activeSubcategoryId.value)
  return category.value ? t(category.value.nameKey) : ''
})
const panelContext = computed(() => {
  if (view.value === 'items' && category.value) return t(category.value.nameKey)
  if (view.value === 'breakdown' && props.operation === 'add') {
    return t('expenses.planning.addSubcategory')
  }
  if (view.value === 'breakdown' && props.operation === 'continue') {
    return t('expenses.planning.continueBreakdown')
  }
  return ''
})
const panelIcon = computed(() => category.value?.icon || 'category')
const visibleItems = computed(() =>
  itemsForSubcategory(activeSubcategoryId.value).filter(
    (item) =>
      itemKey(item) !== breakingDownSourceId.value &&
      !item.isRemainingEstimate &&
      !isEmptyImplicitGeneral(item),
  ),
)
const activeSubcategoryRemaining = computed(() => {
  const source = draftItems.value.find((item) => item.id === breakingDownSourceId.value)
  if (!source) return null
  const allocated = visibleItems.value.filter((item) => item._new)
  if (!allocated.length) return expensePlanningAnnualAmount([source])
  return calculateExpenseBreakdown(source, allocated).annual.remaining
})
const activeSubcategoryTotal = computed(() => {
  const items = itemsForSubcategory(activeSubcategoryId.value)
  const source = draftItems.value.find((item) => item.id === breakingDownSourceId.value)
  const allocated = visibleItems.value.filter((item) => item._new)
  if (!source || !allocated.length) return expensePlanningAnnualAmount(items)
  // Items already in the subcategory are unaffected; the source and new items follow the breakdown.
  const untouched = items.filter((item) => item !== source && !allocated.includes(item))
  return (
    expensePlanningAnnualAmount(untouched) +
    calculateExpenseBreakdown(source, allocated).annual.total
  )
})
const additiveOperation = computed(() => ['add', 'continue'].includes(props.operation))
// Existing subcategories are kept as they are; these operations only create new ones.
const visibleSubcategories = computed(() =>
  additiveOperation.value
    ? category.value.suggestions.filter(
        ({ id }) => !activeItems.value.some((item) => !item._new && item.subcategoryId === id),
      )
    : category.value?.suggestions || [],
)
const newItems = computed(() => activeItems.value.filter((item) => item._new))
const residualSource = computed(() =>
  props.operation === 'continue'
    ? activeItems.value.find((item) => !item._new && isCategoryResidual(item))
    : null,
)
// Same month-by-month allocation the breakdownExpense operation applies on save.
const continuePreview = computed(() =>
  residualSource.value && newItems.value.length
    ? calculateExpenseBreakdown(residualSource.value, newItems.value)
    : null,
)
const detailedItems = computed(() =>
  activeItems.value.filter((item) => item.entryMode === 'detailed'),
)
/** Category estimate not yet assigned to a subcategory: the simple total or its residual. */
const unallocatedAnnual = computed(() => {
  if (residualSource.value) {
    return continuePreview.value
      ? continuePreview.value.annual.remaining
      : expensePlanningAnnualAmount([residualSource.value])
  }
  if (simpleItem.value) {
    if (!detailedItems.value.length) return expensePlanningAnnualAmount([simpleItem.value])
    return calculateExpenseBreakdown(simpleItem.value, detailedItems.value).annual.remaining
  }
  return expensePlanningAnnualAmount(activeItems.value.filter(isCategoryResidual))
})
const canReturnToSimple = computed(
  () =>
    view.value === 'breakdown' &&
    startedFromSimple.value &&
    !draftItems.value.some((item) => item._new && item.entryMode === 'detailed'),
)
const canSave = computed(() => {
  if (props.operation === 'continue') {
    const preview = continuePreview.value
    return Boolean(preview) && (preview.annual.delta <= 0 || confirmedIncrease.value)
  }
  if (props.operation === 'add') return newItems.value.length > 0
  return !(rootView.value === 'breakdown' && simpleItem.value && !detailedItems.value.length)
})
const draftTotal = computed(() => {
  if (continuePreview.value) {
    const untouched = activeItems.value.filter(
      (item) => !item._new && item !== residualSource.value,
    )
    return expensePlanningAnnualAmount(untouched) + continuePreview.value.annual.total
  }
  if (!simpleItem.value) return expensePlanningAnnualAmount(activeItems.value)
  const detailed = activeItems.value.filter((item) => item.entryMode === 'detailed')
  if (!detailed.length) return expensePlanningAnnualAmount([simpleItem.value])
  return calculateExpenseBreakdown(simpleItem.value, detailed).annual.total
})

watch(
  () => continuePreview.value?.annual.delta,
  () => {
    confirmedIncrease.value = false
  },
)

watch(
  () => props.modelValue,
  (open) => {
    if (open) seed()
  },
  { immediate: true },
)

function seed() {
  const source = expenses.itemsForCategory(props.categoryId)
  draftItems.value = source.map(cloneItem)
  baseline.value = expensePlanningPreviewState(source, expenses.config)
  rootView.value = source.some((item) => item.entryMode === 'simple' && !item.archived)
    ? 'simple'
    : 'breakdown'
  view.value = rootView.value
  dirty.value = false
  subcategoryBreakdowns.value = new Map()
  pendingItem.value = null
  startedFromSimple.value = false
  breakingDownSourceId.value = ''
  confirmedIncrease.value = false
  if (additiveOperation.value) {
    rootView.value = 'breakdown'
    view.value = 'breakdown'
  }
  // The items view becomes the root so Save is available there; the General keeps its ID and
  // becomes (or stays) the subcategory residual through subcategoryBreakdowns.
  if (
    props.operation === 'breakdownSubcategory' &&
    subcategoryBreakdownSource(props.subcategoryId)
  ) {
    rootView.value = 'items'
    openItems(props.subcategoryId, true)
  }
  // 'simple' is already the root view of a simple category; only breakdown needs a transition.
  if (props.initialView === 'breakdown' && rootView.value === 'simple' && !props.readOnly) {
    beginCategoryBreakdown()
  }
}

function cloneItem(item) {
  return {
    ...item,
    estimate: item.estimate ? { ...item.estimate } : null,
    monthlyAmounts: item.monthlyAmounts ? { ...item.monthlyAmounts } : null,
    ownership: item.ownership
      ? { ...item.ownership, shares: item.ownership.shares.map((share) => ({ ...share })) }
      : null,
  }
}

function itemKey(item) {
  return item.id || item._clientId
}

function itemsForSubcategory(subcategoryId) {
  return activeItems.value.filter((item) => item.subcategoryId === subcategoryId)
}

function isCategoryResidual(item) {
  return item.isRemainingEstimate && (item.remainingEstimateLevel || 'category') === 'category'
}

/** Items that belong to a subcategory row; category-level estimates are shown separately. */
function rowItems(subcategoryId) {
  return itemsForSubcategory(subcategoryId).filter(
    (item) => item.entryMode !== 'simple' && !isCategoryResidual(item),
  )
}

function isEmptyImplicitGeneral(item) {
  return Boolean(item._new && item._implicitGeneral && itemAnnual(item) === 0)
}

function subcategorySelected(subcategoryId) {
  return rowItems(subcategoryId).length > 0
}

function persistedSubcategory(subcategoryId) {
  return rowItems(subcategoryId).some((item) => !item._new)
}

function quickItem(subcategoryId) {
  const items = rowItems(subcategoryId).filter((item) => !item.isRemainingEstimate)
  return items.length === 1 && items[0].itemName.toLowerCase() === 'general' ? items[0] : null
}

function canBreakDownSubcategory(subcategoryId) {
  return Boolean(quickItem(subcategoryId))
}

function toggleSubcategory(subcategory, selected) {
  if (selected) {
    draftItems.value.push(createDraftItem(subcategory.id, 'General', true))
  } else {
    draftItems.value = draftItems.value.filter(
      (item) => item.subcategoryId !== subcategory.id || !item._new,
    )
  }
  dirty.value = true
}

function createDraftItem(subcategoryId, itemName = '', implicitGeneral = false) {
  const suggestion = category.value.suggestions.find((item) => item.id === subcategoryId)
  const estimate = { amount: 0, frequency: suggestion?.defaults.frequency || 'monthly' }
  return {
    _clientId: `draft-${++temporaryId}`,
    _new: true,
    _implicitGeneral: implicitGeneral,
    categoryId: category.value.id,
    subcategoryId,
    itemName,
    notes: '',
    estimate,
    monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
    variability: suggestion?.defaults.variability || 'variable',
    recurrence: suggestion?.defaults.recurrence || 'recurring',
    necessity: defaultExpenseNecessity(category.value.id, subcategoryId),
    ownership: createEqualMemberOwnership(props.members.map((member) => member.id)),
    entryMode: 'detailed',
    liabilityId: null,
  }
}

function replaceItem(previous, next) {
  const key = itemKey(previous)
  draftItems.value = draftItems.value.map((item) =>
    itemKey(item) === key
      ? { ...item, ...next, id: item.id, _clientId: item._clientId, _new: item._new }
      : item,
  )
  dirty.value = true
}

function beginCategoryBreakdown() {
  dirtyBeforeBreakdown.value = dirty.value
  rootView.value = 'breakdown'
  view.value = 'breakdown'
  startedFromSimple.value = true
  dirty.value = true
}

function openItems(subcategoryId, breakdown) {
  activeSubcategoryId.value = subcategoryId
  const source = breakdown ? subcategoryBreakdownSource(subcategoryId) : null
  breakingDownSourceId.value = source?.id || ''
  view.value = 'items'
}

/** Persisted General that new items consume: the generic estimate or its subcategory residual. */
function subcategoryBreakdownSource(subcategoryId) {
  const general = quickItem(subcategoryId)
  if (general) return general._new ? null : general
  return (
    itemsForSubcategory(subcategoryId).find(
      (item) =>
        !item._new &&
        !item.liabilityId &&
        item.isRemainingEstimate &&
        item.remainingEstimateLevel === 'subcategory',
    ) || null
  )
}

function addItem() {
  pendingItem.value = createDraftItem(activeSubcategoryId.value)
  openForm(pendingItem.value, 'item')
}

function commitPendingItem(payload) {
  const item = { ...pendingItem.value, ...payload }
  pendingItem.value = null
  // An untouched General selected only to reach the items view is not persisted.
  draftItems.value = draftItems.value.filter(
    (candidate) =>
      !(candidate.subcategoryId === item.subcategoryId && isEmptyImplicitGeneral(candidate)),
  )
  draftItems.value.push(item)
  if (breakingDownSourceId.value) {
    const ids = new Set(subcategoryBreakdowns.value.get(breakingDownSourceId.value) || [])
    ids.add(item._clientId)
    subcategoryBreakdowns.value.set(breakingDownSourceId.value, [...ids])
  }
  dirty.value = true
}

function openForm(item, kind) {
  editingKey.value = itemKey(item)
  editingKind.value = kind
  returnView.value = view.value
  view.value = 'form'
}

function acceptForm(payload) {
  if (pendingItem.value && itemKey(pendingItem.value) === editingKey.value) {
    commitPendingItem(payload)
  } else replaceItem(editingItem.value, payload)
  returnFromForm()
}

function returnFromForm() {
  view.value = returnView.value
  editingKey.value = ''
  pendingItem.value = null
}

function back() {
  if (canReturnToSimple.value) {
    rootView.value = 'simple'
    view.value = 'simple'
    startedFromSimple.value = false
    // Returning before selecting anything undoes only the view switch.
    dirty.value = dirtyBeforeBreakdown.value
    return
  }
  if (view.value === 'items') {
    view.value = 'breakdown'
    breakingDownSourceId.value = ''
    return
  }
  view.value = rootView.value
}

function itemAnnual(item) {
  return expensePlanningAnnualAmount([item])
}

function subcategoryTotal(subcategoryId) {
  return expensePlanningAnnualAmount(rowItems(subcategoryId))
}

function subcategoryName(subcategoryId) {
  const definition = category.value?.suggestions.find((item) => item.id === subcategoryId)
  return definition ? t(definition.nameKey) : ''
}

function itemSummary(count) {
  return t('expenses.itemSummary', {
    count,
    items: t(count === 1 ? 'expenses.itemName' : 'expenses.itemNamePlural'),
  })
}

function sanitizedItem(item) {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !key.startsWith('_')))
}

// Enter inside an input submits the form: only the root view may persist, and only
// under the same conditions as its Save button.
function submit() {
  if (view.value === rootView.value) save()
}

async function save() {
  if (saving.value || props.readOnly || !dirty.value || !canSave.value) return
  saving.value = true
  try {
    if (props.operation === 'continue') {
      // Only new items are sent: the residual is consumed by the existing breakdown operation.
      await expenses.planMutation(
        props.workspaceId,
        'breakdownExpense',
        { expected: baseline.value, items: newItems.value.map(sanitizedItem) },
        residualSource.value.id,
      )
      emit('saved')
      close()
      return
    }
    await expenses.planMutation(props.workspaceId, 'saveExpenseCategoryConfiguration', {
      categoryId: props.categoryId,
      expected: baseline.value,
      items: draftItems.value.map((item) => ({
        ...sanitizedItem(item),
        ...(item._clientId ? { clientId: item._clientId } : {}),
      })),
      categoryBreakdownSourceId:
        simpleItem.value && rootView.value === 'breakdown' ? simpleItem.value.id : null,
      subcategoryBreakdowns: [...subcategoryBreakdowns.value].map(([sourceId, clientIds]) => ({
        sourceId,
        clientIds,
      })),
    })
    emit('saved')
    close()
  } catch (error) {
    $q.notify({ type: 'negative', message: t('expenses.errors.save'), caption: error.message })
  } finally {
    saving.value = false
  }
}

function requestClose() {
  if (saving.value || view.value === 'discard') return
  if (dirty.value) {
    discardReturnView.value = view.value
    view.value = 'discard'
  } else close()
}

function cancelDiscard() {
  view.value = discardReturnView.value
}

function close() {
  emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
.dialog-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-right: 2.75rem;
}

.touch-icon {
  min-width: var(--touch-target-min);
  min-height: var(--touch-target-min);
}

.breakdown-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
  margin: var(--space-4) 0 var(--space-2);
}

.breakdown-summary dd {
  margin: 0;
  font-weight: var(--font-weight-semibold);
}

.dialog-title > .q-icon {
  font-size: 1.5rem;
}

.dialog-title h2 {
  padding-right: 0 !important;
}

.dialog-title small {
  display: block;
  margin-top: var(--space-1);
}

.subcategory-list,
.items-list {
  display: grid;
  gap: var(--space-3);
}

.subcategory-row {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.subcategory-row:not(.selected) {
  padding-block: var(--space-1);
}

.subcategory-row.selected {
  border-color: var(--color-primary);
}

.subcategory-total,
.configuration-total,
.item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.configuration-total > div {
  display: grid;
  gap: var(--space-1);
}

.unallocated-total {
  margin-top: var(--space-3);
}

.configuration-total {
  margin-top: var(--space-5);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-line);
}

.item-row {
  min-height: var(--touch-target-min);
  padding-block: var(--space-2);
  border-bottom: 1px solid var(--color-line);
}

.item-row > div {
  display: grid;
  gap: var(--space-1);
}
</style>
