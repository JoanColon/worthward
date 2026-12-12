<template>
  <div class="strategy-allocation" role="group" :aria-label="ariaLabel">
    <div class="strategy-allocation__bar" aria-hidden="true">
      <i class="cash" :style="{ width: `${allocation.cash}%` }" />
      <i class="invest" :style="{ width: `${allocation.invest}%` }" />
      <i v-if="debtAvailable" class="debt" :style="{ width: `${allocation.debt}%` }" />
    </div>
    <dl v-if="showShares" class="strategy-allocation__shares">
      <div v-for="item in shares" :key="item.id" :class="item.id">
        <dd class="app-kpi-value-secondary">{{ item.value }}%</dd>
        <dt class="app-caption">{{ item.label }}</dt>
      </div>
    </dl>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  allocation: { type: Object, required: true },
  labels: { type: Object, required: true },
  debtAvailable: { type: Boolean, default: true },
  showShares: { type: Boolean, default: true },
  ariaLabel: { type: String, required: true },
})

const shares = computed(() =>
  [
    { id: 'cash', label: props.labels.cash, value: props.allocation.cash },
    { id: 'invest', label: props.labels.invest, value: props.allocation.invest },
    ...(props.debtAvailable
      ? [{ id: 'debt', label: props.labels.debt, value: props.allocation.debt }]
      : []),
  ].map((item) => ({ ...item, value: Math.round(Number(item.value) || 0) })),
)
</script>

<style scoped lang="scss">
.strategy-allocation {
  display: grid;
  gap: var(--space-3);
}

.strategy-allocation__bar {
  display: flex;
  height: var(--financial-chart-bar-height);
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-chart-track);
}

.strategy-allocation__bar i {
  display: block;
  min-width: 0;
}

.strategy-allocation__shares {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: var(--space-3);
  margin: 0;
}

.strategy-allocation__shares > div {
  display: grid;
  justify-items: center;
  gap: var(--space-1);
  min-width: 0;
  background: transparent;
  text-align: center;
}

.strategy-allocation__shares dd,
.strategy-allocation__shares dt {
  margin: 0;
  overflow-wrap: anywhere;
}

.strategy-allocation__bar .cash {
  background: var(--color-chart-cash);
}
.strategy-allocation__bar .invest {
  background: var(--color-chart-investments);
}
.strategy-allocation__bar .debt {
  background: var(--color-chart-lifestyle);
}
</style>
