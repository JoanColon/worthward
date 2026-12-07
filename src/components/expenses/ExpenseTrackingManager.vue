<template>
  <q-dialog
    :model-value="modelValue"
    :position="$q.screen.lt.sm ? 'bottom' : undefined"
    :persistent="saving"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <q-card
      class="app-info-dialog responsive-info-card tracking-sheet"
      role="dialog"
      :aria-label="t('expenseTracker.manage.title')"
    >
      <div class="info-sheet-handle" aria-hidden="true"></div>
      <header class="app-info-heading tracking-sheet__heading">
        <div>
          <h2>{{ t('expenseTracker.manage.title') }}</h2>
          <p class="app-card-subtitle">{{ t('expenseTracker.manage.subtitle') }}</p>
        </div>
        <q-btn
          flat
          round
          dense
          icon="close"
          :aria-label="t('common.close')"
          :disable="saving"
          @click="close"
        />
      </header>

      <div class="tracking-sheet__body">
        <div v-if="loading" class="tracking-sheet__state">
          <q-spinner color="primary" />
        </div>
        <div v-else-if="error" class="tracking-sheet__state" role="alert">
          <p class="app-body text-negative">{{ error }}</p>
          <q-btn flat no-caps color="primary" :label="t('common.retry')" @click="load" />
        </div>
        <p v-else-if="!expenses.setupCompleted" class="app-body tracking-sheet__state">
          {{ t('expenses.redesign.setupRequired') }}
        </p>
        <p v-else-if="!categories.length" class="app-body tracking-sheet__state">
          {{ t('expenseTracker.manage.empty') }}
        </p>
        <template v-else>
          <div class="tracking-sheet__summary">
            <h3 class="app-section-label">{{ t('expenseTracker.manage.yourExpenses') }}</h3>
            <span class="app-caption" aria-live="polite">{{
              t('expenseTracker.manage.enabledCount', { count: enabledCount }, enabledCount)
            }}</span>
          </div>

          <section
            v-for="category in categories"
            :key="category.id"
            class="tracking-sheet__group"
            :style="{ '--financial-list-item-accent': category.color }"
          >
            <div v-if="category.simpleId" class="financial-list__row financial-list__row--static">
              <div class="financial-list__main">
                <span class="financial-list__icon"><q-icon :name="category.icon" /></span>
                <span class="financial-list__copy">
                  <strong>{{ category.name }}</strong>
                  <small>{{ t('expenseTracker.manage.categoryTotal') }}</small>
                </span>
              </div>
              <q-toggle
                color="positive"
                :model-value="isEnabled(category.simpleId)"
                :aria-label="category.name"
                :disable="locked"
                @update:model-value="toggle(category.simpleId, $event)"
              />
            </div>
            <div
              v-else
              class="financial-list__row"
              role="button"
              tabindex="0"
              :aria-expanded="String(expandedCategoryId === category.id)"
              :aria-controls="`tracking-sheet-${category.id}`"
              @click="toggleExpanded(category.id)"
              @keydown.enter.self="toggleExpanded(category.id)"
              @keydown.space.self.prevent="toggleExpanded(category.id)"
            >
              <div class="financial-list__main">
                <span class="financial-list__icon"><q-icon :name="category.icon" /></span>
                <span class="financial-list__copy">
                  <strong>{{ category.name }}</strong>
                  <small>{{
                    t('expenseTracker.manage.trackedOf', {
                      tracked: trackedIn(category),
                      total: category.rows.length,
                    })
                  }}</small>
                </span>
              </div>
              <q-icon
                name="expand_more"
                class="financial-list__chevron"
                :class="{ 'financial-list__chevron--open': expandedCategoryId === category.id }"
                aria-hidden="true"
              />
            </div>

            <div
              v-if="category.simpleId && pendingStopId === category.simpleId"
              class="tracking-sheet__confirm"
              role="alert"
            >
              <p class="app-body">{{ t('expenseTracker.manage.stopConfirm') }}</p>
              <div class="tracking-sheet__actions">
                <q-btn
                  flat
                  no-caps
                  :label="t('common.cancel')"
                  :disable="saving"
                  @click="pendingStopId = null"
                />
                <q-btn
                  unelevated
                  no-caps
                  color="negative"
                  :label="t('expenseTracker.manage.stop')"
                  :loading="saving"
                  @click="save(category.simpleId, false)"
                />
              </div>
            </div>

            <div
              v-if="!category.simpleId && expandedCategoryId === category.id"
              :id="`tracking-sheet-${category.id}`"
            >
              <template v-for="row in category.rows" :key="row.id">
                <div
                  class="financial-list__row financial-list__row--sub financial-list__row--compact financial-list__row--static"
                >
                  <div class="financial-list__main">
                    <span
                      class="financial-list__dot"
                      :class="{ 'financial-list__dot--neutral': row.unclassified }"
                      aria-hidden="true"
                    />
                    <span class="app-body">{{ row.name }}</span>
                  </div>
                  <q-toggle
                    color="positive"
                    :model-value="isEnabled(row.id)"
                    :aria-label="`${row.name} · ${category.name}`"
                    :disable="locked"
                    @update:model-value="toggle(row.id, $event)"
                  />
                </div>
                <div v-if="pendingStopId === row.id" class="tracking-sheet__confirm" role="alert">
                  <p class="app-body">{{ t('expenseTracker.manage.stopConfirm') }}</p>
                  <div class="tracking-sheet__actions">
                    <q-btn
                      flat
                      no-caps
                      :label="t('common.cancel')"
                      :disable="saving"
                      @click="pendingStopId = null"
                    />
                    <q-btn
                      unelevated
                      no-caps
                      color="negative"
                      :label="t('expenseTracker.manage.stop')"
                      :loading="saving"
                      @click="save(row.id, false)"
                    />
                  </div>
                </div>
              </template>
            </div>
          </section>

          <p class="app-caption tracking-sheet__hint">
            <q-icon name="info" aria-hidden="true" />
            {{ t('expenseTracker.manage.planningHint') }}
          </p>
        </template>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { expenseCategories } from '@/config/expense-categories'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { financialCategoryColor } from '@/config/chart-theme'
