<template>
  <q-dialog :model-value="modelValue" persistent @update:model-value="!$event && requestClose()">
    <ExpenseForm
      v-if="view === 'form' && editingItem"
      :category="category"
      :expense="editingItem"
      :members="members"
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
      v-else-if="category"
      :title="panelTitle"
      :subtitle="panelContext"
      :cancel-label="t('common.cancel')"
      width="42rem"
      :disabled="saving"
      @cancel="requestClose"
      @submit="submit"
    >
      <template v-if="canReturnToSimple" #leading>
        <q-btn
          flat
          round
          icon="arrow_back"
          :aria-label="t('common.back')"
          :disable="saving"
          @click="back"
        />
      </template>

      <template v-if="view === 'simple' && simpleItem">
        <h3 class="app-section-label config-label">{{ t('expenses.simpleTotal') }}</h3>
        <ExpenseEstimateInput
          :model-value="simpleItem"
          :disabled="saving || readOnly"
          @update:model-value="replaceItem(simpleItem, $event)"
          @edit="openForm(simpleItem, 'simple')"
        />
        <div class="config-secondary-action">
          <q-btn
            flat
            no-caps
            color="primary"
            icon="call_split"
            :disable="readOnly"
            :label="t('expenses.planning.breakdown')"
            @click="beginCategoryBreakdown"
          />
        </div>
      </template>

      <template v-else-if="view === 'breakdown'">
        <p v-if="!subcategoryItemOperation" class="app-body config-intro">
          {{ t('expenses.planning.simpleEstimateHelp') }}
        </p>
        <h3
          v-if="!subcategoryItemOperation"
          ref="breakdownStart"
          class="app-section-label config-label"
        >
          {{ t('expenses.planning.selectSubcategories') }}
        </h3>
        <div class="config-list">
          <article
            v-for="subcategory in visibleSubcategories"
            :key="subcategory.id"
            class="config-row"
          >
            <q-checkbox
              :model-value="subcategorySelected(subcategory.id)"
              :disable="saving || persistedSubcategory(subcategory.id)"
              :label="t(subcategory.nameKey)"
              class="config-row__check"
              @update:model-value="toggleSubcategory(subcategory, $event)"
            />
            <div v-if="subcategorySelected(subcategory.id)" class="config-row__detail">
              <ExpenseEstimateInput
                v-if="quickItem(subcategory.id)"
                :model-value="quickItem(subcategory.id)"
                :disabled="saving || readOnly"
                :compact="!subcategoryItemOperation"
                @update:model-value="replaceItem(quickItem(subcategory.id), $event)"
                @edit="openForm(quickItem(subcategory.id), 'estimate')"
              />
              <div v-else class="config-value">
                <span class="app-caption">{{ itemSummary(rowItems(subcategory.id).length) }}</span>
                <span class="config-value__inline">
                  <strong class="app-row-value">{{
                    formatCurrency(subcategoryTotal(subcategory.id))
                  }}</strong>
                  <span class="app-caption">/ {{ t('dashboard.year') }}</span>
                </span>
              </div>
              <template v-if="subcategoryItemOperation">
                <!-- Level 2 keeps its existing item-breakdown operation. -->
                <q-btn
                  flat
                  dense
                  no-caps
                  color="primary"
                  class="config-row__action"
                  :aria-expanded="String(expandedSubcategoryId === subcategory.id)"
                  :aria-controls="`config-items-${subcategory.id}`"
                  @click="toggleExpanded(subcategory.id)"
                >
                  <span>{{ t('expenses.planning.itemsTitle') }}</span>
                  <q-icon
                    name="expand_more"
                    class="config-row__chevron"
                    :class="{
                      'config-row__chevron--open': expandedSubcategoryId === subcategory.id,
                    }"
                  />
                </q-btn>
                <q-slide-transition>
                  <div
                    v-if="expandedSubcategoryId === subcategory.id"
                    :id="`config-items-${subcategory.id}`"
                    class="config-items"
                  >
                    <div
                      v-for="item in listedItems(subcategory.id)"
                      :key="itemKey(item)"
                      class="config-item config-items__row"
                    >
                      <span class="config-item__copy">
                        <strong class="app-row-title">{{ item.itemName }}</strong>
                        <span class="app-caption"
                          >{{ formatCurrency(itemAnnual(item)) }} / {{ t('dashboard.year') }}</span
                        >
                      </span>
                      <span class="config-item__actions">
                        <q-btn
                          flat
                          round
                          icon="edit"
                          :aria-label="t('common.edit')"
                          :disable="saving"
                          @click="openForm(item, 'item')"
                        />
                        <!-- Only an unsaved item can leave the draft; saved ones are managed from their row. -->
                        <q-btn
                          v-if="item._new"
                          flat
                          round
                          icon="close"
                          :aria-label="t('common.removeFromBreakdown')"
                          :disable="saving || readOnly"
                          @click="removeDraftItems([item._clientId])"
                        >
                          <q-tooltip>{{ t('common.removeFromBreakdown') }}</q-tooltip>
                        </q-btn>
                      </span>
                    </div>
                    <div
                      v-if="subcategoryRemaining(subcategory.id) !== null"
                      class="config-value config-items__row"
                    >
                      <span class="app-caption">{{ t('expenses.planning.unclassified') }}</span>
                      <span class="config-value__inline">
                        <strong class="app-row-value">{{
                          formatCurrency(subcategoryRemaining(subcategory.id))
                        }}</strong>
                        <span class="app-caption">/ {{ t('dashboard.year') }}</span>
                      </span>
                    </div>
                    <div class="config-item-actions">
                      <q-btn
                        v-if="consumableSource(subcategory.id)"
                        flat
                        dense
                        no-caps
                        color="primary"
                        icon="call_split"
                        :label="
                          quickItem(subcategory.id)
                            ? t('expenses.planning.breakdownIntoItems')
                            : t('expenses.planning.continueBreakdown')
                        "
                        :disable="saving || readOnly"
                        @click="addItem(subcategory.id, true)"
                      />
                      <q-btn
                        flat
                        dense
                        no-caps
                        color="primary"
                        icon="add"
                        :label="t('expenses.planning.addItem')"
                        :disable="saving || readOnly"
                        @click="addItem(subcategory.id, false)"
                      />
                    </div>
                  </div>
                </q-slide-transition>
              </template>
            </div>
          </article>
        </div>

        <article v-if="reusedUnclassified && !additiveOperation" class="config-row">
          <q-checkbox
            :model-value="true"
            disable
            :label="t('expenses.suggestions.unclassified')"
            class="config-row__check"
          />
          <div class="config-row__detail">
            <ExpenseEstimateInput
              :model-value="reusedUnclassified"
              :disabled="saving || readOnly"
              compact
              @update:model-value="replaceItem(reusedUnclassified, $event)"
              @edit="openForm(reusedUnclassified, 'estimate')"
            />
          </div>
        </article>

        <BreakdownSummary
          v-model:confirmed="confirmedIncrease"
          :detail="Boolean(breakdownReview)"
          :remaining-row="unallocatedAnnual > 0 && !reusedUnclassified"
          :original="breakdownReview?.original || 0"
          :allocated="breakdownReview?.allocated || 0"
          :remaining="breakdownReview ? breakdownReview.remaining : unallocatedAnnual"
          :delta="breakdownReview?.delta || 0"
          :total="draftTotal"
          :allocated-label="t('expenses.planning.allocated')"
          :unchanged-text="t('expenses.planning.unchanged')"
          :increase-text="
            t('expenses.planning.increase', {
              amount: formatCurrency(breakdownReview?.delta || 0),
            })
          "
          :disabled="saving"
        />
      </template>

      <template #actions>
        <div class="primary-actions">
          <q-btn
            outline
            no-caps
            :label="t('common.cancel')"
            :disable="saving"
            @click="requestClose"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            type="submit"
            :label="t('expenses.planning.saveChanges')"
            :loading="saving"
            :disable="readOnly || !canPersist"
          />
        </div>
      </template>
    </AppFormDialog>

    <AppConfirmDialog
      v-model="gateDialog"
      :title="t(`expenses.planning.breakdownTracking.${gate}.title`)"
      :cancel-label="t('common.cancel')"
      :confirm-label="t(`expenses.planning.breakdownTracking.${gate}.action`)"
      @confirm="confirmGate"
    >
      <p>{{ t(`expenses.planning.breakdownTracking.${gate}.message`) }}</p>
      <p v-if="gate === 'warn'">{{ t('expenses.planning.breakdownTracking.warn.detail') }}</p>
    </AppConfirmDialog>
  </q-dialog>
