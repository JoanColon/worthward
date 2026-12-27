<template>
  <div class="pro-feature-gate" :class="{ 'pro-feature-gate--locked': locked }">
    <div v-if="!locked" class="pro-feature-gate__content">
      <slot />
    </div>

    <div v-if="locked" class="pro-feature-gate__overlay">
      <q-card class="pro-feature-gate__card">
        <q-btn
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="closeLabel || t('common.close')"
          @click="emit('close')"
        />
        <span class="pro-feature-gate__icon"><q-icon name="lock" /></span>
        <h1>{{ title || t('pro.gate.title') }}</h1>
        <p v-if="description || !title">{{ description || t('pro.gate.description') }}</p>
        <q-btn
          v-if="showAction"
          unelevated
          no-caps
          color="primary"
          icon="workspace_premium"
          :label="actionLabel || t('pro.gate.action')"
          :to="{ name: 'pro' }"
        />
      </q-card>
    </div>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

defineProps({
  locked: { type: Boolean, default: false },
  actionLabel: { type: String, default: '' },
  title: { type: String, default: '' },
  description: { type: String, default: '' },
  showAction: { type: Boolean, default: true },
  closeLabel: { type: String, default: '' },
})

const emit = defineEmits(['close'])
const { t } = useI18n()
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.pro-feature-gate {
  position: relative;
  min-height: calc(100vh - 64px);
  min-height: calc(100dvh - 64px);
}

.pro-feature-gate__content {
  min-height: inherit;
}

.pro-feature-gate--locked {
  overflow: hidden;
  max-height: calc(100vh - 64px);
  max-height: calc(100dvh - 64px);
}

.pro-feature-gate__overlay {
  min-height: inherit;
  display: grid;
  place-items: center;
  padding: 1.5rem;
  background: var(--color-surface-soft);
}

.pro-feature-gate__card {
  position: relative;
  width: min(100%, 30rem);
  padding: clamp(1.5rem, 4vw, 2.5rem);
  border: 1px solid var(--color-line);
  border-radius: 1.25rem;
  background: var(--color-surface-raised);
  box-shadow: 0 1.25rem 3.5rem rgb(25 42 70 / 20%);
  text-align: center;
}

.pro-feature-gate__icon {
  display: grid;
  place-items: center;
  width: 4rem;
  height: 4rem;
  margin: 0 auto 1rem;
  border-radius: 50%;
  background: var(--color-blue-soft);
  color: var(--color-primary-dark);
  font-size: 2rem;
}

.pro-feature-gate__card h1 {
  margin: 0;
  color: var(--color-ink);
  font-family: var(--font-family-display);
  font-size: clamp(1.5rem, 4vw, 2rem);
}

.pro-feature-gate__card p {
  margin: 0.75rem 0 1.5rem;
  color: var(--color-copy);
  line-height: 1.6;
}

@media (max-width: bp.$sm-max) {
  .pro-feature-gate {
    min-height: calc(100dvh - 56px - env(safe-area-inset-top));
  }

  // Only while locked: capping an open page would let it overflow under the mobile footer.
  .pro-feature-gate--locked {
    max-height: calc(100dvh - 56px - env(safe-area-inset-top));
  }
}
</style>
