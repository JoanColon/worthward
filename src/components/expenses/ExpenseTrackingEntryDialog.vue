<template>
  <q-dialog v-model="dialogModel" persistent :maximized="$q.screen.lt.sm">
    <AppFormDialog
      class="entry-card"
      :title="t(subcategory.nameKey)"
      :cancel-label="t('common.cancel')"
      width="34rem"
      :disabled="saving"
      @submit="submit"
      @cancel="dialogModel = false"
    >
      <fieldset :disabled="saving" :inert="saving || undefined" class="entry-fields">
        <p v-if="keepsDecision" class="app-caption">
          {{ t('expenseTracker.daily.decisionKept') }}
        </p>
        <div class="dialog-field">
          <label>{{ t('expenseTracker.entry.amount') }}</label>
          <q-input
            v-model.number="amount"
            :aria-label="t('expenseTracker.entry.amount')"
            autofocus
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            lazy-rules="ondemand"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="0.01"
            :prefix="currencySymbol"
            :rules="[(value) => Number(value) > 0 || t('expenseTracker.validation.amount')]"
          >
            <template #prepend><q-icon :name="subcategory.icon" /></template>
          </q-input>
        </div>

        <div v-if="!item && itemOptions.length > 1" class="dialog-field">
          <label>{{ t('expenseTracker.entry.item') }}</label>
          <q-select
            v-model="itemId"
            :aria-label="t('expenseTracker.entry.item')"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            lazy-rules="ondemand"
            :disable="saving"
            emit-value
            map-options
            :options="itemOptions"
            :rules="[(value) => Boolean(value) || t('expenseTracker.validation.item')]"
          />
        </div>

        <div class="quick-amounts" :aria-label="t('expenseTracker.entry.quickAmounts')">
          <q-btn
            v-for="quickAmount in subcategory.quickAmounts"
            :key="quickAmount"
            outline
            no-caps
            color="primary"
            :label="formatCurrency(quickAmount)"
            @click="amount = quickAmount"
          />
        </div>

        <div class="dialog-field">
          <label>{{ t('expenseTracker.entry.date') }}</label>
          <q-input
            v-model="date"
            :aria-label="t('expenseTracker.entry.date')"
            outlined
            :dense="$q.screen.lt.sm"
            hide-bottom-space
            lazy-rules="ondemand"
            type="date"
            :min="`${period}-01`"
            :max="lastDate"
            :rules="[(value) => Boolean(value) || t('expenseTracker.validation.date')]"
          />
        </div>

        <OwnershipEditor
          v-if="members.length > 1"
          v-model="ownership"
          :members="members"
          @validity="ownershipValid = $event"
        />

        <q-expansion-item
          :label="t('expenseTracker.entry.notes')"
          icon="notes"
          :default-opened="Boolean(item?.notes)"
        >
          <div class="dialog-field">
            <q-input
              v-model="notes"
              :aria-label="t('expenseTracker.entry.notes')"
              outlined
              :dense="$q.screen.lt.sm"
              hide-bottom-space
              autogrow
              type="textarea"
            />
          </div>
        </q-expansion-item>
      </fieldset>

      <template #actions>
        <div class="primary-actions">
          <q-btn
            outline
            no-caps
            :label="t('common.cancel')"
            :disable="saving"
            @click="dialogModel = false"
          />
          <q-btn
            type="submit"
            unelevated
            no-caps
            color="primary"
            :label="t('common.save')"
            :loading="saving"
            :disable="saving || !valid"
          />
        </div>
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import {
  trackingEntryDate,
  validTrackingEntryDate,
} from '../../../functions/shared/expenses/tracker-ux.js'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import OwnershipEditor from '@/components/financial/OwnershipEditor.vue'
import {
  cloneOwnershipAllocation,
  createSingleMemberOwnership,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { currencySymbol, formatCurrency } from '@/utils/formatters'

const props = defineProps({
  modelValue: Boolean,
  subcategory: { type: Object, required: true },
  item: { type: Object, default: null },
  expenseItems: { type: Array, default: () => [] },
  period: { type: String, required: true },
  members: { type: Array, required: true },
  preferredMemberId: { type: String, default: '' },
  saving: Boolean,
  keepsDecision: Boolean,
})
const emit = defineEmits(['update:modelValue', 'save'])
const { t } = useI18n()
const amount = ref(null)
const date = ref('')
const notes = ref('')
const itemId = ref(null)
const ownership = ref(createSingleMemberOwnership(props.preferredMemberId))
const ownershipValid = ref(false)

const dialogModel = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})
const lastDate = computed(() => {
  const [year, month] = props.period.split('-').map(Number)
  return `${props.period}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`
})
const itemOptions = computed(() =>
  props.expenseItems.map((item) => ({ value: item.id, label: item.itemName })),
)
const valid = computed(
  () =>
    normalizeNonNegativeMoneyOrNull(amount.value) > 0 &&
    validTrackingEntryDate(date.value, props.period) &&
    props.expenseItems.some((expense) => expense.id === itemId.value) &&
    (props.members.length === 1 || ownershipValid.value),
)

watch(
  () => props.modelValue,
  (open) => {
    if (open) seed()
  },
  { immediate: true },
)

function seed() {
  amount.value = props.item?.amount ?? null
  date.value = props.item ? timestampDate(props.item.date) : defaultDate()
  notes.value = props.item?.notes || ''
  itemId.value =
    props.item?.itemId || (props.expenseItems.length === 1 ? props.expenseItems[0].id : null)
  ownership.value = props.item?.ownership
    ? cloneOwnershipAllocation(props.item.ownership)
    : createSingleMemberOwnership(props.preferredMemberId || props.members[0]?.id)
  ownershipValid.value = isValidOwnershipAllocation(
    ownership.value,
    props.members.map(({ id }) => id),
  )
}

function defaultDate() {
  return trackingEntryDate(props.period)
}

function timestampDate(value) {
  const parsed = value?.toDate ? value.toDate() : new Date(value)
  return parsed.toISOString().slice(0, 10)
}

function submit() {
  if (!valid.value || props.saving) return
  emit('save', {
    amount: Number(amount.value),
    itemId: itemId.value,
    date: date.value,
    notes: notes.value,
    ownership: cloneOwnershipAllocation(ownership.value),
  })
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

@media (max-width: bp.$xs-max) {
  .entry-card :deep(.app-form-dialog__layout) {
    height: 100%;
    max-height: 100%;
  }
}

.entry-fields {
  border: 0;
  padding: 0;
  margin: 0;
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}

.dialog-field {
  @include financial-dialog-field;
  margin-bottom: 0;
}

.quick-amounts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.55rem;
  margin-top: -0.65rem;
}
</style>
