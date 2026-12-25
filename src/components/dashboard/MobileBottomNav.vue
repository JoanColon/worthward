<template>
  <nav class="mobile-nav" :aria-label="t('navigation.primary')">
    <button
      v-for="item in items"
      :key="item.key"
      type="button"
      class="nav-button"
      :class="{ active: item.key === activeItem, featured: item.featured }"
      :aria-current="item.key === activeItem ? 'page' : undefined"
      @click="navigate(item.key)"
    >
      <q-icon :name="item.icon" />
      <span>{{ t(item.label) }}</span>
    </button>
  </nav>
  <FinancialModelSheet v-model="modelSheetOpen" @select="openModule" />
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import FinancialModelSheet from '@/components/dashboard/FinancialModelSheet.vue'
import { FINANCIAL_MODEL_ROUTE_NAMES } from '@/config/financial-model'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const modelSheetOpen = ref(false)
const items = [
  { key: 'home', icon: 'home', label: 'navigation.home' },
  { key: 'model', icon: 'account_balance', label: 'navigation.model' },
  { key: 'tracker', icon: 'add', label: 'navigation.tracker', featured: true },
  { key: 'progress', icon: 'bar_chart', label: 'navigation.progress' },
  { key: 'plan', icon: 'track_changes', label: 'navigation.plan' },
]
const routeByItem = {
  home: 'workspace-dashboard',
  tracker: 'expense-tracker',
  progress: 'progress',
  plan: 'plan',
}
const activeItem = computed(() => {
  const name = route.name
  if (name === 'workspace-dashboard') return 'home'
  if (FINANCIAL_MODEL_ROUTE_NAMES.includes(name)) return 'model'
  if (name === 'expense-tracker') return 'tracker'
  if (name === 'progress' || name === 'achievements') return 'progress'
  if (
    name === 'plan' ||
    name === 'what-if' ||
    name === 'what-if-strategy' ||
    name === 'what-if-retirement'
  )
    return 'plan'
  return null
})

function navigate(key) {
  if (key === 'model') {
    modelSheetOpen.value = true
    return
  }
  const workspaceId = route.params.workspaceId
  if (typeof workspaceId !== 'string') return
  router.push({ name: routeByItem[key], params: { workspaceId } })
}

function openModule(module) {
  const workspaceId = route.params.workspaceId
  if (typeof workspaceId !== 'string') return
  router.push({ name: module.routeName, params: { workspaceId } })
}
</script>

<style scoped lang="scss">
.mobile-nav {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  min-height: var(--mobile-nav-height);
  padding: 0.35rem max(0.65rem, env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(0.65rem, env(safe-area-inset-left));
  border-top: 1px solid var(--color-line);
  background: var(--color-surface-raised);
  backdrop-filter: blur(16px);
}

.nav-button {
  position: relative;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 0.2rem;
  border: 0;
  background: transparent;
  color: var(--color-copy);
  font-size: 0.72rem;
}

.nav-button.featured {
  color: var(--color-copy);
  font-weight: 400;
}

.nav-button.featured .q-icon {
  display: grid;
  place-items: center;
  width: 2.7rem;
  height: 2.7rem;
  margin-top: -1.15rem;
  border: 4px solid var(--color-surface-raised);
  border-radius: 50%;
  background: var(--color-primary);
  color: var(--color-inverse);
  box-shadow: 0 4px 10px rgb(52 95 141 / 16%);
}

.nav-button .q-icon {
  font-size: 1.55rem;
}

.nav-button.active {
  color: var(--color-primary);
  font-weight: var(--font-weight-semibold);
}

.nav-button:disabled {
  opacity: 0.42;
}
</style>
