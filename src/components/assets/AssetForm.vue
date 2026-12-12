<template>
  <AppFormDialog
    ref="form"
    :title="asset ? t('assets.form.editTitle') : t(category.addLabelKey)"
    :subtitle="showsSubcategorySelect ? '' : contextSubtitle"
    :cancel-label="t('common.cancel')"
    width="38rem"
    :disabled="saving || submitting"
    @submit="submit"
    @cancel="requestCancel"
  >
    <q-tabs v-model="tab" dense align="left" no-caps class="financial-form-tabs">
      <q-tab name="overview" :label="t('financialForm.overviewTab')" />
      <q-tab name="settings" :label="t('financialForm.settingsTab')" />
    </q-tabs>
    <div v-show="tab === 'overview'" class="financial-form-stack">
      <ModelManagementStatus
        v-if="managementState"
        :state="managementState"
        :can-resume="canResumeModel"
        :loading="saving || submitting"
        @switch-manual="$emit('switch-manual')"
        @resume-model="$emit('resume-model')"
      />
      <div v-if="showsSubcategorySelect" class="dialog-field">
        <label>{{ t('assets.form.subcategory') }}</label>
        <q-select
          v-model="subcategoryId"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          emit-value
          map-options
          :options="subcategoryOptions"
        >
          <template #prepend><q-icon :name="category.icon" /></template>
        </q-select>
      </div>
      <div class="dialog-field">
        <label>{{ t('assets.form.name') }}</label>
        <q-input
          v-model.trim="name"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          autofocus
          maxlength="80"
          lazy-rules
          :rules="[(value) => Boolean(value) || t('assets.form.nameRequired')]"
        />
      </div>
      <div class="dialog-field">
        <label>{{ t('assets.form.currentValue') }}</label>
        <q-input
          v-model="currentValue"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          type="number"
          min="0"
          step="0.01"
          :prefix="currencySymbol"
          :disable="modelManagedValue"
          lazy-rules
          :rules="[
            (value) =>
              normalizeNonNegativeMoneyOrNull(value) !== null || t('assets.form.valueInvalid'),
          ]"
        />
        <small v-if="modelManagedValue" class="model-managed-hint">
          {{ t(managedValueHint) }}
        </small>
      </div>

      <FinancialLinkIndicator :draft="links" @manage="tab = 'settings'" />
    </div>

    <div v-show="tab === 'settings'" class="financial-form-stack">
      <FinancialLinkedItems :draft="links" :disabled="saving || submitting" @open="openLinked" />
      <div class="dialog-field">
        <label>{{ t('assets.form.notes') }}</label>
        <q-input
          v-model="notes"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          autogrow
          type="textarea"
          :placeholder="t('assets.form.notesPlaceholder')"
        />
      </div>
      <div v-if="members.length > 1" class="financial-form-ownership">
        <h3 class="app-row-title">{{ t('assets.ownership.label') }}</h3>
        <OwnershipEditor
          v-model="ownership"
          :members="members"
          hide-label
          @validity="ownershipValid = $event"
        />
      </div>
    </div>
    <template #actions>
      <FinancialFormFooter
        :menu-name="asset ? t('assets.form.editTitle') : t(category.addLabelKey)"
        :submit-label="asset ? t('assets.form.saveChanges') : t('assets.form.addAssetAction')"
        :saving="saving || submitting"
        :submit-disabled="!ownershipValid"
        @cancel="requestCancel"
      >
        <template v-if="asset && canDelete" #menu>
          <q-item clickable v-close-popup class="text-negative" @click="$emit('delete')">
            <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
            <q-item-section>{{ t('common.delete') }}</q-item-section>
          </q-item>
        </template>
      </FinancialFormFooter>
    </template>
    <DiscardChangesDialog v-model="discardDialog" @confirm="confirmDiscard" />
  </AppFormDialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DiscardChangesDialog from '@/components/financial/DiscardChangesDialog.vue'
import FinancialFormFooter from '@/components/financial/FinancialFormFooter.vue'
import FinancialLinkedItems from '@/components/financial/FinancialLinkedItems.vue'
import FinancialLinkIndicator from '@/components/financial/FinancialLinkIndicator.vue'
import { useRoute, useRouter } from 'vue-router'
import { useFinancialLinkDraft } from '@/composables/useFinancialLinkDraft'
import { linkedItemLocation } from '@/utils/financial-link-routes'
import OwnershipEditor from '@/components/financial/OwnershipEditor.vue'
import { useDiscardGuard } from '@/composables/useDiscardGuard'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import ModelManagementStatus from '@/components/financial/ModelManagementStatus.vue'
import {
  cloneOwnershipAllocation,
  createEqualMemberOwnership,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'
import { normalizeNonNegativeMoneyOrNull } from '../../../functions/shared/core/money.js'
import { currencySymbol } from '@/utils/formatters'

const props = defineProps({
  category: { type: Object, required: true },
  asset: { type: Object, default: null },
  defaults: { type: Object, default: null },
  members: { type: Array, required: true },
  saving: { type: Boolean, default: false },
  managementState: { type: String, default: '' },
  canResumeModel: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: true },
  workspaceEntitlement: { type: Object, default: null },
})

