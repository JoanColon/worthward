<template>
  <q-dialog :model-value="modelValue" persistent @update:model-value="!$event && requestClose()">
    <ExpenseForm
      v-if="view === 'form' && editingItem"
      :category="category"
      :expense="editingItem"
      :members="members"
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
      <p class="app-body discard-copy">{{ t('expenses.planning.discardCopy') }}</p>
      <template #actions>
        <div class="primary-actions">
          <q-btn outline no-caps :label="t('common.cancel')" @click="cancelDiscard" />
          <q-btn
            unelevated
            no-caps
            color="negative"
            :label="t('expenses.planning.discardAction')"
            @click="close"
          />
        </div>
      </template>
    </AppFormDialog>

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
        <h3 ref="breakdownStart" class="app-section-label config-label">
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
                @edit="openForm(quickItem(subcategory.id), 'general')"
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
                      <q-btn
                        flat
                        round
                        icon="edit"
                        :aria-label="t('common.edit')"
                        :disable="saving"
                        @click="openForm(item, 'item')"
                      />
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
              @edit="openForm(reusedUnclassified, 'general')"
            />
          </div>
        </article>

        <template v-if="operation === 'continue' && residualSource">
          <dl class="config-summary">
            <div>
              <dt class="app-caption">{{ t('expenses.planning.original') }}</dt>
              <dd class="app-row-value">{{ formatCurrency(itemAnnual(residualSource)) }}</dd>
            </div>
            <div>
              <dt class="app-caption">{{ t('expenses.planning.allocated') }}</dt>
              <dd class="app-row-value">
                {{ formatCurrency(continuePreview?.annual.allocated || 0) }}
              </dd>
            </div>
            <div>
              <dt class="app-caption">{{ t('expenses.planning.remainingAmount') }}</dt>
              <dd class="app-row-value">{{ formatCurrency(unallocatedAnnual) }}</dd>
            </div>
          </dl>
          <p v-if="continuePreview" class="app-caption config-note">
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
        <div
          v-else-if="unallocatedAnnual > 0 && !reusedUnclassified"
          class="config-value config-value--remaining"
        >
          <span class="app-caption">{{ t('expenses.planning.unclassified') }}</span>
          <span class="config-value__inline">
            <strong class="app-row-value">{{ formatCurrency(unallocatedAnnual) }}</strong>
            <span class="app-caption">/ {{ t('dashboard.year') }}</span>
          </span>
        </div>
        <div class="config-value config-value--total">
          <span class="app-row-title">{{ t('expenses.planning.totalEstimate') }}</span>
          <span class="config-value__amount">
            <strong class="app-row-value"
              >{{ formatCurrency(draftTotal) }} / {{ t('dashboard.year') }}</strong
            >
            <span class="app-caption">{{
              t('expenses.quickEstimate.monthlySummary', {
                amount: formatCurrency(draftTotal / 12),
              })
            }}</span>
          </span>
        </div>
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
            :disable="readOnly || !dirty || !canSave"
          />
        </div>
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import ExpenseEstimateInput from './ExpenseEstimateInput.vue'
import ExpenseForm from './ExpenseForm.vue'
import {
  defaultExpenseNecessity,
  getExpenseCategory,
  unclassifiedSubcategoryId,
} from '@/config/expense-categories'
import { useExpensesStore } from '@/stores/expenses-store'
import { formatCurrency } from '@/utils/formatters'
import { createEqualMemberOwnership } from '../../../functions/shared/core/ownership.js'
import { buildMonthlyExpenseSchedule } from '../../../functions/shared/expenses/calculations.js'
import {
  calculateExpenseBreakdown,
  expensePlanningAnnualAmount,
  expensePlanningPreviewState,
  isEmptyUnclassified,
} from '../../../functions/shared/expenses/planning.js'

