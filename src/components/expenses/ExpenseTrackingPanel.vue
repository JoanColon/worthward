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
      <span>{{ t('expenseTracker.list.subcategory') }}</span>
      <span>{{ t('expenseTracker.list.recordedPlanned') }}</span>
    </div>

    <!-- The row opens the subcategory history; the + button is the only way to record. -->
    <div
      v-for="card in cards"
      :key="card.subcategory.id"
      class="financial-list__row"
      role="button"
      tabindex="0"
      :aria-label="t('expenseTracker.card.viewRecords', { name: t(card.subcategory.nameKey) })"
      :style="{ '--financial-list-item-accent': categoryColor(card.subcategory.categoryId) }"
      @click="$emit('records', card.subcategory)"
      @keydown.enter.self="$emit('records', card.subcategory)"
      @keydown.space.self.prevent="$emit('records', card.subcategory)"
    >
      <div class="financial-list__main">
        <span class="financial-list__icon financial-list__icon--round">
          <q-icon :name="card.subcategory.icon" />
        </span>
        <span class="financial-list__copy">
          <strong>{{ t(card.subcategory.nameKey) }}</strong>
          <small>{{ t(card.subcategory.categoryNameKey) }}</small>
        </span>
      </div>

      <div class="financial-list__progress">
        <span class="financial-list__amount financial-list__amount--inline">
          <strong :class="{ 'app-tone-negative': card.progress.over }">{{
            formatCurrency(card.summary.recorded)
          }}</strong>
          <small>/ {{ formatCurrency(card.summary.planned) }}</small>
        </span>
        <span class="financial-list__progress-track">
          <span
            v-if="card.progress.hasBudget"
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
            {{
              card.progress.hasBudget
                ? `${card.progress.percent}%`
                : t('expenseTracker.card.noBudget')
            }}
          </small>
        </span>
      </div>

      <q-btn
        v-if="card.canAdd && !readOnly"
        flat
        round
        dense
        icon="add_circle_outline"
        color="primary"
        class="financial-list__menu"
        :aria-label="t('expenseTracker.card.add', { name: t(card.subcategory.nameKey) })"
        @click.stop="$emit('add', card.subcategory)"
        @keydown.stop
      >
        <q-tooltip>{{
          t('expenseTracker.card.add', { name: t(card.subcategory.nameKey) })
        }}</q-tooltip>
      </q-btn>
      <span v-else aria-hidden="true" />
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
import { useId } from 'vue'
import { useI18n } from 'vue-i18n'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import { EXPENSE_CATEGORY_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'

defineProps({
  // { subcategory, summary, progress, canAdd } per tracked subcategory.
  cards: { type: Array, required: true },
  readOnly: { type: Boolean, default: false },
})
defineEmits(['add', 'records', 'manage'])
const { t } = useI18n()
const titleId = useId()

function categoryColor(categoryId) {
  return EXPENSE_CATEGORY_COLORS[categoryId] || EXPENSE_CATEGORY_COLORS.other
}
</script>
