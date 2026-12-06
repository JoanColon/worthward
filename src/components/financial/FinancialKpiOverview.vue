<template>
  <AppCard
    :padded="false"
    class="financial-kpi-overview"
    :class="[
      `financial-kpi-overview--${tone}`,
      { 'financial-kpi-overview--has-period': hasPeriod },
    ]"
    :style="accentColor ? { '--financial-accent': accentColor } : undefined"
  >
    <div class="financial-kpi-overview__layout">
      <header class="financial-kpi-overview__heading">
        <span class="financial-kpi-overview__icon" aria-hidden="true"><q-icon :name="icon" /></span>
        <h2 class="app-card-title financial-kpi-overview__title">{{ label }}</h2>
        <div v-if="badgeLabel || $slots.actions" class="financial-kpi-overview__tools">
          <span v-if="badgeLabel" class="financial-kpi-overview__badge">{{ badgeLabel }}</span>
          <slot name="actions" />
        </div>
      </header>

      <div v-if="hasPeriod" class="financial-kpi-overview__period">
        <slot name="period" />
      </div>

      <div class="financial-kpi-overview__summary">
        <div class="financial-kpi-overview__primary">
          <strong class="app-kpi-value financial-kpi-overview__value">{{ formattedTotal }}</strong>
          <span v-if="supportingText" class="app-kpi-supporting financial-kpi-overview__supporting">
            {{ supportingText }}
          </span>
        </div>

        <div v-if="metrics.length" class="financial-kpi-overview__metrics">
          <div v-for="metric in metrics" :key="metric.label" class="financial-kpi-overview__metric">
            <strong
              class="app-kpi-value-secondary financial-kpi-overview__metric-value"
              :class="metric.tone"
            >
              {{ metric.value }}
            </strong>
            <span class="app-kpi-supporting financial-kpi-overview__metric-label">
              {{ metric.label }}
              <q-icon
                v-if="metric.help"
                name="info_outline"
                class="financial-kpi-overview__info"
                role="img"
                tabindex="0"
                :aria-label="metric.help"
              >
                <q-tooltip max-width="18rem">{{ metric.help }}</q-tooltip>
              </q-icon>
            </span>
            <span v-if="metric.supporting" class="app-kpi-supporting">{{ metric.supporting }}</span>
          </div>
        </div>
      </div>

      <div class="financial-kpi-overview__detail"><slot /></div>
    </div>
  </AppCard>
</template>

<script setup>
import { computed, useSlots } from 'vue'
import AppCard from '@/components/ui/AppCard.vue'

defineProps({
  tone: {
    type: String,
    required: true,
    validator: (value) => ['assets', 'liabilities', 'income', 'expenses'].includes(value),
  },
  icon: { type: String, required: true },
  label: { type: String, required: true },
  formattedTotal: { type: String, required: true },
  supportingText: { type: String, default: '' },
  metrics: { type: Array, default: () => [] },
  badgeLabel: { type: String, default: '' },
  accentColor: { type: String, default: '' },
})

const slots = useSlots()
const hasPeriod = computed(() => Boolean(slots.period))
</script>
