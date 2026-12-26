<template>
  <AppCard compact class="retirement-summary-card">
    <dl class="retirement-summary">
      <div>
        <dt class="app-kpi-label">{{ t('retirement.year') }}</dt>
        <dd class="app-kpi-value-secondary">{{ year }}</dd>
      </div>
      <div>
        <dt class="app-kpi-label">{{ t('retirement.duration') }}</dt>
        <dd class="app-kpi-value-secondary">
          {{ t('whatIf.strategy.yearsValue', { years: duration }) }}
        </dd>
      </div>
    </dl>
    <div class="app-card__footer">
      <q-btn
        flat
        no-caps
        no-wrap
        color="primary"
        icon="tune"
        :label="t('retirement.settings.shortTitle')"
        @click="emit('setup')"
      />
      <q-btn
        flat
        no-caps
        no-wrap
        color="primary"
        icon="sync_alt"
        :label="t('retirement.settings.assumptions')"
        @click="emit('assumptions')"
      />
    </div>
  </AppCard>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'

/** Compact layout: the main choices of the retirement and the way to the rest of them. */
defineProps({
  year: { type: Number, required: true },
  // Years the retirement lasts.
  duration: { type: Number, required: true },
})
const emit = defineEmits(['setup', 'assumptions'])
const { t } = useI18n()
</script>

<style scoped>
.retirement-summary-card.app-card--padded {
  padding-top: var(--space-3);
}
.retirement-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 0;
}
.retirement-summary > div + div {
  padding-left: var(--space-4);
  border-left: 1px solid var(--color-line);
}
.retirement-summary dd {
  margin: 0;
}
</style>
