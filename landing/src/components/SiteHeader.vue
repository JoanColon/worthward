<template>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="/" :aria-label="`${BRAND.name} home`"
        ><WorthwardMark /><span>{{ BRAND.wordmark }}<b>.</b></span></a
      >
      <nav class="desktop-nav" aria-label="Primary">
        <a
          v-for="link in NAV_LINKS"
          :key="link.href"
          :href="link.href"
          :aria-current="link.section === section ? 'page' : undefined"
          >{{ link.label }}</a
        >
      </nav>
      <div class="header-actions">
        <a class="button primary small" :href="registerUrl"
          >Get started <q-icon name="arrow_forward"
        /></a>
      </div>
      <q-btn
        class="mobile-menu"
        flat
        round
        :icon="menuOpen ? 'close' : 'menu'"
        :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen"
      />
    </div>
    <nav v-if="menuOpen" class="mobile-nav" aria-label="Primary" @click="menuOpen = false">
      <a v-for="link in NAV_LINKS" :key="link.href" :href="link.href">{{ link.label }}</a
      ><a class="button primary" :href="registerUrl">Get started</a>
    </nav>
  </header>
</template>

<script setup>
import { ref } from 'vue'
import WorthwardMark from './WorthwardMark.vue'
import { BRAND, NAV_LINKS, registerUrl } from '../config/brand.js'

defineProps({ section: { type: String, default: '' } })
const menuOpen = ref(false)
</script>