</template>

<script setup>
import { simpleCategoryItem, UNCLASSIFIED_NAME } from '../../../functions/shared/core/breakdown.js'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { useRouter } from 'vue-router'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import BreakdownSummary from '@/components/financial/BreakdownSummary.vue'
import ExpenseEstimateInput from './ExpenseEstimateInput.vue'
import ExpenseForm from './ExpenseForm.vue'
import {
  defaultExpenseNecessity,
  getExpenseCategory,
  unclassifiedSubcategoryId,
} from '@/config/expense-categories'
import { useExpensesStore } from '@/stores/expenses-store'
import { useExpenseTrackingStore } from '@/stores/expense-tracking-store'
import { dateInFinancialTimeZone } from '../../../functions/shared/core/dates.js'
import {
  BREAKDOWN_GATE,
  expenseBreakdownGateForSources,
} from '../../../functions/shared/expenses/breakdown-gate.js'
import { formatCurrency } from '@/utils/formatters'
import {
  cloneOwnershipAllocation,
  createEqualMemberOwnership,
} from '../../../functions/shared/core/ownership.js'
import { buildMonthlyExpenseSchedule } from '../../../functions/shared/expenses/calculations.js'
import {
  calculateExpenseBreakdown,
  expensePlanningAnnualAmount,
  isEmptyUnclassified,
} from '../../../functions/shared/expenses/planning.js'
import { categoryPreviewState } from '../../../functions/shared/core/breakdown.js'

