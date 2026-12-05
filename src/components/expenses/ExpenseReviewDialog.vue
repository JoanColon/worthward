<template>
  <q-dialog :model-value="Boolean(item)" @update:model-value="!$event && $emit('close')">
    <AppFormDialog
      v-if="item"
      :title="item.itemName"
      :cancel-label="t('common.close')"
      :disabled="saving"
      @cancel="$emit('close')"
    >
      <p class="app-body">{{ t('monthlyReview.choose') }}</p>
      <p v-if="item.status === 'pending'" class="app-body">{{ t('monthlyReview.pendingCopy') }}</p>
      <div class="review-options" role="group" :aria-label="t('monthlyReview.choose')">
        <q-btn
          v-for="option in options"
          :key="option.value"
          outline
          no-caps
          align="left"
          color="primary"
          :disable="saving || readOnly"
          @click="$emit('choose', item, option.value)"
        >
          <div class="option-copy">
            <strong class="app-row-title">{{ t(`monthlyReview.decisions.${option.value}`) }}</strong
            ><span class="app-caption">{{ t(`monthlyReview.explanations.${option.value}`) }}</span
            ><span class="app-row-value">{{
              t('monthlyReview.result', { amount: formatCurrency(option.amount) })
            }}</span>
          </div>
        </q-btn>
      </div>
      <p class="app-caption">{{ t('monthlyReview.future') }}</p>
      <ExpenseRecentEntries
        :entries="entries"
        :members="members"
        :read-only="readOnly"
        :saving="saving"
        @edit="$emit('edit-entry', $event)"
        @delete="$emit('delete-entry', $event)"
      />
      <template #actions
        ><q-btn flat no-caps :label="t('common.close')" @click="$emit('close')"
      /></template>
    </AppFormDialog>
  </q-dialog>
</template>
<script setup>
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import ExpenseRecentEntries from './ExpenseRecentEntries.vue'
import { formatCurrency } from '@/utils/formatters'
defineProps({
  item: { type: Object, default: null },
  options: { type: Array, required: true },
  entries: { type: Array, required: true },
  members: { type: Array, required: true },
  saving: Boolean,
  readOnly: Boolean,
})
defineEmits(['close', 'choose', 'edit-entry', 'delete-entry'])
const { t } = useI18n()
</script>
<style scoped lang="scss">
.review-options {
  display: grid;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}
.option-copy {
  display: grid;
  gap: var(--space-2);
  padding-block: var(--space-2);
}
</style>
