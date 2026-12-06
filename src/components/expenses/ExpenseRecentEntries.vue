<template>
  <div class="tracking-records-list">
    <AppEmptyState
      v-if="!entries.length"
      compact
      icon="receipt_long"
      :title="t('expenseTracker.daily.noEntries')"
      :description="t('expenseTracker.daily.noEntriesCopy')"
    />
    <q-list v-else separator>
      <q-item v-for="entry in entries" :key="entry.id" class="tracking-records-list__item">
        <q-item-section>
          <q-item-label class="app-row-title">{{ entry.itemName }}</q-item-label>
          <q-item-label caption>{{ entry.dateLabel }}</q-item-label>
          <q-item-label v-if="entry.notes" caption class="entry-notes">{{
            entry.notes
          }}</q-item-label>
          <q-item-label v-if="members.length > 1" caption>{{
            ownershipLabel(entry.ownership)
          }}</q-item-label>
          <q-item-label v-if="entry.inactive" caption>{{
            t('expenseTracker.daily.historical')
          }}</q-item-label>
        </q-item-section>
        <q-item-section side class="tracking-records-list__side">
          <span class="app-row-value">{{ formatCurrency(entry.scopedAmount) }}</span>
        </q-item-section>
        <q-item-section v-if="!readOnly" side class="tracking-records-list__menu">
          <q-btn
            flat
            round
            dense
            icon="more_vert"
            :disable="saving"
            :aria-label="t('expenseTracker.daily.entryActions')"
          >
            <q-menu
              ><q-list dense>
                <q-item clickable v-close-popup @click="$emit('edit', entry)"
                  ><q-item-section>{{ t('common.edit') }}</q-item-section></q-item
                >
                <q-item clickable v-close-popup @click="$emit('delete', entry)"
                  ><q-item-section>{{ t('common.delete') }}</q-item-section></q-item
                >
              </q-list></q-menu
            >
          </q-btn>
        </q-item-section>
      </q-item>
    </q-list>
  </div>
</template>
<script setup>
import { useI18n } from 'vue-i18n'
import AppEmptyState from '@/components/ui/AppEmptyState.vue'
import { formatCurrency } from '@/utils/formatters'
const props = defineProps({
  // Entries of one month, newest first, with `itemName`, `dateLabel`, `inactive` and `scopedAmount`.
  entries: { type: Array, required: true },
  members: { type: Array, required: true },
  readOnly: Boolean,
  saving: Boolean,
})
defineEmits(['edit', 'delete'])
const { t } = useI18n()
function ownershipLabel(ownership) {
  return ownership.shares
    .map(
      (share) =>
        `${props.members.find((member) => member.id === share.memberId)?.name || share.memberId} ${share.percentage}%`,
    )
    .join(' · ')
}
</script>
<style scoped>
.tracking-records-list__item {
  min-height: var(--touch-target-min);
  padding-right: 0;
  padding-left: 0;
}

.tracking-records-list__side {
  padding-left: var(--space-3);
}

.tracking-records-list__menu {
  padding-left: var(--space-1);
}

.entry-notes {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
