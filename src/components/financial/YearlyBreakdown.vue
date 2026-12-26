<template>
  <div class="yearly-breakdown">
    <q-select
      :model-value="year"
      :options="yearOptions"
      emit-value
      map-options
      outlined
      dense
      options-dense
      :label="selectLabel"
      @update:model-value="emit('update:year', $event)"
    />
    <p class="app-caption">{{ note }}</p>
    <section v-for="group in groups" :key="group.id" class="yearly-breakdown__group">
      <h4 class="app-section-label">{{ group.title }}</h4>
      <div v-for="line in group.lines" :key="line.label" class="yearly-breakdown__line">
        <span :class="['app-body', { 'yearly-breakdown__sub': line.sub }]">{{ line.label }}</span>
        <strong class="app-row-value">{{ line.value }}</strong>
      </div>
    </section>
  </div>
</template>

<script setup>
// One year of a projection as groups of labelled amounts. Your Strategy and Retirement fill it.
defineProps({
  year: { type: Number, required: true },
  // [{ value, label }]
  yearOptions: { type: Array, required: true },
  selectLabel: { type: String, required: true },
  note: { type: String, required: true },
  // [{ id, title, lines: [{ label, value, sub }] }], already formatted.
  groups: { type: Array, required: true },
})
const emit = defineEmits(['update:year'])
</script>

<style scoped>
.yearly-breakdown {
  display: grid;
  gap: var(--space-4);
}
.yearly-breakdown p,
.yearly-breakdown h4 {
  margin: 0;
}
.yearly-breakdown__group {
  display: grid;
  gap: var(--space-2);
}
.yearly-breakdown__line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}
.yearly-breakdown__sub {
  padding-left: var(--space-4);
  color: var(--color-copy);
}
</style>
