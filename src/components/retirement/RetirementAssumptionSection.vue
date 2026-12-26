<template>
  <q-expansion-item
    class="assumption-section"
    expand-icon="expand_more"
    header-class="assumption-section__header"
    :default-opened="defaultOpened"
  >
    <template #header>
      <span class="assumption-section__heading">
        <h3 class="app-card-title">{{ title }}</h3>
        <small class="app-caption">{{ caption }}</small>
      </span>
    </template>
    <div class="assumption-section__content">
      <slot />
    </div>
  </q-expansion-item>
</template>

<script setup>
// A collapsible group of advanced assumptions: the caption says what it holds while it is closed.
defineProps({
  title: { type: String, required: true },
  caption: { type: String, required: true },
  defaultOpened: Boolean,
})
</script>

<style scoped>
.assumption-section + .assumption-section {
  border-top: 1px solid var(--color-line);
}
.assumption-section :deep(.assumption-section__header) {
  padding: var(--space-3) 0;
}
.assumption-section__heading {
  display: grid;
  flex: 1;
  gap: var(--card-title-subtitle-gap);
  min-width: 0;
}
.assumption-section__heading h3 {
  margin: 0;
}
.assumption-section__content {
  display: grid;
  gap: var(--space-3);
  padding-bottom: var(--space-4);
}
</style>
