<template>
  <div class="financial-form-months" role="group" :aria-label="label">
    <q-chip
      v-for="month in CALENDAR_MONTH_IDS"
      :key="month"
      clickable
      square
      :selected="modelValue.includes(month)"
      :aria-pressed="modelValue.includes(month)"
      :label="t(`income.months.${month}`)"
      @click="toggle(month)"
    />
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { CALENDAR_MONTH_IDS } from '../../../functions/shared/core/calendar-months.js'

/** Compact twelve-month multi-select; the parent owns the selection (months in calendar order). */
const props = defineProps({
  modelValue: { type: Array, required: true },
  label: { type: String, required: true },
})
const emit = defineEmits(['update:modelValue', 'toggle'])
const { t } = useI18n()

function toggle(month) {
  const selected = props.modelValue.includes(month)
  emit('toggle', { month, selected: !selected })
  emit(
    'update:modelValue',
    CALENDAR_MONTH_IDS.filter((id) => (id === month ? !selected : props.modelValue.includes(id))),
  )
}
</script>
