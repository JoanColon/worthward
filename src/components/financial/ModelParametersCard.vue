<template>
  <AppCard :tone="tone" :padded="false" class="model-parameters">
    <q-expansion-item
      v-model="open"
      expand-icon="expand_more"
      header-class="model-parameters__header"
      @before-show="emit('beforeShow')"
    >
      <template #header>
        <div class="app-card__heading">
          <span class="app-card__icon"><q-icon :name="icon" /></span>
          <div class="app-card__copy">
            <h2 class="app-card-title">{{ title }}</h2>
            <p class="app-card-subtitle">{{ summary }}</p>
          </div>
        </div>
      </template>
      <div class="model-parameters__body"><slot /></div>
    </q-expansion-item>
  </AppCard>
</template>

<script setup>
import AppCard from '@/components/ui/AppCard.vue'

defineProps({
  title: { type: String, required: true },
  summary: { type: String, default: '' },
  icon: { type: String, default: 'trending_up' },
  tone: { type: String, default: 'primary' },
})

const open = defineModel({ type: Boolean, default: false })
const emit = defineEmits(['beforeShow'])
</script>

<style scoped lang="scss">
.model-parameters {
  overflow: hidden;
}

.model-parameters :deep(.model-parameters__header) {
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--card-padding);
}

.model-parameters :deep(.model-parameters__header > .q-item__section--side) {
  padding: 0;
}

.app-card__heading {
  flex: 1 1 auto;
}

.model-parameters__body {
  padding: 0 var(--card-padding) var(--card-padding);
}
</style>
