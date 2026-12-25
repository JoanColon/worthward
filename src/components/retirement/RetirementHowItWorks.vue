<template>
  <div class="retirement-how">
    <dl class="retirement-how__list">
      <div v-for="topic in topics" :key="topic">
        <dt class="app-row-title">{{ t(`retirement.details.howItWorks.${topic}`) }}</dt>
        <dd class="app-body">{{ t(`retirement.details.howItWorks.${topic}Body`) }}</dd>
      </div>
    </dl>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const topics = ['order', 'rate', 'cash', 'tax', 'limits']
</script>

<style scoped>
.retirement-how__list {
  display: grid;
  gap: var(--space-3);
  margin: 0;
}
.retirement-how__list dd {
  margin: var(--space-1) 0 0;
}
</style>
