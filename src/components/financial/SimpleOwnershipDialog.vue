<template>
  <q-dialog :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)">
    <q-card class="ownership-dialog-card">
      <q-btn
        flat
        round
        dense
        icon="close"
        class="dialog-close"
        :aria-label="t('common.cancel')"
        v-close-popup
      />
      <q-card-section>
        <h2>{{ title }}</h2>
        <OwnershipEditor v-model="draft" :members="members" @validity="valid = $event" />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat no-caps :label="t('common.cancel')" v-close-popup />
        <q-btn
          unelevated
          no-caps
          color="primary"
          :label="t('common.save')"
          :loading="saving"
          :disable="!valid"
          @click="$emit('save', draft)"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import OwnershipEditor from '@/components/financial/OwnershipEditor.vue'
import {
  cloneOwnershipAllocation,
  isValidOwnershipAllocation,
} from '../../../functions/shared/core/ownership.js'

/** Ownership of a simple estimate. The draft is local: closing discards it, Save emits it. */
const props = defineProps({
  modelValue: Boolean,
  title: { type: String, required: true },
  members: { type: Array, required: true },
  ownership: { type: Object, default: null },
  saving: { type: Boolean, default: false },
})
defineEmits(['update:modelValue', 'save'])
const { t } = useI18n()
const draft = ref({ mode: 'single', shares: [] })
const valid = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (!open || !props.ownership) return
    draft.value = cloneOwnershipAllocation(props.ownership)
    valid.value = isValidOwnershipAllocation(
      draft.value,
      props.members.map((member) => member.id),
    )
  },
  { immediate: true },
)
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.ownership-dialog-card {
  @include financial-simple-dialog(34rem);
}

.ownership-dialog-card h2 {
  margin-bottom: 1.25rem;
}
</style>