const props = defineProps({
  modelValue: Boolean,
  workspaceId: { type: String, required: true },
  categoryId: { type: String, default: '' },
  members: { type: Array, required: true },
  mortgages: { type: Array, default: () => [] },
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
  draftItems.value.filter((item) => !item.archived && !isEmptyUnclassified(item)),
)
const simpleItem = computed(() => activeItems.value.find((item) => item.entryMode === 'simple'))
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
  if (!simpleItem.value) return breakdownAwareAnnual(activeItems.value)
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
  // The subcategory opens expanded in the breakdown; its General keeps its ID and becomes (or
  // stays) the subcategory residual through subcategoryBreakdowns once items consume it.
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
  return item.isUnclassified && (item.unclassifiedLevel || 'category') === 'category'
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
  const items = rowItems(subcategoryId).filter((item) => !item.isUnclassified)
  return items.length === 1 && items[0].itemName.toLowerCase() === 'general' ? items[0] : null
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
    (item) =>
      item !== source && item !== quick && !item.isUnclassified && !isEmptyImplicitGeneral(item),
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
    draftItems.value.push(createDraftItem(subcategory.id, 'General', true))
  } else {
    const removed = new Set(
      draftItems.value
        .filter((item) => item.subcategoryId === subcategory.id && item._new)
        .map((item) => item._clientId),
    )
    draftItems.value = draftItems.value.filter((item) => !removed.has(item._clientId))
    for (const [sourceId, clientIds] of subcategoryBreakdowns.value) {
      const kept = clientIds.filter((id) => !removed.has(id))
      if (kept.length) subcategoryBreakdowns.value.set(sourceId, kept)
      else subcategoryBreakdowns.value.delete(sourceId)
    }
    if (expandedSubcategoryId.value === subcategory.id) expandedSubcategoryId.value = ''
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

/** Persisted General that new items consume: the generic estimate or its subcategory residual. */
function subcategoryBreakdownSource(subcategoryId) {
  const general = quickItem(subcategoryId)
  if (general) return general._new ? null : general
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
  pendingItem.value = createDraftItem(subcategoryId)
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
    rememberScroll()
    discardReturnView.value = view.value
    view.value = 'discard'
  } else close()
}

function cancelDiscard() {
  view.value = discardReturnView.value
  restoreScroll()
}

function close() {
  emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
// The dialog body owns spacing: rows are separated by dividers, never by nested cards.
.discard-copy {
  margin: 0;
}

.config-label {
  margin: 0 0 var(--space-2);
}

.config-intro {
  margin: 0 0 var(--space-3);
  color: var(--color-copy);
}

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

// Inline items of the expanded subcategory: flat rows with dividers, no nested surface.
.config-items {
  display: grid;
}

.config-items__row {
  min-height: var(--touch-target-min);
  padding-block: var(--space-2);
  border-top: 1px solid var(--color-line);
}

.config-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--space-2);
  align-items: center;
}

.config-items .config-value {
  align-items: center;
}

.config-item-actions {
  display: flex;
  flex-wrap: wrap;
  // The column gap absorbs each button's pull-in, so wrapped actions keep one icon column.
  gap: var(--space-1) var(--space-5);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-line);
}

.config-item-actions .q-btn {
  margin-left: calc(var(--space-2) * -1);
}

.config-item__copy {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}

.config-secondary-action {
  padding-top: var(--space-3);
}

.config-secondary-action .q-btn {
  margin-left: calc(var(--space-2) * -1);
}

.config-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
  gap: var(--space-3);
  margin: var(--space-4) 0 var(--space-2);
}

.config-summary dd {
  margin: var(--space-1) 0 0;
}

.config-note {
  margin: 0 0 var(--space-2);
}

// Amounts: annual value first; monthly average as secondary context.
.config-value {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.config-value__amount {
  display: grid;
  justify-items: end;
  gap: 0.125rem;
  text-align: right;
}

.config-value__inline {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-1);
  white-space: nowrap;
}

.config-value--remaining {
  padding-top: var(--space-3);
}

.config-value--total {
  margin-top: var(--space-4);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
</style>
