<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <AppFormDialog
      class="monte-carlo-dialog"
      width="54rem"
      :title="title"
      :subtitle="subtitle"
      :cancel-label="t('common.close')"
      @cancel="emit('update:modelValue', false)"
    >
      <template #title>
        <h2 class="app-card-title">{{ title }}</h2>
      </template>

      <div class="monte-carlo">
        <slot v-if="ready" />
        <MonteCarloStatus v-else :status="status" :stale-message="staleMessage" />

        <div class="monte-carlo__advanced">
          <q-expansion-item
            v-if="ready"
            v-model="open.details"
            class="monte-carlo__expansion"
            header-class="monte-carlo__expansion-header"
            :label="t('monteCarlo.details.title')"
          >
            <!-- Charts need a visible container, so nothing is drawn until it opens. -->
            <slot v-if="open.details" name="details" />
          </q-expansion-item>
          <!-- Always at hand: an edit discards the result, and the next one waits for Run again. -->
          <q-expansion-item
            v-model="open.assumptions"
            class="monte-carlo__expansion"
            header-class="monte-carlo__expansion-header"
            :label="t('monteCarlo.assumptions.title')"
          >
            <slot name="assumptions" />
          </q-expansion-item>
        </div>
      </div>

      <template #actions>
        <div class="primary-actions">
          <q-btn
            outline
            no-caps
            color="primary"
            icon="refresh"
            :label="t('monteCarlo.runAgain')"
            :disable="status === 'running'"
            @click="emit('run-again')"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :label="t('common.close')"
            @click="emit('update:modelValue', false)"
          />
        </div>
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, reactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import MonteCarloStatus from '@/components/financial/MonteCarloStatus.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { DEFAULT_MONTE_CARLO_SIMULATIONS } from '../../../functions/shared/plan/monte-carlo-statistics.js'

/**
 * Frame of the Monte Carlo dialogs of Your Strategy and Retirement: header, status, the two folded
 * sections and the footer. The default slot (the summary) and `details` only render with a result.
 */
const props = defineProps({
  modelValue: Boolean,
  title: { type: String, required: true },
  startYear: { type: Number, required: true },
  endYear: { type: Number, required: true },
  // `status` of `useMonteCarloSimulation`, and whether it has a result to show.
  status: { type: String, required: true },
  ready: Boolean,
  staleMessage: { type: String, required: true },
})
const emit = defineEmits(['update:modelValue', 'run-again'])
const { t } = useI18n()

const subtitle = computed(() =>
  t('monteCarlo.subtitle', {
    count: new Intl.NumberFormat('en').format(DEFAULT_MONTE_CARLO_SIMULATIONS),
    start: props.startYear,
    end: props.endYear,
  }),
)
const open = reactive({ details: false, assumptions: false })
watch(
  () => props.modelValue,
  (visible) => {
    if (visible) Object.assign(open, { details: false, assumptions: false })
  },
)
</script>
