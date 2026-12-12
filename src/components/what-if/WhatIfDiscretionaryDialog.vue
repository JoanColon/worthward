<template>
  <q-dialog
    :model-value="modelValue"
    :position="$q.screen.lt.sm ? 'bottom' : undefined"
    :persistent="saving"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <q-card
      class="app-info-dialog responsive-info-card discretionary-sheet"
      role="dialog"
      :aria-label="t('whatIf.discretionary.reduceTitle')"
    >
      <div class="info-sheet-handle" aria-hidden="true"></div>
      <header class="app-info-heading discretionary-sheet__heading">
        <div>
          <h2>{{ t('whatIf.discretionary.reduceTitle') }}</h2>
          <p class="app-card-subtitle">{{ t('whatIf.discretionary.selectSubtitle') }}</p>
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

      <div class="discretionary-sheet__body">
        <div class="discretionary-sheet__kpi" aria-live="polite">
          <span class="app-kpi-supporting">{{ t('whatIf.discretionary.potentialSavings') }}</span>
          <strong class="app-kpi-value-secondary app-tone-positive">
            {{ formatCurrency(selection.totalMonthly.value)
            }}<small class="app-kpi-supporting">{{ t('whatIf.perMonth').trim() }}</small>
          </strong>
        </div>

        <p v-if="!groups.length" class="app-body discretionary-sheet__state">
          {{ t('whatIf.discretionary.empty') }}
        </p>
        <template v-else>
          <div class="discretionary-sheet__summary">
            <h3 class="app-section-label">{{ t('whatIf.discretionary.yourExpenses') }}</h3>
            <span class="discretionary-sheet__bulk">
              <q-btn
                flat
                dense
                no-caps
                color="primary"
                :label="t('whatIf.discretionary.selectAll')"
                :disable="saving"
                @click="selection.selectAll()"
              />
              <q-btn
                flat
                dense
                no-caps
                color="primary"
                :label="t('whatIf.discretionary.clearAll')"
                :disable="saving"
                @click="selection.clearAll()"
              />
            </span>
          </div>

          <section
            v-for="group in groups"
            :key="group.id"
            class="discretionary-sheet__group"
            :style="{ '--financial-list-item-accent': group.color }"
          >
            <div class="financial-list__row financial-list__row--static">
              <div class="financial-list__main">
                <span class="financial-list__icon"><q-icon :name="group.icon" /></span>
                <span class="financial-list__copy">
                  <strong>{{ group.name }}</strong>
                  <small>{{ formatCurrency(groupMonthly(group)) }}{{ perMonth }}</small>
                </span>
              </div>
              <q-checkbox
                color="primary"
                :model-value="selection.stateOf(group.rows.map(({ id }) => id))"
                :aria-label="group.name"
                :disable="saving"
                @update:model-value="selection.toggleMany(group.rows.map(({ id }) => id))"
              />
            </div>
            <div
              v-for="row in group.rows"
              :key="row.id"
              class="financial-list__row financial-list__row--sub financial-list__row--compact financial-list__row--static"
            >
              <q-checkbox
                color="primary"
                class="discretionary-sheet__check"
                :model-value="selection.has(row.id)"
                :aria-label="`${row.name} · ${group.name}`"
                :disable="saving"
                @update:model-value="selection.toggle(row.id, $event)"
              >
                <span class="app-body">{{ row.name }}</span>
              </q-checkbox>
              <span class="app-row-title">{{ formatCurrency(row.monthly) }}{{ perMonth }}</span>
            </div>
          </section>
        </template>
      </div>

      <footer class="discretionary-sheet__footer">
        <q-btn outline no-caps :label="t('common.cancel')" :disable="saving" @click="close" />
        <q-btn
          unelevated
          no-caps
          color="primary"
          :label="t('common.apply')"
          :loading="saving"
          @click="apply"
        />
      </footer>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useQuasar } from 'quasar'
import { expenseCategories } from '@/config/expense-categories'
import { expenseTrackingCategories } from '@/config/expense-tracking-categories'
import { financialCategoryColor } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'
import { useDiscretionarySelection } from '@/composables/useDiscretionarySelection'

// Simulation only: the dialog edits a local draft of expense ids; the parent decides what to persist.
const props = defineProps({
  modelValue: Boolean,
  // Discretionary expenses of the active scope (see `listDiscretionaryExpenses`).
  entries: { type: Array, required: true },
  selectedIds: { type: Array, default: () => [] },
  saving: Boolean,
})
const emit = defineEmits(['update:modelValue', 'apply'])
const { t } = useI18n()
const $q = useQuasar()
const selection = useDiscretionarySelection({ entries: () => props.entries })
const subcategoryNames = new Map(
  expenseTrackingCategories.map((entry) => [entry.id, entry.nameKey]),
)
const perMonth = computed(() => ` ${t('whatIf.perMonth').trim()}`)

const groups = computed(() => {
  const byCategory = new Map()
  for (const entry of props.entries) {
    const category = expenseCategories.find(({ id }) => id === entry.categoryId)
    const group = byCategory.get(entry.categoryId) || {
      id: entry.categoryId,
      name: category ? t(category.nameKey) : entry.categoryId,
      icon: category?.icon || 'category',
      color: financialCategoryColor('expenses', entry.categoryId),
      rows: [],
    }
    const subcategoryKey = subcategoryNames.get(entry.subcategoryId)
    group.rows.push({
      id: entry.id,
      name: entry.name || (subcategoryKey ? t(subcategoryKey) : group.name),
      monthly: entry.monthly,
      rawAnnual: entry.rawAnnual,
    })
    byCategory.set(entry.categoryId, group)
  }
  return [...byCategory.values()].sort((left, right) => groupMonthly(right) - groupMonthly(left))
})

// Each opening starts from the saved selection, dropping expenses no longer discretionary.
watch(
  () => props.modelValue,
  (open) => {
    if (open) selection.begin(props.selectedIds)
  },
  { immediate: true },
)

function groupMonthly(group) {
  return group.rows.reduce((sum, row) => sum + row.monthly, 0)
}
function apply() {
  emit('apply', selection.ids.value)
}
function close() {
  if (!props.saving) emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
// Layout only: fixed heading and footer, scrolling list; rows come from the shared financial-list.
.discretionary-sheet {
  --financial-list-padding: var(--space-5);

  display: flex;
  flex-direction: column;
  max-height: calc(var(--app-visual-viewport-height, 100dvh) - 2rem);
  overflow: hidden;
}

.discretionary-sheet__heading {
  padding: var(--space-4) var(--financial-list-padding) var(--space-2);
}

.discretionary-sheet__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 0 var(--financial-list-padding) var(--space-4);
}

.discretionary-sheet__kpi {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-3) 0 var(--space-2);
}

.discretionary-sheet__kpi strong small {
  margin-left: var(--space-2);
}

.discretionary-sheet__summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) 0 var(--space-1);
}

.discretionary-sheet__bulk {
  display: flex;
  gap: var(--space-1);
}

.discretionary-sheet__group + .discretionary-sheet__group {
  border-top: 1px solid var(--color-line);
}

.discretionary-sheet__check {
  min-width: 0;
  flex: 1 1 auto;
}

.discretionary-sheet__state {
  padding: var(--space-6) 0;
  text-align: center;
}

.discretionary-sheet__footer {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  padding: var(--space-3) var(--financial-list-padding)
    max(var(--space-4), env(safe-area-inset-bottom));
  border-top: 1px solid var(--color-line);
}
</style>
