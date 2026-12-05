<template>
  <section class="review-panel">
    <div class="review-intro">
      <h2 class="app-section-title">{{ t('monthlyReview.title') }}</h2>
      <p class="app-body">{{ t('monthlyReview.intro') }}</p>
      <p v-if="members.length > 1" class="app-caption">{{ t('monthlyReview.shared') }}</p>
    </div>
    <AppEmptyState
      v-if="!preview.items.length"
      icon="fact_check"
      :title="t('monthlyReview.emptyTitle')"
      :description="t('monthlyReview.emptyCopy')"
    />
    <template v-else>
      <div class="review-summary" :aria-label="t('monthlyReview.summary')">
        <div>
          <span class="app-kpi-label">{{ t('monthlyReview.estimated') }}</span
          ><strong class="app-kpi-value-secondary">{{ formatCurrency(preview.estimated) }}</strong>
        </div>
        <div>
          <span class="app-kpi-label">{{ t('monthlyReview.recorded') }}</span
          ><strong class="app-kpi-value-secondary">{{
            preview.recorded === null ? '—' : formatCurrency(preview.recorded)
          }}</strong>
        </div>
        <div>
          <span class="app-kpi-label">{{ t('monthlyReview.applied') }}</span
          ><strong class="app-kpi-value-secondary">{{ formatCurrency(preview.applied) }}</strong>
        </div>
      </div>
      <div class="review-toolbar">
        <span class="app-caption">{{
          t('monthlyReview.progress', {
            pending: preview.pendingCount,
            reviewed: preview.reviewedCount,
          })
        }}</span
        ><q-btn
          v-if="!readOnly"
          flat
          no-caps
          color="primary"
          icon="done_all"
          :disable="saving || stale || !preview.items.some((item) => item.entryCount)"
          :label="t('monthlyReview.useRecordedBatch')"
          @click="prepareBatch(preview.items, 'tracked')"
        />
      </div>
      <q-banner v-if="stale" class="review-stale" role="alert"
        ><p class="app-body">{{ t('monthlyReview.stale') }}</p>
        <q-btn
          outline
          no-caps
          :label="t('monthlyReview.refresh')"
          :disable="saving"
          @click="refresh"
      /></q-banner>
      <AppCard
        v-for="category in groups"
        :key="category.id"
        :title="t(category.nameKey)"
        :icon="category.icon"
      >
        <section
          v-for="subcategory in category.subcategories"
          :key="subcategory.id"
          class="review-subcategory"
        >
          <div class="subcategory-heading">
            <h3 class="app-row-title">{{ t(subcategory.nameKey) }}</h3>
            <q-btn-dropdown
              v-if="subcategory.items.length > 1 && !readOnly"
              flat
              no-caps
              color="primary"
              :disable="saving || stale"
              :label="t('monthlyReview.reviewTogether')"
              ><q-list
                ><q-item
                  v-for="decision in decisions"
                  :key="decision"
                  clickable
                  v-close-popup
                  @click="prepareBatch(subcategory.items, decision)"
                  ><q-item-section>{{
                    t(`monthlyReview.decisions.${decision}`)
                  }}</q-item-section></q-item
                ></q-list
              ></q-btn-dropdown
            >
          </div>
          <q-expansion-item
            v-if="subcategory.items.length > 1"
            :label="t('monthlyReview.itemCount', { count: subcategory.items.length })"
            expand-separator
            ><ExpenseReviewItem
              v-for="item in subcategory.items"
              :key="item.id"
              :item="item"
              :saving="saving"
              @choose="activeId = $event.id"
          /></q-expansion-item>
          <ExpenseReviewItem
            v-else
            :item="subcategory.items[0]"
            :saving="saving"
            @choose="activeId = $event.id"
          />
        </section>
      </AppCard>
      <section v-if="hasDrafts" class="review-confirm" aria-live="polite">
        <div>
          <span class="app-section-label">{{ t('monthlyReview.unsaved') }}</span>
          <p class="app-body">
            {{ t('monthlyReview.monthResult', { amount: formatCurrency(preview.monthlyPreview) }) }}
          </p>
          <p class="app-caption">
            {{ t('monthlyReview.changeApplied', { amount: signedCurrency(preview.deltaApplied) }) }}
          </p>
          <p class="app-caption">
            {{
              t('monthlyReview.changeEstimate', {
                amount: signedCurrency(preview.deltaEstimate),
              })
            }}
          </p>
          <p class="app-caption">
            {{ t('monthlyReview.annualImpact', { amount: signedCurrency(preview.deltaApplied) }) }}
            {{ t('monthlyReview.future') }}
          </p>
        </div>
        <div class="review-confirm-actions">
          <q-btn
            outline
            no-caps
            :disable="saving"
            :label="t('common.cancel')"
            @click="clearDrafts"
          /><q-btn
            unelevated
            no-caps
            color="primary"
            icon="check"
            :loading="saving"
            :disable="readOnly || stale"
            :label="t('monthlyReview.confirm')"
            @click="submit"
          />
        </div>
      </section>
    </template>
    <ExpenseReviewDialog
      :item="activeItem"
      :options="activeOptions"
      :entries="entries.filter((entry) => entry.itemId === activeId)"
      :members="members"
      :saving="saving"
      :read-only="readOnly || stale"
      @close="activeId = null"
      @choose="choose"
      @edit-entry="editEntry"
      @delete-entry="deleteEntry"
    />
    <AppConfirmDialog
      :model-value="Boolean(zeroItem)"
      :title="t('monthlyReview.zeroTitle')"
      :message="t('monthlyReview.zeroCopy')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('monthlyReview.zeroAction')"
      @cancel="dismissZero"
      @update:model-value="!$event && dismissZero()"
      @confirm="confirmZero"
    />
    <AppConfirmDialog
      :model-value="Boolean(batch)"
      :title="t('monthlyReview.batchTitle')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('monthlyReview.previewAction')"
      @cancel="dismissBatch"
      @update:model-value="!$event && dismissBatch()"
      @confirm="confirmBatch"
    >
      <template v-if="batch"
        ><p class="app-body">
          {{
            t('monthlyReview.batchCopy', {
              count: Object.keys(batch.decisions).length,
              skipped: batch.skipped,
              replaced: batch.replaced,
            })
          }}
        </p>
        <p class="app-body">{{ t(`monthlyReview.explanations.${batch.decision}`) }}</p>
        <p class="app-body">
          {{
            t('monthlyReview.monthResult', { amount: formatCurrency(batchPreview.monthlyPreview) })
          }}
        </p>
        <p class="app-caption">{{ t('monthlyReview.future') }}</p></template
      >
    </AppConfirmDialog>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import ExpenseReviewItem from './ExpenseReviewItem.vue'
