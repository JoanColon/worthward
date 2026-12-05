<template>
  <section class="setup-panel" :class="{ 'setup-panel--dialog': adding }">
    <div class="setup-copy">
      <h1>
        {{ t(adding ? 'expenses.planning.addCategoriesTitle' : 'expenses.planning.setupTitle') }}
      </h1>
      <p>{{ t(adding ? 'expenses.planning.addCategoriesCopy' : 'expenses.planning.setupCopy') }}</p>
    </div>

    <div class="category-grid">
      <button
        v-for="category in availableCategories"
        :key="category.id"
        type="button"
        class="category-choice"
        :class="{ selected: selected.includes(category.id) }"
        :aria-pressed="selected.includes(category.id)"
        :disabled="saving"
        @click="toggle(category.id)"
      >
        <span class="category-icon"><q-icon :name="category.icon" /></span>
        <span>
          <strong>{{ t(category.nameKey) }}</strong>
          <small>{{ t(category.descriptionKey) }}</small>
        </span>
        <q-icon
          class="selection-mark"
          :name="selected.includes(category.id) ? 'check_circle' : 'add_circle_outline'"
        />
      </button>
    </div>

    <div class="setup-actions">
      <q-btn
        v-if="adding"
        outline
        no-caps
        :label="t('common.cancel')"
        :disable="saving"
        @click="$emit('cancel')"
      />
      <q-btn
        unelevated
        no-caps
        color="primary"
        class="app-btn--wide app-btn--mobile-block"
        :loading="saving"
        :disable="!selected.length"
        :label="t(adding ? 'expenses.planning.addCategoriesAction' : 'common.continue')"
        @click="$emit('save', selected)"
      />
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { expenseCategories } from '@/config/expense-categories'

const props = defineProps({
  saving: Boolean,
  adding: Boolean,
  excluded: { type: Array, default: () => [] },
})
defineEmits(['save', 'cancel'])
const { t } = useI18n()
const selected = ref([])
const availableCategories = computed(() =>
  expenseCategories.filter(({ id }) => !props.excluded.includes(id)),
)

// Lets the hosting dialog confirm before discarding a pending selection.
defineExpose({ selected })

function toggle(categoryId) {
  selected.value = selected.value.includes(categoryId)
    ? selected.value.filter((id) => id !== categoryId)
    : [...selected.value, categoryId]
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

@include category-setup($choice-min-height: 6rem, $dialog: true, $mobile-choice-min-height: 5.5rem);

.category-icon {
  background: var(--color-red-soft);
  color: var(--color-financial-expenses);
}
</style>
