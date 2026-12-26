<template>
  <q-expansion-item expand-icon="expand_more" header-class="investment-return-header">
    <template #header>
      <span class="investment-mix-card">
        <span :class="['mix-card-icon', meta.tone]"><q-icon :name="meta.icon" /></span>
        <span class="mix-card-identity">
          <strong class="app-row-title">{{ label }}</strong>
          <small class="app-caption">{{ caption }}</small>
        </span>
        <span class="mix-card-metric return-metric">
          <strong class="app-row-value">{{ value }}</strong>
          <small class="app-caption">{{ t('whatIf.strategy.assetReturns.net') }}</small>
        </span>
      </span>
    </template>
    <div class="asset-assumptions"><slot /></div>
  </q-expansion-item>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { INVESTMENT_TYPE_META } from '@/config/investment-types'

// An asset type with its net annual return, which opens on its detailed assumptions. Used inside a
// `mix-list sheet-mix-list` by the settings of Your Strategy and Retirement.
const props = defineProps({
  // An investment type or 'cash'.
  type: { type: String, required: true },
  label: { type: String, required: true },
  caption: { type: String, required: true },
  // Net annual return, already formatted.
  value: { type: String, required: true },
})
const { t } = useI18n()
const meta = computed(() => INVESTMENT_TYPE_META[props.type])
</script>
