<template>
  <div class="monte-carlo__state" role="status" aria-live="polite">
    <template v-if="status === 'error'">
      <q-icon name="error_outline" size="2rem" />
      <span class="app-body">{{ t('monteCarlo.error') }}</span>
    </template>
    <template v-else-if="status === 'stale'">
      <q-icon name="update" size="2rem" />
      <span class="app-body">{{ staleMessage }}</span>
    </template>
    <template v-else>
      <q-spinner color="primary" size="2rem" />
      <span class="app-body">{{ t('monteCarlo.running', { count: simulationCount }) }}</span>
    </template>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { DEFAULT_MONTE_CARLO_SIMULATIONS } from '../../../functions/shared/plan/monte-carlo-statistics.js'

defineProps({
  // Status of `useMonteCarloSimulation` while there is no result to show.
  status: { type: String, required: true },
  staleMessage: { type: String, required: true },
})
const { t } = useI18n()
const simulationCount = new Intl.NumberFormat('en').format(DEFAULT_MONTE_CARLO_SIMULATIONS)
</script>
