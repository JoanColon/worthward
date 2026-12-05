<template>
  <section class="setup-panel">
    <h1 class="app-page-title">{{ t('expenses.planning.setupTitle') }}</h1>
    <p>{{ t('expenses.planning.setupCopy') }}</p>
    <q-form @submit="submit">
      <div class="estimate-grid">
        <q-input
          v-for="category in availableCategories"
          :key="category.id"
          v-model="amounts[category.id]"
          type="number"
          min="0"
          step="0.01"
          outlined
          :label="t(category.nameKey)"
          :prefix="currencySymbol"
          :suffix="t('dashboard.month')"
          :disable="saving"
          :rules="[validAmount]"
        >
          <template #prepend><q-icon :name="category.icon" /></template>
        </q-input>
      </div>
      <p v-if="!estimates.length" class="text-caption">{{ t('expenses.planning.emptySetup') }}</p>
      <div class="row justify-end q-gutter-sm">
        <q-btn
          v-if="adding"
          flat
          no-caps
          :label="t('common.cancel')"
          :disable="saving"
          @click="$emit('cancel')"
        />
        <q-btn
          type="submit"
          unelevated
          no-caps
          color="primary"
          :loading="saving"
          :disable="!estimates.length"
          :label="t(adding ? 'expenses.planning.addCategory' : 'expenses.planning.createPlan')"
        />
      </div>
    </q-form>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { expenseCategories } from '@/config/expense-categories'
import { currencySymbol } from '@/utils/formatters'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
const props = defineProps({
  saving: Boolean,
  adding: Boolean,
  excluded: { type: Array, default: () => [] },
})
const emit = defineEmits(['save', 'cancel'])
const { t } = useI18n()
const amounts = ref({})
const availableCategories = computed(() =>
  expenseCategories.filter(({ id }) => !props.excluded.includes(id)),
)
const blank = (value) => value == null || String(value).trim() === ''
const estimates = computed(() =>
  availableCategories.value
    .filter(({ id }) => !blank(amounts.value[id]))
    .map((category) => ({
      categoryId: category.id,
      itemName: t(category.nameKey),
      amount: normalizeNonNegativeMoneyOrNull(amounts.value[category.id]),
    })),
)
const validAmount = (value) =>
  blank(value) || normalizeNonNegativeMoneyOrNull(value) !== null || t('expenses.validation.amount')
function submit() {
  if (estimates.value.length && estimates.value.every(({ amount }) => amount !== null))
    emit('save', estimates.value)
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
.setup-panel {
  padding: var(--space-4);
}
.setup-panel h1 {
  font-size: var(--text-title-size, 1.75rem);
  margin-top: 0;
}
.setup-panel p {
  color: var(--color-copy);
  max-width: 42rem;
}
.estimate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
  gap: var(--space-3);
  margin: var(--space-4) 0;
}
</style>