const emit = defineEmits(['save', 'cancel', 'delete', 'switch-manual', 'resume-model'])
const { t } = useI18n()
const form = ref(null)
const tab = ref('overview')
const subcategoryId = ref('')
const name = ref('')
const notes = ref('')
const currentValue = ref('')
const ownership = ref(createEqualMemberOwnership(props.members.map((member) => member.id)))
const ownershipValid = ref(true)
const submitting = ref(false)
const route = useRoute()
const router = useRouter()
const links = useFinancialLinkDraft({
  section: 'assets',
  getItem: () => props.asset,
  getDraftItem: () => ({
    id: props.asset?.id,
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
  }),
  getEntitlement: () => props.workspaceEntitlement,
})
const { discardDialog, snapshot, requestCancel, requestLeave, confirmDiscard } = useDiscardGuard({
  getState: formState,
  isLocked: () => props.saving || submitting.value,
  onCancel: () => emit('cancel'),
})

// The subcategory is only chosen when creating and nothing in the context determines it.
const showsSubcategorySelect = computed(
  () => !props.asset && props.category.subcategories.length > 1,
)
const contextSubtitle = computed(() =>
  [t(props.category.nameKey), subcategoryId.value && t(`assets.subtypes.${subcategoryId.value}`)]
    .filter(Boolean)
    .join(' · '),
)

const subcategoryOptions = computed(() =>
  props.category.subcategories.map((value) => ({
    value,
    label: t(`assets.subtypes.${value}`),
  })),
)
const portfolioManagedValue = computed(() =>
  Boolean(props.asset?.detail?.portfolio?.spreadsheetUrl),
)
const modelManagedValue = computed(() => ['active', 'paused'].includes(props.managementState))
const managedValueHint = computed(() =>
  portfolioManagedValue.value
    ? 'assets.form.portfolioManagedValueHint'
    : 'assets.form.modelManagedValueHint',
)

watch(() => [props.asset, props.defaults, props.category.id], reset, { immediate: true })
watch(
  () => props.saving,
  (saving) => {
    if (!saving) submitting.value = false
  },
)

function reset() {
  tab.value = 'overview'
  const initial = props.asset || props.defaults
  subcategoryId.value = initial?.subcategoryId || props.category.subcategories[0]
  name.value = initial?.itemName || ''
  notes.value = initial?.notes || ''
  currentValue.value = initial?.currentValue ?? ''
  ownership.value = initial?.ownership
    ? cloneOwnershipAllocation(initial.ownership)
    : createEqualMemberOwnership(props.members.map((member) => member.id))
  ownershipValid.value = isValidOwnershipAllocation(
    ownership.value,
    props.members.map((member) => member.id),
  )
  links.reset()
  snapshot()
}

function formState() {
  return JSON.stringify([
    subcategoryId.value,
    name.value,
    notes.value,
    currentValue.value,
    ownership.value,
    links.state(),
  ])
}

function openLinked(row) {
  requestLeave(() =>
    router.push(linkedItemLocation(String(route.params.workspaceId), row.section, row.item)),
  )
}

async function submit() {
  if (props.saving || submitting.value) return

  const formIsValid = await form.value?.validate()
  const value = normalizeNonNegativeMoneyOrNull(currentValue.value)
  if (!formIsValid || value === null || !ownershipValid.value) {
    // Reveal the tab that holds the invalid field, wherever it is.
    tab.value = !ownershipValid.value && name.value && value !== null ? 'settings' : 'overview'
    return
  }

  submitting.value = true
  const { fields, relations } = links.changes()
  emit('save', {
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
    itemName: name.value.trim(),
    notes: notes.value.trim(),
    currentValue: value,
    ownership: cloneOwnershipAllocation(ownership.value),
    detail: { ...(initialDetail() || {}) },
    valueSource: props.asset?.valueSource,
    ...(Object.hasOwn(fields, 'mortgageLiabilityId')
      ? { mortgageLiabilityId: fields.mortgageLiabilityId }
      : {}),
    ...(Object.keys(relations).length ? { relations } : {}),
  })
}

function initialDetail() {
  return (props.asset || props.defaults)?.detail
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.dialog-field {
  @include financial-dialog-field;
}

.model-managed-hint {
  color: var(--color-copy);
}
</style>