const props = defineProps({
  modelValue: Boolean,
  workspaceId: { type: String, required: true },
  categoryId: { type: String, default: '' },
  members: { type: Array, required: true },
  readOnly: Boolean,
  // Optional operation: 'add' creates subcategories on top of the plan; 'continue' allocates
  // them from the category residual. Both show only subcategories without active expenses.
  operation: { type: String, default: '' },
  // Subcategory that 'breakdownSubcategory' opens expanded in the breakdown view.
  subcategoryId: { type: String, default: '' },
  // Optional entry view: 'simple' (quick estimate) or 'breakdown'; empty keeps the default.
  initialView: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'saved'])
const { t } = useI18n()
const $q = useQuasar()
const expenses = useExpensesStore()
const trackingStore = useExpenseTrackingStore()
const router = useRouter()
// Tracker state of the breakdown sources: 'block' sends the user to Monthly Summary, 'warn' asks first.
const gateDialog = ref(false)
const gate = ref(BREAKDOWN_GATE.warn)
const view = ref('simple')
const rootView = ref('simple')
const draftItems = ref([])
const baseline = ref(null)
const dirty = ref(false)
const saving = ref(false)
const editingKey = ref('')
const editingKind = ref('item')
const returnView = ref('simple')
// Single accordion state: expanding or collapsing never touches the draft.
const expandedSubcategoryId = ref('')
const subcategoryBreakdowns = ref(new Map())
// A new item lives outside the draft until ExpenseForm accepts it, so cancelling leaves no trace.
const pendingItem = ref(null)
// Source a pending item consumes ('' for additive items), fixed when the action is chosen.
const pendingSourceId = ref('')
const breakdownStart = ref(null)
let savedScrollTop = 0
const startedFromSimple = ref(false)
const dirtyBeforeBreakdown = ref(false)
const confirmedIncrease = ref(false)
let temporaryId = 0

