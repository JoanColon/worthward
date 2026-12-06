<template>
  <div
    class="financial-list__row financial-list__row--static financial-list__row--sources"
    :class="variant === 'sub' ? 'financial-list__row--sub' : 'financial-list__row--item'"
  >
    <div class="financial-list__main">
      <span class="financial-list__copy">
        <strong>{{ title }}</strong>
        <small>{{ t(`monthlySummary.decisions.${item.decision}`) }}</small>
      </span>
    </div>
    <button
      v-for="source in sources"
      :key="source.id"
      type="button"
      class="financial-list__source"
      :aria-pressed="selected[source.id]"
      :aria-label="
        t('monthlySummary.sourceLabel', { source: source.label, amount: source.text, name: title })
      "
      :disabled="disabled"
      @click="$emit('select', source.id)"
    >
      <span class="financial-list__source-label">{{ source.label }}</span>
      <span class="financial-list__source-value">
        <q-icon :name="selected[source.id] ? 'check_circle' : 'radio_button_unchecked'" />
        <strong>{{ source.text }}</strong>
      </span>
    </button>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { decisionSources, SUMMARY_SOURCES } from '@/domain/financial/expense-summary'
import { formatCurrency } from '@/utils/formatters'

const props = defineProps({
  item: { type: Object, required: true },
  title: { type: String, required: true },
  // 'sub': single-item subcategory; 'item': item below an expanded subcategory.
  variant: { type: String, default: 'item' },
  disabled: Boolean,
})
defineEmits(['select'])
const { t } = useI18n()
const selected = computed(() => {
  const { planned, tracked } = decisionSources(props.item.decision)
  return { [SUMMARY_SOURCES.PLANNED]: planned, [SUMMARY_SOURCES.TRACKED]: tracked }
})
// Absence of records shows a dash; a tracked zero is a real amount.
const sources = computed(() => [
  {
    id: SUMMARY_SOURCES.PLANNED,
    label: t('monthlySummary.planned'),
    text: formatCurrency(props.item.estimated),
  },
  {
    id: SUMMARY_SOURCES.TRACKED,
    label: t('monthlySummary.tracked'),
    text: props.item.recorded === null ? '—' : formatCurrency(props.item.recorded),
  },
])
</script>