import { useExpensesStore } from '@/stores/expenses-store'
import { useExpenseTrackingStore } from '@/stores/expense-tracking-store'
import { useFinancialYearsStore } from '@/stores/financial-years-store'
import { expenseTrackingOptions } from '@/domain/financial/expense-tracking-options'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'

// Tracker only switches preferences for expenses that already exist in Planning.
const props = defineProps({
  modelValue: Boolean,
  workspaceId: { type: String, required: true },
  initialSubcategoryId: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'changed'])
const { t } = useI18n()
const $q = useQuasar()
const expenses = useExpensesStore()
const tracking = useExpenseTrackingStore()
const years = useFinancialYearsStore()
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const expandedCategoryId = ref('')
const pendingStopId = ref(null)
const readOnly = computed(() => isDemoWorkspaceId(props.workspaceId))
const locked = computed(() => saving.value || readOnly.value)
const definitions = new Map(expenseTrackingCategories.map((entry) => [entry.id, entry]))

// Planning is the only source: enabled categories and their eligible, existing items. The
// taxonomy only names rows. Order follows Planning (largest first, Unclassified last) and never
// depends on tracking state, so rows do not move when a toggle changes.
const categories = computed(() =>
  expenseTrackingOptions(expenses.config, expenses.itemsForCategory).map((option) => {
    const category = expenseCategories.find(({ id }) => id === option.id)
    return {
      id: option.id,
      name: t(category.nameKey),
      icon: category.icon,
      color: financialCategoryColor('expenses', option.id),
      simpleId: option.simpleId,
      rows: option.simpleId
        ? []
        : option.rows.map((row) => ({ ...row, name: t(definitions.get(row.id).nameKey) })),
      annual: option.annual,
    }
  }),
)
const enabledCount = computed(() =>
  categories.value.reduce(
    (sum, category) =>
      sum + (category.simpleId ? Number(isEnabled(category.simpleId)) : trackedIn(category)),
    0,
  ),
)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    expandedCategoryId.value = ''
    pendingStopId.value = null
    load()
  },
  { immediate: true },
)

function isEnabled(id) {
  return tracking.enabledSubcategories.includes(id)
}
function trackedIn(category) {
  return category.rows.filter(({ id }) => isEnabled(id)).length
}
function toggleExpanded(categoryId) {
  expandedCategoryId.value = expandedCategoryId.value === categoryId ? '' : categoryId
  pendingStopId.value = null
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    await Promise.all([
      expenses.loadConfig(props.workspaceId, true),
      tracking.loadPreferences(props.workspaceId, true),
      years.load(props.workspaceId),
    ])
    if (expenses.error) throw expenses.error
    await Promise.all(
      Object.keys(expenses.config?.categories || {}).map((id) =>
        expenses.loadCategory(props.workspaceId, id, true),
      ),
    )
    if (expenses.error) throw expenses.error
    expandedCategoryId.value =
      categories.value.find(
        (category) =>
          !category.simpleId && category.rows.some(({ id }) => id === props.initialSubcategoryId),
      )?.id || ''
  } catch {
    error.value = t('expenseTracker.errors.load')
  } finally {
    loading.value = false
  }
}
function toggle(id, enabled) {
  if (locked.value) return
  if (enabled) save(id, true)
  else pendingStopId.value = id
}
// One request at a time; preferences only change from the confirmed server selection, so a
// failure leaves the toggles on the persisted state.
async function save(id, enabled) {
  if (locked.value) return
  saving.value = true
  try {
    const result = await expenses.planMutation(props.workspaceId, 'configureExpenseTracking', {
      subcategoryId: id,
      enabled,
    })
    tracking.acceptCommittedPreferences(props.workspaceId, result.enabledSubcategories)
    pendingStopId.value = null
    emit('changed')
  } catch (failure) {
    $q.notify({
      type: 'negative',
      message: t('expenseTracker.errors.save'),
      caption: failure.message,
    })
  } finally {
    saving.value = false
  }
}
function close() {
  if (!saving.value) emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
// Layout only: fixed heading, scrolling list, rows come from the shared financial-list.
.tracking-sheet {
  --financial-list-padding: var(--space-5);

  display: flex;
  flex-direction: column;
  max-height: calc(var(--app-visual-viewport-height, 100dvh) - 2rem);
  overflow: hidden;
}

.tracking-sheet__heading {
  padding: var(--space-4) var(--financial-list-padding) var(--space-2);
}

.tracking-sheet__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 0 var(--financial-list-padding) var(--space-4);
}

.tracking-sheet__summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) 0 var(--space-1);
}

.tracking-sheet__group + .tracking-sheet__group {
  border-top: 1px solid var(--color-line);
}

.tracking-sheet__state {
  display: grid;
  justify-items: center;
  gap: var(--space-2);
  padding: var(--space-6) 0;
  text-align: center;
}

.tracking-sheet__confirm {
  margin-bottom: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-button);
  background: var(--color-surface-soft);
}

.tracking-sheet__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.tracking-sheet__hint {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-line);
}
</style>
