<template>
  <FinancialCategoryOverviewCard
    v-if="categories.length"
    tone="expenses"
    icon="fact_check"
    :label="t('monthlySummary.effective')"
    :formatted-total="formatCurrency(view.preview)"
    :metrics="overviewMetrics"
    :chart-title="t('monthlySummary.byCategory')"
    :empty-label="t('monthlySummary.byCategoryEmpty')"
    :entries="breakdownEntries"
    :total="trackedTotal"
    :initial-limit="3"
    more-label-key="expenses.overview.showMoreCategories"
    fewer-label-key="expenses.overview.showFewerCategories"
  >
    <template v-if="$slots.period" #period><slot name="period" /></template>
  </FinancialCategoryOverviewCard>
  <!-- Without rows there is no overview, so the month selector stays reachable here. -->
  <div v-else-if="$slots.period" class="expense-summary__period"><slot name="period" /></div>
  <section
    class="financial-list financial-list--expenses financial-list--sources"
    :aria-labelledby="titleId"
  >
    <div class="financial-list__titlebar">
      <h2 :id="titleId" class="app-card-title financial-list__title">
        {{ t('monthlySummary.title') }}
      </h2>
      <q-btn
        v-if="members.length > 1"
        flat
        round
        dense
        size="sm"
        color="primary"
        icon="info_outline"
        :aria-label="t('monthlySummary.shared')"
      >
        <q-tooltip anchor="bottom middle" self="top middle" max-width="18rem">
          {{ t('monthlySummary.shared') }}
        </q-tooltip>
      </q-btn>
    </div>
    <p class="app-body financial-list__intro">{{ t('monthlySummary.intro') }}</p>

    <div v-if="conflict" class="financial-list__notice" role="alert">
      <span>{{ t('monthlySummary.stale') }}</span>
      <q-btn flat dense no-caps color="primary" :label="t('monthlySummary.reload')" @click="load" />
    </div>

    <AppEmptyState
      v-if="!categories.length"
      icon="fact_check"
      :title="t('monthlySummary.emptyTitle')"
      :description="t('monthlySummary.emptyCopy')"
    />
    <template v-else>
      <div class="financial-list__heading financial-list__heading--sources" aria-hidden="true">
        <span>{{ t('monthlySummary.expense') }}</span>
        <span class="financial-list__chevron-slot" />
        <span>{{ t('monthlySummary.planned') }}</span>
        <span>{{ t('monthlySummary.tracked') }}</span>
      </div>

      <!-- Collapsed by default, one category and one subcategory open at a time. Expanding never
           touches the draft: only items hold selectable sources. -->
      <div v-for="category in categories" :key="category.id" class="financial-list__group">
        <q-expansion-item
          group="expense-summary-category"
          hide-expand-icon
          header-class="financial-list__row financial-list__row--sources"
        >
          <template #header="{ expanded }">
            <ExpenseSummaryGroupHeader
              :title="category.name"
              :caption="
                category.simple
                  ? t('expenseTracker.manage.categoryTotal')
                  : t(
                      'monthlySummary.subcategoryCount',
                      { count: category.groups.length },
                      category.groups.length,
                    )
              "
              :planned="category.planned"
              :tracked="category.tracked"
              :icon="category.icon"
              :color="category.color"
              :expanded="expanded"
            />
          </template>
          <!-- A simple total goes straight to its reconciliation rows, with no Unclassified level. -->
          <template v-if="category.simple">
            <ExpenseSummaryItem
              v-for="item in category.groups[0].items"
              :key="item.id"
              :item="item"
              :title="itemTitle(item, category.name)"
              variant="sub"
              :disabled="locked"
              @select="choose(item, $event)"
            />
          </template>
          <div
            v-for="group in category.simple ? [] : category.groups"
            :key="group.id"
            class="financial-list__group"
          >
            <ExpenseSummaryItem
              v-if="group.items.length === 1"
              :item="group.items[0]"
              :title="group.name"
              :variant="'sub'"
              :disabled="locked"
              @select="choose(group.items[0], $event)"
            />
            <q-expansion-item
              v-else
              group="expense-summary-subcategory"
              hide-expand-icon
              header-class="financial-list__row financial-list__row--sources financial-list__row--sub"
            >
              <template #header="{ expanded }">
                <ExpenseSummaryGroupHeader
                  :title="group.name"
                  :caption="groupCaption(group)"
                  :planned="group.planned"
                  :tracked="group.tracked"
                  :expanded="expanded"
                />
              </template>
              <ExpenseSummaryItem
                v-for="item in group.items"
                :key="item.id"
                :item="item"
                :title="itemTitle(item, group.name)"
                :disabled="locked"
                @select="choose(item, $event)"
              />
            </q-expansion-item>
          </div>
        </q-expansion-item>
      </div>

      <div v-if="!readOnly" class="financial-list__actions">
        <span class="app-caption" role="status">{{
          dirty ? t('monthlySummary.unsaved', { count: dirtyCount }) : t('monthlySummary.noChanges')
        }}</span>
        <div class="financial-list__actions-buttons">
          <q-btn
            outline
            no-caps
            color="primary"
            :label="t('monthlySummary.discard')"
            :disable="!dirty || busy"
            @click="discard"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :label="t('monthlySummary.save')"
            :disable="!dirty || busy"
            :loading="busy"
            @click="save"
          />
        </div>
      </div>
    </template>

    <AppConfirmDialog
      v-model="zeroOpen"
      :title="t('monthlySummary.zeroTitle')"
      :message="zeroMessage"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('monthlySummary.zeroAction')"
      @cancel="zeroOpen = false"
      @confirm="confirmZero"
    />
  </section>
