<template>
  <q-avatar
    class="member-avatar"
    :size="size"
    :style="{
      '--member-avatar-background': `var(--avatar-${color}-background)`,
      '--member-avatar-text': `var(--avatar-${color}-text)`,
    }"
    aria-hidden="true"
  >
    <span class="member-avatar__initials">{{ initials || '?' }}</span>
  </q-avatar>
</template>

<script setup>
// Decorative: the host always shows or announces the member name.
defineProps({
  initials: { type: String, default: '' },
  color: { type: String, required: true },
  size: { type: String, default: '3rem' },
})
</script>
