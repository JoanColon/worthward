<template>
  <AppCard v-if="months.length" :padded="false" class="history-records">
    <div class="history-records__header">
      <div>
        <h3 class="app-card-title">{{ t('progress.records.title') }}</h3>
        <p class="app-card-subtitle">{{ t('progress.records.description') }}</p>
      </div>
      <q-select
        v-model="period"
        :options="monthOptions"
        :label="t('progress.records.month')"
        emit-value
        map-options
        outlined
        dense
        hide-bottom-space
        class="history-records__month"
      />
    </div>

    <AppPeriodSwitch
      v-model="section"
      :aria-label="t('progress.records.section')"
      :options="sectionOptions"
      variant="light"
      size="responsive"
    />

    <p v-if="!items.length" class="app-caption history-records__empty">
      {{ t('progress.records.empty') }}
    </p>
    <div v-else class="history-records__list">
      <div v-for="item in items" :key="item.id" class="history-row">
        <span class="history-row__copy">
          <strong class="app-row-title">{{ item.name }}</strong>
          <small v-if="item.reconciled" class="app-caption">
            {{ t('progress.records.reconciled') }}
          </small>
        </span>
        <b class="app-row-value">{{ formatCurrency(item.value) }}</b>
        <q-btn
          v-if="!item.reconciled"
          flat
          round
          dense
          icon="edit"
          :aria-label="t('progress.records.edit', { name: item.name })"
          @click="open(item)"
        />
        <q-btn
          v-else
          flat
          dense
          no-caps
          color="primary"
          :label="t('progress.records.openTracker')"
          :to="trackerRoute"
        />
      </div>
    </div>
    <p class="app-caption history-records__note">{{ t('progress.records.note') }}</p>

    <q-dialog v-model="dialog" persistent>
      <AppFormDialog
        :title="t('progress.records.dialogTitle', { name: editing?.name || '' })"
        :subtitle="`${monthLabel(period)} · ${t('progress.records.note')}`"
        :cancel-label="t('common.cancel')"
        width="28rem"
        :disabled="saving"
        @submit="save"
        @cancel="dialog = false"
      >
        <div class="dialog-field">
          <label>{{ t('progress.records.amount') }}</label>
          <q-input
            v-model.number="amount"
            :aria-label="t('progress.records.amount')"
            autofocus
            outlined
            hide-bottom-space
            type="number"
            inputmode="decimal"
            min="0"
            step="0.01"
            :prefix="currencySymbol"
            :rules="[(value) => validAmount(value) || t('progress.records.invalid')]"
          />
        </div>
        <template #actions>
          <div class="primary-actions">
            <q-btn
              outline
              no-caps
              :label="t('common.cancel')"
              :disable="saving"
              @click="dialog = false"
            />
            <q-btn
              type="submit"
              unelevated
              no-caps
              color="primary"
              :label="t('common.save')"
              :loading="saving"
              :disable="saving || !validAmount(amount)"
            />
          </div>
        </template>
      </AppFormDialog>
    </q-dialog>
  </AppCard>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import AppCard from '@/components/ui/AppCard.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import { correctableMonths, historyItems } from '@/domain/financial/history-records'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import { currencySymbol, formatCurrency } from '@/utils/formatters'

const props = defineProps({
  workspaceId: { type: String, required: true },
  documents: { type: Array, default: () => [] },
  currentPeriod: { type: String, required: true },
  saveCorrection: { type: Function, required: true },
})

const { t, locale } = useI18n()
const $q = useQuasar()
const period = ref(null)
const section = ref('assets')
const dialog = ref(false)
const saving = ref(false)
const editing = ref(null)
const amount = ref(0)

const months = computed(() => correctableMonths(props.documents, props.currentPeriod))
const monthOptions = computed(() =>
  months.value.map((value) => ({ value, label: monthLabel(value) })),
)
const sectionOptions = computed(() =>
  ['assets', 'liabilities', 'income', 'expenses'].map((value) => ({
    value,
    label: t(`progress.records.sections.${value}`),
  })),
)
const items = computed(() =>
  period.value ? historyItems(props.documents, period.value, section.value) : [],
)
const trackerRoute = computed(() => ({
  name: 'expense-tracker',
  params: { workspaceId: props.workspaceId },
  query: { period: period.value },
}))

watch(
  months,
  (list) => {
    if (!list.includes(period.value)) period.value = list[0] || null
  },
  { immediate: true },
)

function monthLabel(value) {
  if (!value) return ''
  const [year, month] = value.split('-').map(Number)
  return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  )
}
function validAmount(value) {
  return value !== '' && value != null && normalizeNonNegativeMoneyOrNull(value) !== null
}
function open(item) {
  editing.value = item
  amount.value = item.editValue
  dialog.value = true
}
async function save() {
  if (!validAmount(amount.value) || saving.value) return
  saving.value = true
  try {
    await props.saveCorrection({
      period: period.value,
      section: section.value,
      itemId: editing.value.id,
      value: Number(amount.value),
    })
    dialog.value = false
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
</script>

<style scoped lang="scss">
.history-records {
  display: grid;
  gap: 0.75rem;
  margin-top: 1.25rem;
  padding: var(--card-padding);
}
.history-records__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}
.history-records__month {
  min-width: 12rem;
}
.history-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 0.7rem;
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--color-line);
}
.history-row:last-child {
  border-bottom: 0;
}
.history-row__copy strong,
.history-row__copy small {
  display: block;
}
.history-row b {
  white-space: nowrap;
}
</style>
