<template>
  <footer>
    <div class="wrap footer-grid">
      <div>
        <div class="brand">
          <WorthwardMark /><span>{{ BRAND.wordmark }}<b>.</b></span>
        </div>
        <p>A clearer view of your finances and the path ahead.</p>
      </div>
      <nav aria-label="Site">
        <a v-for="link in NAV_LINKS" :key="link.href" :href="link.href">{{ link.label }}</a>
      </nav>
      <nav aria-label="Legal">
        <a href="/privacy/">Privacy</a><a href="/terms/">Terms</a
        ><a href="/privacy/#delete-account">Delete account</a>
      </nav>
    </div>
    <div class="wrap copyright">© {{ new Date().getFullYear() }} {{ BRAND.name }}</div>
  </footer>
</template>

<script setup>
import WorthwardMark from './WorthwardMark.vue'
import { BRAND, NAV_LINKS } from '../config/brand.js'
</script>
