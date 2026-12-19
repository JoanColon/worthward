<template>
  <AppBottomSheet
    v-model="open"
    :title="t('navigation.financialModel')"
    :subtitle="t('navigation.financialModelDescription')"
  >
    <nav class="model-sheet__list" :aria-label="t('navigation.financialModel')">
      <div
        v-for="module in FINANCIAL_MODEL_MODULES"
        :key="module.key"
        class="financial-list__row"
        :style="{ '--financial-list-item-accent': module.accent }"
        role="link"
        tabindex="0"
        @click="select(module)"
        @keydown.enter.self="select(module)"
        @keydown.space.self.prevent="select(module)"
      >
        <div class="financial-list__main">
          <span class="financial-list__icon"><q-icon :name="module.icon" /></span>
          <span class="financial-list__copy">
            <strong>{{ t(module.labelKey) }}</strong>
            <small>{{ t(module.descriptionKey) }}</small>
          </span>
        </div>
        <q-icon name="chevron_right" class="financial-list__chevron" aria-hidden="true" />
      </div>
    </nav>
  </AppBottomSheet>
</template>

<script setup>
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import { useI18n } from 'vue-i18n'
import { FINANCIAL_MODEL_MODULES } from '@/config/financial-model'

const open = defineModel({ type: Boolean, default: false })
const emit = defineEmits(['select'])
const { t } = useI18n()

function select(module) {
  open.value = false
  emit('select', module)
}
</script>
