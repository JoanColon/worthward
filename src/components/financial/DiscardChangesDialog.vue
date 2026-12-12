<template>
  <AppConfirmDialog
    :model-value="modelValue"
    persistent
    :title="t('financialForm.discardTitle')"
    :message="t('financialForm.discardCopy')"
    :cancel-label="t('common.cancel')"
    :confirm-label="t('financialForm.discardAction')"
    confirm-color="negative"
    @update:model-value="emit('update:modelValue', $event)"
    @confirm="emit('confirm')"
  />
</template>

<script setup>
import { useI18n } from 'vue-i18n'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'

defineProps({ modelValue: Boolean })
const emit = defineEmits(['update:modelValue', 'confirm'])
const { t } = useI18n()
</script>
