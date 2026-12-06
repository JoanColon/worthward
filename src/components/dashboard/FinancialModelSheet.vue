<template>
  <q-dialog v-model="open" position="bottom" class="model-sheet-dialog">
    <q-card
      class="app-info-dialog responsive-info-card model-sheet"
      role="dialog"
      :aria-label="t('navigation.financialModel')"
    >
      <div class="info-sheet-handle" aria-hidden="true"></div>
      <header class="app-info-heading">
        <div>
          <h2>{{ t('navigation.financialModel') }}</h2>
          <p class="app-card-subtitle">{{ t('navigation.financialModelDescription') }}</p>
        </div>
        <q-btn
          flat
          round
          dense
          icon="close"
          :aria-label="t('common.close')"
          @click="open = false"
        />
      </header>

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
    </q-card>
  </q-dialog>
</template>

<script setup>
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

<style scoped lang="scss">
// Rows pull their own padding outwards (financial-list contract), so the sheet supplies it.
.model-sheet {
  --financial-list-padding: var(--space-5);

  overflow-x: hidden;
  overflow-y: auto;
  padding-inline: var(--financial-list-padding);
}
</style>