const category = computed(() => getExpenseCategory(props.categoryId))
const activeItems = computed(() =>
  // A new draft stays visible at zero while it is being edited; only persisted ones are hidden.
  draftItems.value.filter((item) => !item.archived && (item._new || !isEmptyUnclassified(item))),
)
const simpleItem = computed(() => simpleCategoryItem(activeItems.value))
// The simple estimate being broken down stays the source once subcategories join it in the draft.
const simpleSource = computed(
  () => simpleItem.value || activeItems.value.find((item) => item.entryMode === 'simple') || null,
)
const editingItem = computed(() =>
  pendingItem.value && itemKey(pendingItem.value) === editingKey.value
    ? pendingItem.value
    : draftItems.value.find((item) => itemKey(item) === editingKey.value),
)
const panelTitle = computed(() => (category.value ? t(category.value.nameKey) : ''))
const panelContext = computed(() => {
  if (view.value === 'breakdown' && props.operation === 'add') {
    return t('expenses.planning.addSubcategory')
  }
  if (view.value === 'breakdown' && props.operation === 'continue') {
    return t('expenses.planning.continueBreakdown')
  }
  return ''
})
const additiveOperation = computed(() => ['add', 'continue'].includes(props.operation))
const subcategoryItemOperation = computed(() => props.operation === 'breakdownSubcategory')
// Existing subcategories are kept as they are; these operations only create new ones.
// Unclassified is never created here: its item always exists in Planning and is reused.
const visibleSubcategories = computed(() => {
  const selectable = (category.value?.suggestions || []).filter(
    ({ id }) => id !== unclassifiedSubcategoryId(props.categoryId),
  )
  // Breaking down one subcategory shows only that subcategory.
  if (subcategoryItemOperation.value)
    return selectable.filter(({ id }) => id === props.subcategoryId)
  return additiveOperation.value
    ? selectable.filter(
        ({ id }) => !activeItems.value.some((item) => !item._new && item.subcategoryId === id),
      )
    : selectable
})
// Category Unclassified that was empty when the dialog opened: it stays editable here so a new
// budget reuses the item instead of creating another one.
const reusedUnclassifiedKey = ref('')
const reusedUnclassified = computed(() =>
  reusedUnclassifiedKey.value
    ? draftItems.value.find((item) => itemKey(item) === reusedUnclassifiedKey.value) || null
    : null,
)
// Estimates selected and left at zero are explicit plans: they are saved like any other new item.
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
  if (simpleSource.value) {
    if (!detailedItems.value.length) return expensePlanningAnnualAmount([simpleSource.value])
    return calculateExpenseBreakdown(simpleSource.value, detailedItems.value).annual.remaining
  }
  return expensePlanningAnnualAmount(activeItems.value.filter(isCategoryResidual))
})
const canReturnToSimple = computed(
  () =>
    view.value === 'breakdown' &&
    startedFromSimple.value &&
    !draftItems.value.some((item) => item._new && item.entryMode === 'detailed'),
)
/**
 * One review per breakdown operation, always against its own scope: the category residual
 * (Continue), the simple estimate (initial breakdown) or the subcategory sources being consumed.
 * Same canonical preview the backend applies; null while nothing is allocated yet.
 */
const breakdownReview = computed(() => {
  const previews = []
  if (continuePreview.value) previews.push(continuePreview.value.annual)
  else if (simpleSource.value && rootView.value === 'breakdown' && detailedItems.value.length) {
    previews.push(calculateExpenseBreakdown(simpleSource.value, detailedItems.value).annual)
  }
  for (const [sourceId, clientIds] of subcategoryBreakdowns.value) {
    const source = draftItems.value.find((item) => item.id === sourceId)
    const allocated = draftItems.value.filter((item) => clientIds.includes(item._clientId))
    if (source && allocated.length)
      previews.push(calculateExpenseBreakdown(source, allocated).annual)
  }
  if (!previews.length) return null
  const sum = (key) => previews.reduce((total, annual) => total + annual[key], 0)
  return {
    original: sum('original'),
    allocated: sum('allocated'),
    remaining: sum('remaining'),
    delta: sum('delta'),
  }
})
const canSave = computed(() => {
  const review = breakdownReview.value
  if (props.operation === 'continue') {
    return Boolean(review) && (review.delta <= 0 || confirmedIncrease.value)
  }
  if (review && review.delta > 0 && !confirmedIncrease.value) return false
  if (props.operation === 'add') return activeItems.value.some((item) => item._new)
  return !(rootView.value === 'breakdown' && simpleSource.value && !detailedItems.value.length)
})
// A new category starts with a pending value: accepting it as is (zero) is a valid save.
const hasPendingValue = computed(() => draftItems.value.some((item) => item.valuePending))
const canPersist = computed(() => (dirty.value || hasPendingValue.value) && canSave.value)
const draftTotal = computed(() => {
  if (continuePreview.value) {
    const untouched = activeItems.value.filter(
      (item) => !item._new && item !== residualSource.value,
    )
    return expensePlanningAnnualAmount(untouched) + continuePreview.value.annual.total
  }
  if (!simpleSource.value) return breakdownAwareAnnual(activeItems.value)
  const detailed = activeItems.value.filter((item) => item.entryMode === 'detailed')
  if (!detailed.length) return expensePlanningAnnualAmount([simpleSource.value])
  return calculateExpenseBreakdown(simpleSource.value, detailed).annual.total
})

