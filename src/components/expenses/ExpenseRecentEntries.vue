<template>
  <AppCard :title="t('expenseTracker.daily.recent')" icon="receipt_long" class="q-mt-lg">
    <p v-if="!entries.length" class="app-body">{{ t('expenseTracker.daily.noEntries') }}</p>
    <q-list v-else separator>
      <q-item v-for="entry in entries" :key="entry.id">
        <q-item-section avatar
          ><q-icon :name="entry.subcategory?.icon || 'receipt_long'"
        /></q-item-section>
        <q-item-section>
          <q-item-label class="app-row-title">{{
            entry.subcategory ? t(entry.subcategory.nameKey) : entry.itemName
          }}</q-item-label>
          <q-item-label caption>{{ entry.itemName }} · {{ entry.dateLabel }}</q-item-label>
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
        <q-item-section side
          ><span class="app-row-value">{{ formatCurrency(entry.amount) }}</span>
          <q-btn
            v-if="!readOnly"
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
  </AppCard>
</template>
<script setup>
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'
import { formatCurrency } from '@/utils/formatters'
const props = defineProps({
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
.entry-notes {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