import ExpenseReviewDialog from './ExpenseReviewDialog.vue'
import { expenseCategories } from '@/config/expense-categories'
import { formatCurrency } from '@/utils/formatters'
import {
  expenseReviewState,
  expenseReviewPreview,
  expenseReviewBatch,
  expenseReviewOption,
} from '../../../functions/shared/expenses/review.js'
import { sameExpensePreview } from '../../../functions/shared/expenses/planning.js'
const props = defineProps({
  financialMonth: { type: Object, default: null },
  trackingMonth: { type: Object, default: null },
  modelItems: { type: Array, required: true },
  config: { type: Object, required: true },
  enabledSubcategories: { type: Array, required: true },
  memberId: { type: String, default: 'all' },
  members: { type: Array, required: true },
  entries: { type: Array, required: true },
  saving: Boolean,
  readOnly: Boolean,
})
const emit = defineEmits(['save', 'refresh', 'edit-entry', 'delete-entry'])
const { t } = useI18n()
function signedCurrency(value) {
  return `${value > 0 ? '+' : ''}${formatCurrency(value)}`
}
const decisions = ['model', 'tracked', 'combined']
const drafts = ref({})
const baseline = ref(null)
const activeId = ref(null)
const zeroItem = ref(null)
const confirmedZeros = ref([])
const batch = ref(null)
const state = computed(() => expenseReviewState(props))
const preview = computed(() =>
  expenseReviewPreview(baseline.value || state.value, drafts.value, props.memberId),
)
const hasDrafts = computed(() => Boolean(Object.keys(drafts.value).length))
const stale = computed(() =>
  Boolean(baseline.value && !sameExpensePreview(baseline.value, state.value)),
)
const groups = computed(() =>
  expenseCategories.flatMap((category) => {
    const subcategories = category.suggestions.flatMap((subcategory) => {
      const items = preview.value.items.filter(
        (item) => item.categoryId === category.id && item.subcategoryId === subcategory.id,
      )
      return items.length ? [{ ...subcategory, items }] : []
    })
    return subcategories.length ? [{ ...category, subcategories }] : []
  }),
)
const activeItem = computed(
  () => preview.value.items.find(({ id }) => id === activeId.value) || null,
)
const activeOptions = computed(() =>
  activeId.value
    ? decisions.map((value) => ({
        value,
        amount: expenseReviewOption(
          baseline.value || state.value,
          activeId.value,
          value,
          props.memberId,
        ),
      }))
    : [],
)
const batchPreview = computed(() =>
  expenseReviewPreview(
    baseline.value || state.value,
    { ...drafts.value, ...batch.value?.decisions },
    props.memberId,
  ),
)
watch(stale, (value) => {
  if (value) {
    batch.value = null
    zeroItem.value = null
  }
})
function capture() {
  if (!baseline.value) baseline.value = state.value
}
function dismissZero() {
  zeroItem.value = null
  if (!hasDrafts.value) baseline.value = null
}
function dismissBatch() {
  batch.value = null
  if (!hasDrafts.value) baseline.value = null
}
function choose(item, decision) {
  if (props.saving || props.readOnly || stale.value) return
  capture()
  activeId.value = null
  if (decision === 'tracked' && !item.entryCount) {
    zeroItem.value = item
    return
  }
  drafts.value = { ...drafts.value, [item.id]: decision }
}
function confirmZero() {
  if (!zeroItem.value || stale.value) return
  confirmedZeros.value = [...new Set([...confirmedZeros.value, zeroItem.value.id])]
  drafts.value = { ...drafts.value, [zeroItem.value.id]: 'tracked' }
  zeroItem.value = null
}
function prepareBatch(items, decision) {
  if (props.readOnly || props.saving || stale.value) return
  capture()
  batch.value = { ...expenseReviewBatch(items, decision, drafts.value), decision }
}
function confirmBatch() {
  if (!batch.value || stale.value) return
  drafts.value = { ...drafts.value, ...batch.value.decisions }
  batch.value = null
}
function clearDrafts() {
  drafts.value = {}
  baseline.value = null
  confirmedZeros.value = []
  batch.value = null
  zeroItem.value = null
  activeId.value = null
}
function refresh() {
  clearDrafts()
  emit('refresh')
}
function submit() {
  if (!hasDrafts.value || stale.value || props.saving || props.readOnly) return
  emit('save', {
    decisions: drafts.value,
    expected: baseline.value,
    confirmedZeroItemIds: confirmedZeros.value,
  })
}
function editEntry(entry) {
  activeId.value = null
  emit('edit-entry', entry)
}
function deleteEntry(entry) {
  activeId.value = null
  emit('delete-entry', entry)
}
defineExpose({ acceptSaved: clearDrafts })
</script>
<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.review-panel {
  display: grid;
  gap: var(--space-4);
  margin-top: var(--space-4);
}
.review-intro p {
  margin: var(--space-2) 0 0;
}
.review-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
  padding-block: var(--space-3);
}
.review-summary > div {
  display: grid;
  align-content: start;
  gap: var(--space-2);
  overflow-wrap: anywhere;
}
.review-toolbar,
.subcategory-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
}
.subcategory-heading h3 {
  margin: 0;
}
.review-subcategory + .review-subcategory {
  margin-top: var(--space-4);
}
.review-stale {
  background: var(--color-blue-soft);
  border-radius: var(--radius-card);
}
.review-confirm {
  position: sticky;
  bottom: var(--space-3);
  z-index: 2;
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}
.review-confirm p {
  margin: var(--space-1) 0 0;
}
.review-confirm-actions {
  display: flex;
  gap: var(--space-2);
  flex-shrink: 0;
}
@media (max-width: bp.$md-max) {
  .review-confirm {
    bottom: calc(4.5rem + env(safe-area-inset-bottom));
    flex-direction: column;
    align-items: stretch;
  }
  .review-confirm-actions {
    justify-content: flex-end;
  }
}
</style>