watch(
  () => breakdownReview.value?.delta,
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
  baseline.value = categoryPreviewState(source, expenses.config)
  reusedUnclassifiedKey.value =
    source.find((item) => isCategoryResidual(item) && !item.archived && isEmptyUnclassified(item))
      ?.id || ''
  rootView.value = source.some((item) => item.entryMode === 'simple' && !item.archived)
    ? 'simple'
    : 'breakdown'
  view.value = rootView.value
  dirty.value = false
  subcategoryBreakdowns.value = new Map()
  pendingItem.value = null
  pendingSourceId.value = ''
  expandedSubcategoryId.value = ''
  startedFromSimple.value = false
  confirmedIncrease.value = false
  if (additiveOperation.value) {
    rootView.value = 'breakdown'
    view.value = 'breakdown'
  }
  // The subcategory opens expanded in the breakdown; its Unclassified is consumed through
  // subcategoryBreakdowns by the items added to it.
  if (
    props.operation === 'breakdownSubcategory' &&
    subcategoryBreakdownSource(props.subcategoryId)
  ) {
    rootView.value = 'breakdown'
    view.value = 'breakdown'
    expandedSubcategoryId.value = props.subcategoryId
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
  return item.isUnclassified && item.unclassifiedLevel === 'category'
}

/** Items that belong to a subcategory row; category-level estimates are shown separately. */
function rowItems(subcategoryId) {
  return itemsForSubcategory(subcategoryId).filter(
    (item) => item.entryMode !== 'simple' && !isCategoryResidual(item),
  )
}

/** A subcategory estimate selected only to reach the items view, still untouched. */
function isEmptyEstimate(item) {
  return Boolean(item._new && item.isUnclassified && itemAnnual(item) === 0)
}

function subcategorySelected(subcategoryId) {
  return rowItems(subcategoryId).length > 0
}

function persistedSubcategory(subcategoryId) {
  return rowItems(subcategoryId).some((item) => !item._new)
}

/** The estimate of a subcategory that holds nothing else: edited inline, not as an item list. */
function quickItem(subcategoryId) {
  const items = rowItems(subcategoryId)
  return items.length === 1 && items[0].isUnclassified ? items[0] : null
}

/** Persisted source already consumed by draft items of the subcategory, if any. */
function activeBreakdownSource(subcategoryId) {
  for (const sourceId of subcategoryBreakdowns.value.keys()) {
    const source = activeItems.value.find((item) => item.id === sourceId)
    if (source?.subcategoryId === subcategoryId) return source
  }
  return null
}

/** Source that "Break down" / "Continue breakdown" consumes; null when only adding applies. */
function consumableSource(subcategoryId) {
  return activeBreakdownSource(subcategoryId) || subcategoryBreakdownSource(subcategoryId)
}

/** Items listed inside the expanded subcategory; its source is shown as the remaining row. */
function listedItems(subcategoryId) {
  const source = consumableSource(subcategoryId)
  const quick = quickItem(subcategoryId)
  return rowItems(subcategoryId).filter(
    (item) => item !== source && item !== quick && !item.isUnclassified,
  )
}

/** Unallocated part of the subcategory source; hidden while the generic input represents it. */
function subcategoryRemaining(subcategoryId) {
  if (quickItem(subcategoryId)) return null
  const source = consumableSource(subcategoryId)
  if (!source) return null
  const consumers = breakdownConsumers(source)
  return consumers.length
    ? calculateExpenseBreakdown(source, consumers).annual.remaining
    : itemAnnual(source)
}

function breakdownConsumers(source) {
  const clientIds = subcategoryBreakdowns.value.get(source.id) || []
  return activeItems.value.filter((item) => clientIds.includes(item._clientId))
}

/** Annual total where each consumed source and its new items follow the canonical breakdown. */
function breakdownAwareAnnual(items) {
  const covered = new Set()
  let total = 0
  for (const sourceId of subcategoryBreakdowns.value.keys()) {
    const source = items.find((item) => item.id === sourceId)
    const consumers = source ? breakdownConsumers(source) : []
    if (!consumers.length) continue
    total += calculateExpenseBreakdown(source, consumers).annual.total
    covered.add(source)
    consumers.forEach((item) => covered.add(item))
  }
  return total + expensePlanningAnnualAmount(items.filter((item) => !covered.has(item)))
}

function toggleExpanded(subcategoryId) {
  expandedSubcategoryId.value = expandedSubcategoryId.value === subcategoryId ? '' : subcategoryId
}

function toggleSubcategory(subcategory, selected) {
  if (selected) {
    // Estimates of a breakdown come from the category estimate: they inherit its ownership.
    const source = simpleSource.value || residualSource.value
    draftItems.value.push(createDraftItem(subcategory.id, true, source))
  } else {
    removeDraftItems(
      draftItems.value
        .filter((item) => item.subcategoryId === subcategory.id && item._new)
        .map((item) => item._clientId),
    )
    if (expandedSubcategoryId.value === subcategory.id) expandedSubcategoryId.value = ''
  }
  dirty.value = true
}

/** Takes unsaved items out of the local draft; the residual and the preview derive from it. */
function removeDraftItems(clientIds) {
  const removed = new Set(clientIds)
  draftItems.value = draftItems.value.filter((item) => !(item._new && removed.has(item._clientId)))
  for (const [sourceId, ids] of subcategoryBreakdowns.value) {
    const kept = ids.filter((id) => !removed.has(id))
    if (kept.length) subcategoryBreakdowns.value.set(sourceId, kept)
    else subcategoryBreakdowns.value.delete(sourceId)
  }
  dirty.value = true
}

/**
 * `source`: the estimate this item is allocated from; it keeps the source's ownership and its
 * frequency and distribution (an even yearly spread, a payment month), with the amount at zero.
 */
function createDraftItem(subcategoryId, estimateOnly = false, source = null) {
  const suggestion = category.value.suggestions.find((item) => item.id === subcategoryId)
  const estimate = source?.estimate
    ? {
        amount: 0,
        frequency: source.estimate.frequency,
        ...(source.estimate.startMonth ? { startMonth: source.estimate.startMonth } : {}),
      }
    : { amount: 0, frequency: suggestion?.defaults.frequency || 'monthly' }
  return {
    _clientId: `draft-${++temporaryId}`,
    _new: true,
    categoryId: category.value.id,
    subcategoryId,
    // An estimate is the Unclassified of its subcategory.
    itemName: estimateOnly ? UNCLASSIFIED_NAME : '',
    ...(estimateOnly ? { isUnclassified: true, unclassifiedLevel: 'subcategory' } : {}),
    notes: '',
    estimate,
    monthlyAmounts: buildMonthlyExpenseSchedule(estimate),
    variability: suggestion?.defaults.variability || 'variable',
    recurrence: suggestion?.defaults.recurrence || 'recurring',
    necessity: defaultExpenseNecessity(category.value.id, subcategoryId),
    ownership: source
      ? cloneOwnershipAllocation(source.ownership)
      : createEqualMemberOwnership(props.members.map((member) => member.id)),
    _inheritsOwnership: Boolean(source),
    entryMode: 'detailed',
    liabilityId: null,
  }
}

function replaceItem(previous, next) {
  const key = itemKey(previous)
  draftItems.value = draftItems.value.map((item) =>
    itemKey(item) === key
      ? {
          ...item,
          ...next,
          id: item.id,
          _clientId: item._clientId,
          _new: item._new,
          // Accepting the form provides the value, including an explicit zero.
          valuePending: undefined,
        }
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

/** Persisted Unclassified of the subcategory that new items consume. */
function subcategoryBreakdownSource(subcategoryId) {
  return (
    itemsForSubcategory(subcategoryId).find(
      (item) =>
        !item._new &&
        !item.liabilityId &&
        item.isUnclassified &&
        item.unclassifiedLevel === 'subcategory',
    ) || null
  )
}

/** consume: the new item is allocated from the subcategory source instead of adding to it. */
function addItem(subcategoryId, consume) {
  pendingSourceId.value = consume ? consumableSource(subcategoryId)?.id || '' : ''
  pendingItem.value = createDraftItem(
    subcategoryId,
    false,
    consume ? consumableSource(subcategoryId) : null,
  )
  openForm(pendingItem.value, 'item')
}

function commitPendingItem(payload) {
  const item = { ...pendingItem.value, ...payload }
  pendingItem.value = null
  // An untouched estimate selected only to reach the items view is not persisted.
  draftItems.value = draftItems.value.filter(
    (candidate) => !(candidate.subcategoryId === item.subcategoryId && isEmptyEstimate(candidate)),
  )
  draftItems.value.push(item)
  if (pendingSourceId.value) {
    const ids = new Set(subcategoryBreakdowns.value.get(pendingSourceId.value) || [])
    ids.add(item._clientId)
    subcategoryBreakdowns.value.set(pendingSourceId.value, [...ids])
  }
  dirty.value = true
}

function openForm(item, kind) {
  rememberScroll()
  editingKey.value = itemKey(item)
  editingKind.value = kind
  returnView.value = view.value
  view.value = 'form'
}

// ExpenseForm replaces the configurator panel; returning restores where the user was.
function scrollBody() {
  return breakdownStart.value?.closest('.app-form-dialog__body') || null
}

function rememberScroll() {
  savedScrollTop = scrollBody()?.scrollTop || 0
}

async function restoreScroll() {
  await nextTick()
  const body = scrollBody()
  if (body) body.scrollTop = savedScrollTop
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
  pendingSourceId.value = ''
  restoreScroll()
}

function back() {
  if (canReturnToSimple.value) {
    rootView.value = 'simple'
    view.value = 'simple'
    startedFromSimple.value = false
    // Returning before selecting anything undoes only the view switch.
    dirty.value = dirtyBeforeBreakdown.value
  }
}

function itemAnnual(item) {
  return expensePlanningAnnualAmount([item])
}

function subcategoryTotal(subcategoryId) {
  return breakdownAwareAnnual(rowItems(subcategoryId))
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

// Items this save consumes as breakdown sources (the backend enforces the same set).
function breakdownSourceIds() {
  if (props.operation === 'continue') return [residualSource.value.id]
  return [
    ...(simpleSource.value && rootView.value === 'breakdown' ? [simpleSource.value.id] : []),
    ...subcategoryBreakdowns.value.keys(),
  ]
}

async function confirmGate() {
  if (gate.value === BREAKDOWN_GATE.block) {
    const workspaceId = props.workspaceId
    close()
    await router.push({
      name: 'expense-tracker',
      params: { workspaceId },
      query: { view: 'review' },
    })
    return
  }
  await save(true)
}

async function save(gateConfirmed = false) {
  if (saving.value || props.readOnly || !canPersist.value) return
  saving.value = true
  try {
    const sourceIds = breakdownSourceIds()
    if (sourceIds.length && !gateConfirmed) {
      await trackingStore.load(props.workspaceId, dateInFinancialTimeZone().slice(0, 7))
      const result = expenseBreakdownGateForSources(sourceIds, trackingStore.month)
      if (result !== BREAKDOWN_GATE.allow) {
        gate.value = result
        gateDialog.value = true
        return
      }
    }
    if (props.operation === 'continue') {
      // Only new items are sent: the residual is consumed by the existing breakdown operation.
      await expenses.planMutation(
        props.workspaceId,
        'breakdownExpense',
        {
          expected: baseline.value,
          items: newItems.value.map((item) => ({
            ...sanitizedItem(item),
            ...(isEmptyEstimate(item) ? { plannedAtZero: true } : {}),
          })),
        },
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
        // A selected subcategory left at zero is an explicit plan, not a placeholder.
        ...(isEmptyEstimate(item) ? { plannedAtZero: true } : {}),
        ...(item._clientId ? { clientId: item._clientId } : {}),
      })),
      categoryBreakdownSourceId:
        simpleSource.value && rootView.value === 'breakdown' ? simpleSource.value.id : null,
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

// Closing discards the local draft; only Save persists.
function requestClose() {
  if (!saving.value) close()
}

function close() {
  emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
// The dialog body owns spacing: rows are separated by dividers, never by nested cards.
.config-list {
  display: grid;
}

.config-row {
  display: grid;
  gap: var(--space-2);
  padding-block: var(--space-2);
}

.config-row + .config-row {
  border-top: 1px solid var(--color-line);
}

.config-row__check {
  min-height: var(--touch-target-min);
  margin-left: calc(var(--space-2) * -1);
}

// Detail aligns with the checkbox label (the checkbox control is 2.5rem wide).
.config-row__detail {
  display: grid;
  gap: var(--space-2);
  padding: 0 0 var(--space-2) calc(var(--space-10) - var(--space-2));
}

.config-row__action {
  justify-self: start;
  margin-left: calc(var(--space-2) * -1);
}

// Same chevron as the level 2 expansion rows in ExpenseCategoryPage.
.config-row__chevron {
  margin-left: var(--space-1);
  font-size: 1.25rem;
  transition: transform 150ms ease;
}

.config-row__chevron--open {
  transform: rotate(180deg);
}

.config-secondary-action {
  padding-top: var(--space-3);
}

.config-secondary-action .q-btn {
  margin-left: calc(var(--space-2) * -1);
}
</style>