</template>
<script setup>
import { computed, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import FinancialCategoryOverviewCard from '@/components/financial/FinancialCategoryOverviewCard.vue'
import ExpenseSummaryGroupHeader from './ExpenseSummaryGroupHeader.vue'
import ExpenseSummaryItem from './ExpenseSummaryItem.vue'
import { expenseCategories, unclassifiedSubcategoryId } from '@/config/expense-categories'
import { EXPENSE_CATEGORY_COLORS } from '@/config/chart-theme'
import {
  pruneDraft,
  summarizeExpenseItems,
  toggleDraftSource,
  zeroConfirmationItems,
} from '@/domain/financial/expense-summary'
import { formatCurrency } from '@/utils/formatters'
import {
  expenseReviewState,
  expenseReviewPreview,
} from '../../../functions/shared/expenses/review.js'

const props = defineProps({
  financialMonth: { type: Object, default: null },
  trackingMonth: { type: Object, default: null },
  modelItems: { type: Array, required: true },
  config: { type: Object, required: true },
  enabledSubcategories: { type: Array, required: true },
  memberId: { type: String, default: 'all' },
  members: { type: Array, required: true },
  saving: Boolean,
  readOnly: Boolean,
  // Local, unsaved selections by item ID (owned by the page so it survives reloads and guards).
  draft: { type: Object, default: () => ({}) },
  // Persists the drafted decisions in one operation; resolves to 'saved', 'stale' or 'error'.
  saveDecisions: { type: Function, required: true },
  // Reloads the persisted month without discarding the draft.
  reload: { type: Function, required: true },
})
const emit = defineEmits(['update:draft'])
const { t, te } = useI18n()
const titleId = useId()
const busy = ref(false)
const conflict = ref(false)
const zeroOpen = ref(false)

// The concurrency precondition is always the persisted state, never the draft.
const state = computed(() => expenseReviewState(props))
const saved = computed(() => expenseReviewPreview(state.value, {}, props.memberId))
const activeDraft = computed(() => pruneDraft(props.draft, saved.value.items))
const view = computed(() => expenseReviewPreview(state.value, activeDraft.value, props.memberId))
// Keep the page's draft limited to real differences (e.g. after a reload applied the same choice).
watch(activeDraft, (next) => {
  if (Object.keys(next).length !== Object.keys(props.draft).length) emit('update:draft', next)
})
const dirtyCount = computed(() => Object.keys(activeDraft.value).length)
const dirty = computed(() => dirtyCount.value > 0)
const locked = computed(() => props.readOnly || props.saving || busy.value)
const zeroItems = computed(() => zeroConfirmationItems(activeDraft.value, view.value.items))
const zeroMessage = computed(
  () =>
    `${zeroItems.value.map(({ itemName, subcategoryId }) => itemLabel(itemName, subcategoryId)).join(', ')}. ${t('monthlySummary.zeroCopy')}`,
)
const categories = computed(() =>
  expenseCategories.flatMap((category) => {
    const groups = category.suggestions.flatMap((subcategory) => {
      const items = view.value.items.filter(
        (item) => item.categoryId === category.id && item.subcategoryId === subcategory.id,
      )
      if (!items.length) return []
      return [
        {
          id: subcategory.id,
          name: t(subcategory.nameKey),
          items,
          ...summarizeExpenseItems(items),
        },
      ]
    })
    if (!groups.length) return []
    // A category whose only group is Unclassified is a simple total; Unclassified is otherwise last.
    const unclassifiedId = unclassifiedSubcategoryId(category.id)
    const simple = groups.length === 1 && groups[0].id === unclassifiedId
    groups.sort((a, b) => Number(a.id === unclassifiedId) - Number(b.id === unclassifiedId))
    return [
      {
        id: category.id,
        name: t(`expenses.categories.${category.id}.name`),
        icon: category.icon,
        color: EXPENSE_CATEGORY_COLORS[category.id] || EXPENSE_CATEGORY_COLORS.other,
        groups,
        simple,
        ...summarizeExpenseItems(groups.flatMap(({ items }) => items)),
      },
    ]
  }),
)
const differenceTone = computed(() => ({
  'app-tone-negative': view.value.deltaEstimate > 0,
  'app-tone-positive': view.value.deltaEstimate < 0,
}))

// The chart shows what was tracked per category (not the planned or effective amounts); it
// follows the live preview, so local selections still update it.
const breakdownEntries = computed(() =>
  categories.value
    .map(({ id, name, groups }) => ({
      id,
      name,
      value: groups.reduce((sum, { tracked }) => sum + (tracked || 0), 0),
    }))
    .filter(({ value }) => value > 0)
    .sort((left, right) => right.value - left.value),
)
const trackedTotal = computed(() =>
  breakdownEntries.value.reduce((sum, { value }) => sum + value, 0),
)
const overviewMetrics = computed(() => [
  { label: t('monthlySummary.totalPlanned'), value: formatCurrency(view.value.estimated) },
  {
    label: t('monthlySummary.difference'),
    value: signedCurrency(view.value.deltaEstimate),
    tone: differenceTone.value,
  },
])

// The selectors state each decision; a group only flags when its items disagree.
function groupCaption({ items, decision }) {
  const count = t('monthlySummary.itemCount', { count: items.length }, items.length)
  return decision === 'mixed' ? `${count} · ${t('monthlySummary.decisions.mixed')}` : count
}

function signedCurrency(value) {
  return `${value > 0 ? '+' : ''}${formatCurrency(value)}`
}

// Generic estimates are stored with an i18n key as their name; never show the key.
function itemTitle(item, fallback) {
  return item.itemName && !te(item.itemName) ? item.itemName : fallback
}

function itemLabel(itemName, subcategoryId) {
  const subcategory = expenseCategories
    .flatMap(({ suggestions }) => suggestions)
    .find(({ id }) => id === subcategoryId)
  const fallback = subcategory ? t(subcategory.nameKey) : subcategoryId
  return itemName && !te(itemName) ? itemName : fallback
}

// Selecting only edits the local draft; nothing reaches the backend until Save.
function choose(item, source) {
  if (locked.value) return
  emit('update:draft', toggleDraftSource(activeDraft.value, item, source))
}

function discard() {
  if (!locked.value) emit('update:draft', {})
}

function save() {
  if (!dirty.value || locked.value) return
  if (zeroItems.value.length) zeroOpen.value = true
  else persist([])
}

function confirmZero() {
  zeroOpen.value = false
  persist(zeroItems.value.map(({ id }) => id))
}

async function persist(confirmedZeroItemIds) {
  if (!dirty.value || locked.value) return
  busy.value = true
  try {
    // Only changed decisions are sent, in a single operation against the persisted state.
    const result = await props.saveDecisions({
      decisions: { ...activeDraft.value },
      expected: state.value,
      confirmedZeroItemIds,
    })
    if (result === 'saved') {
      conflict.value = false
      emit('update:draft', {})
    } else if (result === 'stale') {
      conflict.value = true
    }
  } finally {
    busy.value = false
  }
}

async function load() {
  busy.value = true
  try {
    await props.reload()
    conflict.value = false
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.expense-summary__period {
  max-width: 14rem;
  margin-top: var(--space-2);
}
</style>
