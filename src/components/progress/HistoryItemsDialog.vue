<template>
  <q-dialog
    :model-value="modelValue"
    :maximized="$q.screen.lt.sm"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <q-card class="history-items">
      <header class="history-items__header">
        <div>
          <h2 class="app-card-title">{{ title }}</h2>
          <p class="app-card-subtitle">{{ subtitle }}</p>
        </div>
        <q-btn
          flat
          round
          dense
          icon="close"
          :aria-label="t('common.close')"
          @click="$emit('update:modelValue', false)"
        />
      </header>

      <ul class="history-items__list">
        <li v-for="item in items" :key="item.id" class="history-items__row">
          <template v-if="editingId === item.id">
            <form class="history-items__edit" @submit.prevent="save(item)">
              <strong class="app-row-title">{{ item.label }}</strong>
              <q-input
                v-model.number="amount"
                :aria-label="t('progress.records.amount')"
                autofocus
                outlined
                dense
                hide-bottom-space
                type="number"
                inputmode="decimal"
                min="0"
                step="0.01"
                :prefix="currencySymbol"
                :disable="saving"
                :error="!validAmount(amount)"
                :error-message="t('progress.records.invalid')"
                @keydown.esc.stop="editingId = null"
              />
              <small v-if="scoped" class="app-caption">{{ t('progress.history.scopeNote') }}</small>
              <span class="history-items__actions">
                <q-btn
                  flat
                  dense
                  no-caps
                  :label="t('common.cancel')"
                  :disable="saving"
                  @click="editingId = null"
                />
                <q-btn
                  type="submit"
                  unelevated
                  dense
                  no-caps
                  color="primary"
                  :label="t('common.save')"
                  :loading="saving"
                  :disable="saving || !validAmount(amount)"
                />
              </span>
            </form>
          </template>
          <template v-else>
            <span class="history-items__copy">
              <strong class="app-row-title">{{ item.label }}</strong>
              <small v-if="item.note" class="app-caption">{{ item.note }}</small>
            </span>
            <b class="app-row-value">{{ item.valueText }}</b>
            <q-btn
              v-if="item.correctable && canCorrect"
              flat
              round
              dense
              icon="edit"
              :aria-label="t('progress.records.edit', { name: item.label })"
              @click="startEdit(item)"
            />
            <q-btn
              v-else-if="item.reconciled"
              flat
              dense
              no-caps
              color="primary"
              :label="t('progress.records.openTracker')"
              :to="trackerRoute(item)"
            />
          </template>
        </li>
      </ul>
      <p v-if="!items.length" class="app-caption">{{ t('progress.history.noDetail') }}</p>
      <p class="app-caption history-items__footer">{{ footer }}</p>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import { currencySymbol } from '@/utils/formatters'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  items: { type: Array, default: () => [] },
  footer: { type: String, default: '' },
  canCorrect: { type: Boolean, default: false },
  workspaceId: { type: String, required: true },
  scoped: { type: Boolean, default: false },
  // Persists one correction `(item, value)`; rejects with the backend error.
  persist: { type: Function, required: true },
})
defineEmits(['update:modelValue'])

const { t } = useI18n()
const $q = useQuasar()
const editingId = ref(null)
const amount = ref(0)
const saving = ref(false)

watch(
  () => props.modelValue,
  () => {
    editingId.value = null
  },
)

function validAmount(value) {
  return value !== '' && value != null && normalizeNonNegativeMoneyOrNull(value) !== null
}
function startEdit(item) {
  editingId.value = item.id
  amount.value = item.record.editValue
}
async function save(item) {
  if (!validAmount(amount.value) || saving.value) return
  saving.value = true
  try {
    await props.persist(item, Number(amount.value))
    editingId.value = null
    $q.notify({ type: 'positive', message: t('progress.records.saved'), position: 'top' })
  } catch (error) {
    $q.notify({
      type: 'negative',
      message: error?.message || t('progress.records.error'),
      position: 'top',
    })
  } finally {
    saving.value = false
  }
}
const trackerRoute = (item) => ({
  name: 'expense-tracker',
  params: { workspaceId: props.workspaceId },
  query: { period: item.period },
})
</script>

<style scoped lang="scss">
.history-items {
  width: min(32rem, 100%);
  padding: var(--card-padding);
}

.history-items__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.history-items__list {
  margin: var(--space-3) 0 0;
  padding: 0;
  list-style: none;
}

.history-items__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-3);
  min-height: 3.5rem;
  border-top: 1px solid var(--color-line);
}

.history-items__copy {
  display: grid;
  min-width: 0;
}

.history-items__copy strong {
  overflow-wrap: anywhere;
}

.history-items__row b {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.history-items__edit {
  display: grid;
  grid-column: 1 / -1;
  gap: var(--space-2);
  padding: var(--space-3) 0;
}

.history-items__actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}

.history-items__footer {
  margin: var(--space-3) 0 0;
}
</style>
