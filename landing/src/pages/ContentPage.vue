<template>
  <div class="landing">
    <SiteHeader />
    <main
      class="wrap content-section"
      style="min-height: 65vh; padding-top: 90px; padding-bottom: 100px"
    >
      <div class="eyebrow dark">WORTHWARD GUIDE</div>
      <h1 style="font-size: clamp(2.4rem, 5vw, 4rem); line-height: 1.12; margin: 20px 0">
        {{ content.title }}
      </h1>
      <p style="font-size: 1.15rem; max-width: 680px; color: #52645c">{{ content.description }}</p>
      <div style="display: grid; gap: 16px; max-width: 760px; margin-top: 38px">
        <router-link
          v-for="item in content.items"
          :key="item.to"
          :to="item.to"
          style="
            display: block;
            padding: 22px;
            border: 1px solid #dce8e0;
            border-radius: 16px;
            text-decoration: none;
            color: #063d30;
            font-weight: 600;
          "
          >{{ item.title }} →</router-link
        >
      </div>
    </main>
    <SiteFooter />
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { useHead } from '@unhead/vue'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { BRAND } from '../config/brand.js'
const props = defineProps({ section: { type: String, required: true } })
const pages = {
  'how-to': {
    title: `How to use ${BRAND.name}`,
    description: 'Practical guides to understand your finances and plan ahead.',
    items: [{ title: 'Getting started', to: '/how-to/getting-started/' }],
  },
  pricing: {
    title: 'Simple pricing',
    description:
      'Start with a free personal workspace. Advanced planning and shared workspaces are part of Pro.',
    items: [{ title: 'Explore the app', to: '/' }],
  },
  'getting-started': {
    title: 'Getting started',
    description:
      'Start with your assets, liabilities, income and expenses to build a clear picture of your finances.',
    items: [{ title: 'All tutorials', to: '/how-to/' }],
  },
}
const content = computed(() => pages[props.section] || pages['how-to'])
useHead({
  title: computed(() => `${content.value.title} | ${BRAND.name}`),
  meta: [{ name: 'description', content: computed(() => content.value.description) }],
})
</script>
