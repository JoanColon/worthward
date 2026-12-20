<template>
  <dl class="sim-kpis">
    <div v-for="item in items" :key="item.label">
      <dt>{{ item.label }}</dt>
      <dd>{{ item.value }}</dd>
      <dd v-if="item.note" class="sim-note">{{ item.note }}</dd>
    </div>
  </dl>
</template>

<script setup>
defineProps({ items: { type: Array, required: true } })
</script>
