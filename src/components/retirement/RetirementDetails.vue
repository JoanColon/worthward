<template>
  <q-expansion-item
    v-model="open"
    class="retirement-details"
    expand-icon="expand_more"
    header-class="retirement-details__header"
  >
    <template #header>
      <h2 class="app-card-title">{{ t('retirement.details.title') }}</h2>
      <span class="retirement-details__tabs">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="retirement-details__tab app-body"
          :class="{ 'is-active': open && active === tab.id }"
          :aria-pressed="open && active === tab.id"
          @click.stop="choose(tab.id)"
        >
          <q-icon :name="tab.icon" size="sm" aria-hidden="true" />
          {{ tab.label }}
        </button>
      </span>
    </template>
    <div class="retirement-details__body">
      <template v-if="active === 'yearly'">
        <RetirementTotals :plan="plan" />
        <RetirementYearlyBreakdown :plan="plan" />
      </template>
      <RetirementHowItWorks v-else />
    </div>
  </q-expansion-item>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import RetirementHowItWorks from '@/components/retirement/RetirementHowItWorks.vue'
import RetirementTotals from '@/components/retirement/RetirementTotals.vue'
import RetirementYearlyBreakdown from '@/components/retirement/RetirementYearlyBreakdown.vue'

defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const { t } = useI18n()

const open = ref(false)
const active = ref('yearly')
const tabs = computed(() => [
  { id: 'yearly', icon: 'table_rows', label: t('retirement.details.yearly.title') },
  { id: 'how', icon: 'help_outline', label: t('retirement.details.howItWorks.title') },
])
// Choosing a section opens the card on it.
function choose(id) {
  active.value = id
  open.value = true
}
</script>

<style scoped lang="scss">
.retirement-details :deep(.retirement-details__header) {
  display: flex;
  align-items: center;
  gap: var(--space-5);
  padding: 0;
}
.retirement-details :deep(.q-item__section--main) {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-5);
}
.retirement-details__tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  padding-left: var(--space-5);
  border-left: 1px solid var(--color-line);
}
.retirement-details__tab {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-copy);
  font: inherit;
  cursor: pointer;
}
.retirement-details__tab.is-active {
  color: var(--color-ink);
  font-weight: var(--font-weight-semibold);
}
.retirement-details__body {
  display: grid;
  gap: var(--space-4);
  padding-top: var(--space-4);
}
</style>
