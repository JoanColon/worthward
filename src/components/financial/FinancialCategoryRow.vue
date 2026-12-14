<template>
  <div
    class="financial-list__row"
    :style="{ '--financial-list-item-accent': accent }"
    role="link"
    tabindex="0"
    @click="emit('open')"
    @keydown.enter.self="emit('open')"
    @keydown.space.self.prevent="emit('open')"
  >
    <div class="financial-list__main">
      <span class="financial-list__icon"><q-icon :name="category.icon" /></span>
      <span class="financial-list__copy">
        <strong>{{ t(category.nameKey) }}</strong>
        <small>{{ status }}</small>
      </span>
    </div>

    <!-- The value editor differs per section. -->
    <slot />

    <q-btn
      flat
      round
      dense
      icon="more_vert"
      class="financial-list__menu"
      :aria-label="t('common.moreActions', { name: t(category.nameKey) })"
      @click.stop
    >
      <q-menu anchor="bottom right" self="top right">
        <q-list dense class="category-menu">
          <q-item v-if="simple && !readOnly" clickable v-close-popup @click="emit('open')">
            <q-item-section avatar><q-icon name="edit" /></q-item-section>
            <q-item-section>{{ t('common.edit') }}</q-item-section>
          </q-item>
          <q-item
            v-if="simple"
            clickable
            v-close-popup
            :disable="!breakdownReady"
            @click="emit('breakdown')"
          >
            <q-item-section avatar><q-icon name="call_split" /></q-item-section>
            <q-item-section>{{ t('breakdown.action') }}</q-item-section>
          </q-item>
          <q-item v-else clickable v-close-popup @click="emit('open')">
            <q-item-section avatar><q-icon name="visibility" /></q-item-section>
            <q-item-section>{{ t('common.viewDetails') }}</q-item-section>
          </q-item>
          <q-item
            v-if="!readOnly"
            clickable
            v-close-popup
            class="text-negative"
            @click="emit('delete')"
          >
            <q-item-section avatar><q-icon name="delete_outline" /></q-item-section>
            <q-item-section>{{ t('common.delete') }}</q-item-section>
          </q-item>
        </q-list>
      </q-menu>
    </q-btn>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

/** Level 1 row shared by Assets, Liabilities and Income; the page owns every decision. */
defineProps({
  category: { type: Object, required: true },
  accent: { type: String, required: true },
  status: { type: String, default: '' },
  // The category holds a Simple total, which can be edited or broken down.
  simple: Boolean,
  breakdownReady: Boolean,
  readOnly: Boolean,
})
const emit = defineEmits(['open', 'breakdown', 'delete'])
const { t } = useI18n()
</script>

<style scoped lang="scss">
.category-menu {
  min-width: 10rem;
}
</style>
