<template>
  <div class="monte-carlo-probability" :class="{ 'monte-carlo-probability--hero': hero }">
    <div class="monte-carlo-probability__copy">
      <strong :class="hero ? 'app-card-title' : 'app-row-title'">{{ title }}</strong>
      <span class="app-caption">{{ caption }}</span>
    </div>
    <strong
      class="monte-carlo-probability__value"
      :class="[hero ? 'app-kpi-value' : 'app-kpi-value-secondary', tone && `app-tone-${tone}`]"
    >
      {{ formatted }}
    </strong>
    <span
      class="financial-progress"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="Math.round(probability * 100)"
      :aria-valuetext="formatted"
      :aria-label="title"
      :style="{ '--financial-progress-value': probability * 100 }"
    >
      <i />
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { formatProbability } from '@/domain/financial/monte-carlo-view'

const props = defineProps({
  title: { type: String, required: true },
  caption: { type: String, required: true },
  // Fraction of the simulations, from 0 to 1.
  probability: { type: Number, required: true },
  // The main result of the dialog: centered, with the largest figure first.
  hero: Boolean,
  // 'positive' | 'negative' for the figure; neutral by default.
  tone: { type: String, default: '' },
})
const formatted = computed(() => formatProbability(props.probability))
</script>

<style scoped lang="scss">
.monte-carlo-probability {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3) var(--space-4);
}
.monte-carlo-probability__copy {
  display: grid;
  gap: var(--space-1);
  min-width: 0;
}
.monte-carlo-probability .financial-progress {
  grid-column: 1 / -1;
}
.monte-carlo-probability--hero {
  grid-template-columns: minmax(0, 1fr);
  text-align: center;
}
.monte-carlo-probability--hero .monte-carlo-probability__value {
  order: -1;
}
</style>
