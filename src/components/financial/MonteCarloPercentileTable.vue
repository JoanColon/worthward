<template>
  <div class="monte-carlo__scroll">
    <table class="monte-carlo__table">
      <caption class="app-caption">
        {{
          caption
        }}
      </caption>
      <thead>
        <tr>
          <th scope="col" class="app-table-header">{{ t('monteCarlo.details.percentile') }}</th>
          <th v-for="column in columns" :key="column.id" scope="col" class="app-table-header">
            {{ column.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id">
          <th scope="row" class="app-body">{{ row.label }}</th>
          <td v-for="column in columns" :key="column.id" class="app-row-title">
            {{
              column.values[row.id] == null
                ? t('monteCarlo.notViable')
                : formatCurrency(column.values[row.id])
            }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatCurrency } from '@/utils/formatters'
import { MONTE_CARLO_PERCENTILES } from '../../../functions/shared/plan/monte-carlo-statistics.js'

defineProps({
  // Year and money basis of the figures.
  caption: { type: String, required: true },
  // [{ id, label, values: { p5, p10, …, p95, mean } }]
  columns: { type: Array, required: true },
})
const { t } = useI18n()
const rows = computed(() => [
  ...MONTE_CARLO_PERCENTILES.map((value) => ({ id: `p${value}`, label: `P${value}` })),
  { id: 'mean', label: t('monteCarlo.details.mean') },
])
</script>
