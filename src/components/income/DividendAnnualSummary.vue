<template>
  <section class="financial-form-breakdown" aria-live="polite">
    <div class="financial-form-breakdown__row financial-form-breakdown__row--total">
      <span class="app-caption"
        ><q-icon name="calendar_month" /> {{ t('income.form.annualExpectedIncome') }}</span
      >
      <strong class="app-row-value">{{ formatCurrency(annual) }}</strong>
    </div>
    <div class="financial-form-split" aria-hidden="true">
      <i class="financial-form-split__reinvested" :style="{ width: `${reinvestedPercent}%` }" />
      <i
        class="financial-form-split__disposable"
        :style="{ width: `${100 - reinvestedPercent}%` }"
      />
    </div>
    <div class="financial-form-breakdown__row">
      <span class="app-caption financial-form-split__label financial-form-split__label--reinvested">
        {{ t('income.form.reinvestedShare', { percent: reinvestedPercent }) }}
      </span>
      <strong class="app-row-value">{{ formatCurrency(reinvested) }}</strong>
    </div>
    <div class="financial-form-breakdown__row">
      <span class="app-caption financial-form-split__label financial-form-split__label--disposable">
        {{ t('income.form.disposableShare', { percent: 100 - reinvestedPercent }) }}
      </span>
      <strong class="app-row-value">{{ formatCurrency(disposable) }}</strong>
    </div>
  </section>
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import { formatCurrency } from '@/utils/formatters'

/** Presentational annual summary of a dividend: the total and how it splits by reinvestment. */
defineProps({
  annual: { type: Number, required: true },
  reinvested: { type: Number, required: true },
  disposable: { type: Number, required: true },
  // Share of the dividend that is reinvested, 0–100.
  reinvestedPercent: { type: Number, required: true },
})
const { t } = useI18n()
</script>
