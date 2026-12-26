<template>
  <q-banner rounded class="projection-warning strategy-viability" role="status">
    <template #avatar><q-icon name="warning_amber" /></template>
    <strong class="app-row-title">{{ title }}</strong>
    <p class="app-body">
      {{
        t('whatIf.strategy.viability.description', { amount: formatCurrency(viability.deficit) })
      }}
      {{ t(`whatIf.strategy.viability.${startsNow ? 'nothingToProject' : 'shownUntil'}`) }}
    </p>
    <template #action>
      <q-btn
        v-for="{ name, label } in links"
        :key="name"
        flat
        no-caps
        color="primary"
        :label="label"
        :to="{ name, params: { workspaceId } }"
      />
      <q-btn
        flat
        no-caps
        color="primary"
        :label="t('whatIf.strategy.viability.reviewReinvestment')"
        @click="emit('review-assumptions')"
      />
    </template>
  </q-banner>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { projectionMonthDate } from '@/utils/chart-time-axis'
import { formatCurrency, formatMonthYear } from '@/utils/formatters'

const props = defineProps({
  // `viability` of a projection that stops being viable.
  viability: { type: Object, required: true },
  asOfDate: { type: String, required: true },
})
const emit = defineEmits(['review-assumptions'])
const { t } = useI18n()
const { workspaceId } = useWorkspaceContext()

const startsNow = computed(() => props.viability.firstDeficitMonth === 1)
const title = computed(() =>
  startsNow.value
    ? t('whatIf.strategy.viability.titleNow')
    : t('whatIf.strategy.viability.title', {
        date: formatMonthYear(
          projectionMonthDate(props.asOfDate, props.viability.firstDeficitMonth),
        ),
      }),
)
const links = computed(() => [
  { name: 'income', label: t('whatIf.strategy.viability.reviewIncome') },
  { name: 'expenses', label: t('whatIf.strategy.viability.reviewExpenses') },
])
</script>

<style scoped>
.strategy-viability {
  margin-top: var(--space-3);
}
.strategy-viability p {
  margin: var(--space-1) 0 0;
}
</style>
