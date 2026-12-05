<template>
  <button type="button" class="review-item" :disabled="saving" @click="$emit('choose', item)">
    <span class="item-identity"
      ><strong class="app-row-title">{{ item.itemName }}</strong
      ><span class="app-caption"
        >{{ t(`monthlyReview.states.${item.status}`)
        }}<template v-if="item.drafted"> · {{ t('monthlyReview.unsaved') }}</template></span
      ><span class="app-caption">{{ t(`monthlyReview.decisions.${item.decision}`) }}</span></span
    >
    <span class="item-values">
      <span
        ><small class="app-caption">{{ t('monthlyReview.estimated') }}</small
        ><strong class="app-row-value">{{ formatCurrency(item.estimated) }}</strong></span
      >
      <span
        ><small class="app-caption">{{ t('monthlyReview.recorded') }}</small
        ><strong class="app-row-value">{{
          item.recorded === null ? '—' : formatCurrency(item.recorded)
        }}</strong
        ><small v-if="!item.entryCount" class="app-caption">{{
          t(
            item.decision === 'tracked'
              ? item.status === 'pending' && !item.drafted
                ? 'monthlyReview.pendingZero'
                : 'monthlyReview.zeroConfirmed'
              : 'monthlyReview.noRecords',
          )
        }}</small></span
      >
      <span
        ><small class="app-caption">{{
          t(item.drafted ? 'monthlyReview.preview' : 'monthlyReview.applied')
        }}</small
        ><strong class="app-row-value">{{ formatCurrency(item.preview) }}</strong></span
      >
    </span>
    <q-icon name="chevron_right" color="primary" />
  </button>
</template>
<script setup>
import { useI18n } from 'vue-i18n'
import { formatCurrency } from '@/utils/formatters'
defineProps({ item: { type: Object, required: true }, saving: Boolean })
defineEmits(['choose'])
const { t } = useI18n()
</script>
<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;
.review-item {
  @include button-reset;
  display: grid;
  grid-template-columns: minmax(9rem, 1fr) minmax(20rem, 1.5fr) auto;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-4) 0;
  text-align: left;
  border-top: 1px solid var(--color-line);
}
.review-item:focus-visible {
  @include focus-ring;
}
.item-identity {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}
.item-values {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
}
.item-values > span {
  display: grid;
  align-content: start;
  gap: var(--space-1);
  overflow-wrap: anywhere;
}
@media (max-width: bp.$content-compact-max) {
  .review-item {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .item-values {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>
