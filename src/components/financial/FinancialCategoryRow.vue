<template>
  <div
    class="financial-list__row"
    :style="{ '--financial-list-item-accent': accent }"
    role="link"
    tabindex="0"
    @click="emit('open')"
    @keydown.enter.self="emit('open')"
    @keydown.space.self.prevent="emit('open')"
  >
    <div class="financial-list__main">
      <span class="financial-list__icon"><q-icon :name="category.icon" /></span>
      <span class="financial-list__copy">
        <strong>{{ t(category.nameKey) }}</strong>
        <small>{{ status }}</small>
      </span>
    </div>

    <!-- The value editor differs per section. -->
    <slot />

    <FinancialRowActions :name="t(category.nameKey)" :actions="actions" @select="onSelect" />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import FinancialRowActions from '@/components/financial/FinancialRowActions.vue'

/** Level 1 row shared by Assets, Liabilities, Income and Expenses; the page owns every decision. */
const props = defineProps({
  category: { type: Object, required: true },
  accent: { type: String, required: true },
  status: { type: String, default: '' },
  // The category holds a Simple total, which can be edited or broken down.
  simple: Boolean,
  breakdownReady: Boolean,
  // Why breakdown is unavailable, shown under the action while it is disabled.
  breakdownBlockedText: { type: String, default: '' },
  // Expenses only: a simple estimate can also be archived.
  archivable: Boolean,
  readOnly: Boolean,
})
const emit = defineEmits(['open', 'breakdown', 'archive', 'delete'])
const { t } = useI18n()

const actions = computed(() => {
  const list = []
  if (props.simple && !props.readOnly) {
    list.push({ id: 'open', label: t('common.editEstimate'), icon: 'edit', group: 'view' })
  } else {
    list.push({ id: 'open', label: t('common.viewDetails'), icon: 'visibility', group: 'view' })
  }
  if (props.simple && !props.readOnly) {
    list.push({
      id: 'breakdown',
      label: t('breakdown.action'),
      icon: 'call_split',
      group: 'structure',
      disabled: !props.breakdownReady,
      caption: !props.breakdownReady ? props.breakdownBlockedText : '',
    })
  }
  if (props.simple && props.archivable && !props.readOnly) {
    list.push({ id: 'archive', label: t('common.archiveItem'), icon: 'archive', group: 'removal' })
  }
  if (!props.readOnly) {
    list.push({
      id: 'delete',
      label: t('common.deleteCategory'),
      icon: 'delete_outline',
      group: 'removal',
      tone: 'negative',
    })
  }
  return list
})

function onSelect(id) {
  emit(id)
}
</script>
