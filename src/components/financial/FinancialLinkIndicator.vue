<template>
  <button
    v-if="rows.length"
    type="button"
    class="financial-link-indicator app-caption"
    @click="emit('manage')"
  >
    <q-icon name="link" />
    <span>{{ label }}</span>
  </button>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps({
  /** Result of `useFinancialLinkDraft`. */
  draft: { type: Object, required: true },
})
const emit = defineEmits(['manage'])
const { t } = useI18n()

const rows = computed(() => props.draft.types.value.flatMap((type) => props.draft.rows(type)))
const label = computed(() =>
  rows.value.length === 1
    ? t('financialLinks.linkedTo', { name: rows.value[0].item.itemName })
    : t('financialLinks.linkedToCount', { count: rows.value.length }),
)
</script>
