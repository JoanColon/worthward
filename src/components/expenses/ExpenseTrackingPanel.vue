<template>
  <section
    v-if="cards.length"
    class="financial-list financial-list--expenses"
    :aria-labelledby="titleId"
  >
    <h2 :id="titleId" class="app-card-title financial-list__title">
      {{ t('expenseTracker.list.title') }}
    </h2>
    <div class="financial-list__heading financial-list__heading--progress" aria-hidden="true">
      <span>{{ t('expenseTracker.list.expense') }}</span>
      <span>{{ t('expenseTracker.list.recordedPlanned') }}</span>
    </div>

    <!-- The row records an expense; the list button is the only way to open the history.
         Broken-out categories get a header with their rows below; simple totals are one row. -->
    <div
      v-for="group in groups"
      :key="group.categoryId"
      class="financial-list__group financial-list__group--plain"
      :style="{ '--financial-list-item-accent': categoryColor(group.categoryId) }"
    >
      <div
        v-if="!group.simple"
        class="financial-list__row financial-list__row--compact financial-list__row--static"
      >
        <div class="financial-list__main">
          <span class="financial-list__icon">
            <q-icon :name="categoryIcon(group.categoryId)" />
          </span>
          <span class="financial-list__copy">
            <strong>{{ t(group.categoryNameKey) }}</strong>
          </span>
        </div>
      </div>

      <div
        v-for="card in group.cards"
        :key="card.subcategory.id"
        class="financial-list__row financial-list__row--progress"
        :class="{ 'financial-list__row--sub': !group.simple }"
        role="button"
        tabindex="0"
        :aria-label="rowLabel(card)"
        @click="activate(card)"
        @keydown.enter.self="activate(card)"
        @keydown.space.self.prevent="activate(card)"
      >
        <div class="financial-list__main">
          <span v-if="group.simple" class="financial-list__icon">
            <q-icon :name="categoryIcon(group.categoryId)" />
          </span>
          <span class="financial-list__copy">
            <strong>{{ t(card.subcategory.nameKey) }}</strong>
          </span>
        </div>

        <div class="financial-list__progress">
          <span class="financial-list__amount financial-list__amount--inline">
            <strong :class="{ 'app-tone-negative': card.progress.over }">{{
              formatCurrency(card.summary.recorded)
            }}</strong>
            <small>{{
              card.progress.hasBudget
                ? `/ ${formatCurrency(card.summary.planned)}`
                : t('expenseTracker.card.noBudget')
            }}</small>
          </span>
          <span v-if="card.progress.hasBudget" class="financial-list__progress-track">
            <span
              class="financial-progress"
              :class="{ 'financial-progress--over': card.progress.over }"
              :style="{ '--financial-progress-value': card.progress.fill }"
              aria-hidden="true"
            >
              <i />
            </span>
            <small
              class="financial-progress__label"
              :class="{ 'financial-progress__label--over': card.progress.over }"
            >
              {{ `${card.progress.percent}%` }}
            </small>
          </span>
        </div>

        <q-btn
          flat
          round
          dense
          icon="list"
          color="primary"
          class="financial-list__menu"
          :aria-label="t('expenseTracker.card.viewRecords', { name: t(card.subcategory.nameKey) })"
          @click.stop="$emit('records', card.subcategory)"
          @keydown.stop
        >
          <q-tooltip>{{
            t('expenseTracker.card.viewRecords', { name: t(card.subcategory.nameKey) })
          }}</q-tooltip>
        </q-btn>
      </div>
    </div>

    <button v-if="!readOnly" type="button" class="financial-list__add" @click="$emit('manage')">
      <q-icon name="tune" /><span>{{ t('expenseTracker.manage.title') }}</span>
    </button>
  </section>

  <AppEmptyState
    v-else
    icon="tune"
    :title="t('expenseTracker.empty.title')"
    :description="t('expenseTracker.empty.description')"
    :action-label="readOnly ? '' : t('expenseTracker.manage.title')"
    action-icon="tune"
    @action="$emit('manage')"
  />
</template>

<script setup>
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import { expenseCategories } from '@/config/expense-categories'
import { financialCategoryColor } from '@/config/chart-theme'
import { groupTrackingCards } from '@/domain/financial/expense-tracker-cards'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  // { subcategory, summary, progress, canAdd } per tracked subcategory.
  cards: { type: Array, required: true },
  readOnly: { type: Boolean, default: false },
})
const emit = defineEmits(['add', 'records', 'manage'])
const { t } = useI18n()
const titleId = useId()

// Recording is unavailable in demo or for subcategories no longer tracked: the row then opens the history.
function canRecord(card) {
  return card.canAdd && !props.readOnly
}

function activate(card) {
  emit(canRecord(card) ? 'add' : 'records', card.subcategory)
}

function rowLabel(card) {
  const name = t(card.subcategory.nameKey)
  return canRecord(card)
    ? t('expenseTracker.card.add', { name })
    : t('expenseTracker.card.viewRecords', { name })
}

const groups = computed(() => groupTrackingCards(props.cards))

function categoryColor(categoryId) {
  return financialCategoryColor('expenses', categoryId)
}

function categoryIcon(categoryId) {
  return expenseCategories.find(({ id }) => id === categoryId)?.icon || 'category'
}
</script>
