<template>
  <!-- Content of a q-expansion-item header: the row classes live on the q-item (header-class). -->
  <div class="financial-list__main">
    <span
      v-if="icon"
      class="financial-list__icon financial-list__icon--round"
      :style="color ? { '--financial-list-item-accent': color } : undefined"
    >
      <q-icon :name="icon" aria-hidden="true" />
    </span>
    <span class="financial-list__copy">
      <strong>{{ title }}</strong>
      <small>{{ caption }}</small>
    </span>
    <q-icon
      name="expand_more"
      class="financial-list__chevron"
      :class="{ 'financial-list__chevron--open': expanded }"
    />
  </div>
  <!-- Aggregates are informative: only items hold the selectable sources. -->
  <span class="financial-list__amount">
    <small class="financial-list__source-label">{{ t('monthlySummary.planned') }}</small>
    <strong>{{ formatCurrency(planned) }}</strong>
  </span>
  <span class="financial-list__amount">
    <small class="financial-list__source-label">{{ t('monthlySummary.tracked') }}</small>
    <strong>{{ tracked === null ? '—' : formatCurrency(tracked) }}</strong>
  </span>
</template>
<script setup>
import { useI18n } from 'vue-i18n'
import { formatCurrency } from '@/utils/formatters'

defineProps({
  title: { type: String, required: true },
  caption: { type: String, default: '' },
  planned: { type: Number, required: true },
  // null means no records; a tracked zero is a real amount.
  tracked: { type: Number, default: null },
  expanded: Boolean,
  icon: { type: String, default: '' },
  color: { type: String, default: '' },
})
const { t } = useI18n()
</script>
