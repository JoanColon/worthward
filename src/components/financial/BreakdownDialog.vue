<template>
  <q-dialog :model-value="modelValue" persistent @update:model-value="!$event && requestClose()">
    <slot
      v-if="editing"
      name="form"
      :draft="editing.draft"
      :accept="acceptDraft"
      :cancel="() => (editing = null)"
    />
    <AppFormDialog
      v-else
      :title="
        isContinuation
          ? t(`${namespace}.breakdown.continueTitle`)
          : t(`${namespace}.breakdown.title`)
      "
      :subtitle="sourceName"
      :cancel-label="t('common.cancel')"
      width="42rem"
      :disabled="saving"
      @cancel="requestClose"
      @submit="submit"
    >
      <p class="app-body config-intro">{{ t(`${namespace}.breakdown.intro`) }}</p>
      <h3 class="app-section-label config-label">{{ t(`${namespace}.breakdown.itemsLabel`) }}</h3>
      <div class="config-items">
        <div v-for="draft in drafts" :key="draft._clientId" class="config-item config-items__row">
          <span class="config-item__copy">
            <strong class="app-row-title">{{ draft.itemName }}</strong>
            <span class="app-caption"
              >{{ formatCurrency(valueOf(draft))
              }}<template v-if="periodic"> / {{ t('dashboard.year') }}</template></span
            >
          </span>
          <span class="config-item__actions">
            <q-btn
              flat
              round
              icon="edit"
              :aria-label="t('common.edit')"
              :disable="saving"
              @click="editing = { draft }"
            />
            <q-btn
              flat
              round
              icon="close"
              :aria-label="t('common.removeFromBreakdown')"
              :disable="saving"
              @click="removeDraft(draft._clientId)"
            >
              <q-tooltip>{{ t('common.removeFromBreakdown') }}</q-tooltip>
            </q-btn>
          </span>
        </div>
        <div class="config-item-actions">
          <q-btn
            flat
            dense
            no-caps
            color="primary"
            icon="add"
            :label="t(`${namespace}.breakdown.addToBreakdown`)"
            :disable="saving"
            @click="editing = { draft: null }"
          />
        </div>
      </div>

      <BreakdownSummary
        v-model:confirmed="confirmedIncrease"
        detail
        :periodic="periodic"
        :original="originalValue"
        :allocated="preview?.allocated || 0"
        :remaining="preview?.remaining ?? originalValue"
        :delta="delta"
        :total="preview?.total ?? originalValue"
        :allocated-label="t(`${namespace}.breakdown.allocated`)"
        :unchanged-text="t(`${namespace}.breakdown.unchanged`)"
        :increase-text="t(`${namespace}.breakdown.increase`, { amount: formatCurrency(delta) })"
        :disabled="saving"
      />

      <template #actions>
        <div class="primary-actions">
          <q-btn
            outline
            no-caps
            :label="t('common.cancel')"
            :disable="saving"
            @click="requestClose"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            type="submit"
            :label="t(`${namespace}.breakdown.save`)"
            :loading="saving"
            :disable="!canSave"
          />
        </div>
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BreakdownSummary from '@/components/financial/BreakdownSummary.vue'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { formatCurrency } from '@/utils/formatters'

/**
 * Explicit breakdown of one item into known items, kept in a local draft until Save. It is shared
 * by Income, Assets and Liabilities: the section supplies the item form (slot), the amount of an
 * item and the canonical calculation of the review; copy comes from `<namespace>.breakdown.*`.
 * Closing discards the draft; only Save persists.
 */
const props = defineProps({
  modelValue: Boolean,
  namespace: { type: String, required: true },
  source: { type: Object, default: null },
  // Amount of one item in the unit of the review (annual for flows, current value for positions).
  valueOf: { type: Function, required: true },
  // `(source, drafts) => { allocated, remaining, total, delta }`, the section's canonical rule.
  calculate: { type: Function, required: true },
  periodic: { type: Boolean, default: true },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'save'])
const { t } = useI18n()

const drafts = ref([])
const editing = ref(null)
const confirmedIncrease = ref(false)
let temporaryId = 0

const isContinuation = computed(() => props.source?.isUnclassified === true)
const sourceName = computed(() => props.source?.itemName || '')
const originalValue = computed(() => (props.source ? props.valueOf(props.source) : 0))
const preview = computed(() =>
  props.source && drafts.value.length ? props.calculate(props.source, drafts.value) : null,
)
const delta = computed(() => preview.value?.delta || 0)
const canSave = computed(
  () => drafts.value.length > 0 && (delta.value <= 0 || confirmedIncrease.value),
)

// A confirmation covers the increase it was given for, not whatever the draft becomes later.
watch(delta, () => {
  confirmedIncrease.value = false
})

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    drafts.value = []
    editing.value = null
    confirmedIncrease.value = false
  },
)

function acceptDraft(payload) {
  const current = editing.value?.draft
  drafts.value = current
    ? drafts.value.map((draft) =>
        draft._clientId === current._clientId
          ? { ...payload, _clientId: current._clientId }
          : draft,
      )
    : [...drafts.value, { ...payload, _clientId: `draft-${++temporaryId}` }]
  editing.value = null
}
function removeDraft(clientId) {
  drafts.value = drafts.value.filter((draft) => draft._clientId !== clientId)
  editing.value = null
}
function requestClose() {
  if (!props.saving) emit('update:modelValue', false)
}
function submit() {
  if (!canSave.value || props.saving) return
  emit(
    'save',
    drafts.value.map((draft) => {
      const item = { ...draft }
      delete item._clientId
      return item
    }),
  )
}
</script>
