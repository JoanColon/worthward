<template>
  <AppFormDialog
    ref="form"
    :title="liability ? t('liabilities.form.editTitle') : t(category.addLabelKey)"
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
        <label>{{ t('liabilities.form.subcategory') }}</label>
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
        <label>{{ t('liabilities.form.name') }}</label>
        <q-input
          v-model.trim="name"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          autofocus
          maxlength="80"
          lazy-rules
          :rules="[(value) => Boolean(value) || t('liabilities.form.nameRequired')]"
        />
      </div>
      <div class="dialog-field">
        <label>{{ t('liabilities.form.balance') }}</label>
        <q-input
          v-model="balance"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          type="number"
          min="0"
          step="0.01"
          :prefix="currencySymbol"
          :readonly="modelManaged"
          lazy-rules
          :rules="[
            (value) =>
              normalizeNonNegativeMoneyOrNull(value) !== null ||
              t('liabilities.form.balanceInvalid'),
          ]"
        />
      </div>
      <FinancialLinkIndicator :draft="links" @manage="tab = 'settings'" />
    </div>

    <div v-show="tab === 'settings'" class="financial-form-stack">
      <FinancialLinkedItems :draft="links" :disabled="saving || submitting" @open="openLinked" />
      <div class="dialog-field">
        <label>{{ t('liabilities.form.notes') }}</label>
        <q-input
          v-model="notes"
          outlined
          :dense="$q.screen.lt.sm"
          hide-bottom-space
          autogrow
          type="textarea"
          :placeholder="t('liabilities.form.notesPlaceholder')"
        />
      </div>
      <div v-if="members.length > 1" class="financial-form-ownership">
        <h3 class="app-row-title">{{ t('liabilities.ownership.label') }}</h3>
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
        :menu-name="liability ? t('liabilities.form.editTitle') : t(category.addLabelKey)"
        :submit-label="
          liability ? t('liabilities.form.saveChanges') : t('liabilities.form.addLiabilityAction')
        "
        :saving="saving || submitting"
        :submit-disabled="!ownershipValid"
        @cancel="requestCancel"
      >
        <template v-if="liability && canDelete" #menu>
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
  liability: { type: Object, default: null },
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
const balance = ref('')
const ownership = ref(createEqualMemberOwnership(props.members.map((member) => member.id)))
const ownershipValid = ref(true)
const submitting = ref(false)
const route = useRoute()
const router = useRouter()
const links = useFinancialLinkDraft({
  section: 'liabilities',
  getItem: () => props.liability,
  getDraftItem: () => ({
    id: props.liability?.id,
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
  () => !props.liability && props.category.subcategories.length > 1,
)
const contextSubtitle = computed(() => t(props.category.nameKey))

const subcategoryOptions = computed(() =>
  props.category.subcategories.map((value) => ({
    value,
    label: t(props.category.nameKey),
  })),
)
const modelManaged = computed(() => ['active', 'paused'].includes(props.managementState))

watch(() => [props.liability, props.defaults, props.category.id], reset, { immediate: true })
watch(
  () => props.saving,
  (saving) => {
    if (!saving) submitting.value = false
  },
)

function reset() {
  tab.value = 'overview'
  const initial = props.liability || props.defaults
  subcategoryId.value = initial?.subcategoryId || props.category.subcategories[0]
  name.value = initial?.itemName || ''
  notes.value = initial?.notes || ''
  balance.value = initial?.balance ?? ''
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
    balance.value,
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
  const normalizedBalance = normalizeNonNegativeMoneyOrNull(balance.value)
  if (!formIsValid || !name.value || normalizedBalance === null || !ownershipValid.value) {
    // Reveal the tab that holds the invalid field, wherever it is.
    tab.value =
      !ownershipValid.value && name.value && normalizedBalance !== null ? 'settings' : 'overview'
    return
  }

  submitting.value = true
  const { relations } = links.changes()
  emit('save', {
    categoryId: props.category.id,
    subcategoryId: subcategoryId.value,
    itemName: name.value.trim(),
    notes: notes.value.trim(),
    balance: normalizedBalance,
    ownership: cloneOwnershipAllocation(ownership.value),
    detail: props.liability?.detail,
    valueSource: props.liability?.valueSource,
    ...(Object.keys(relations).length ? { relations } : {}),
  })
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.dialog-field {
  @include financial-dialog-field;
}
</style>
