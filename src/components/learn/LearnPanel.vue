<template>
  <AppBottomSheet
    v-if="context && isMobile"
    v-model="openModel"
    :title="t('learn.title')"
    :body-key="selectedTopic?.id || 'index'"
    @hide="showLearnIndex"
  >
    <template #leading>
      <q-icon name="menu_book" color="primary" size="sm" />
    </template>
    <div class="learn-sheet">
      <LearnContent
        headerless
        :context="context"
        :selected-topic="selectedTopic"
        @back="showLearnIndex"
        @select="selectLearnTopic"
      />
    </div>
  </AppBottomSheet>

  <q-dialog
    v-else-if="context"
    v-model="openModel"
    class="learn-dialog"
    full-height
    position="right"
    @hide="showLearnIndex"
  >
    <q-card class="learn-panel">
      <LearnContent
        :context="context"
        :selected-topic="selectedTopic"
        @back="showLearnIndex"
        @close="closeLearn"
        @select="selectLearnTopic"
      />
    </q-card>
  </q-dialog>
</template>

<script setup>
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import { computed, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import LearnContent from '@/components/learn/LearnContent.vue'
import { useLearn } from '@/composables/useLearn'
import { resolveLearnContext } from '@/learn/registry'

const $q = useQuasar()
const route = useRoute()
const { t } = useI18n()
const { isLearnOpen, selectedLearnTopicId, closeLearn, selectLearnTopic, showLearnIndex } =
  useLearn()

const isMobile = computed(() => $q.screen.lt.sm)
const context = computed(() => resolveLearnContext(route))
const selectedTopic = computed(
  () => context.value?.topics.find(({ id }) => id === selectedLearnTopicId.value) || null,
)
const openModel = computed({
  get: () => isLearnOpen.value,
  set: (open) => {
    if (!open) closeLearn()
  },
})

watch(
  () => context.value?.id,
  (contextId, previousContextId) => {
    if (contextId === previousContextId) return
    showLearnIndex()
    if (!contextId && isLearnOpen.value) closeLearn()
  },
)
</script>

<style scoped lang="scss">
.learn-panel {
  width: min(44rem, 100vw);
  max-width: none;
  height: var(--app-visual-viewport-height, 100dvh);
  max-height: var(--app-visual-viewport-height, 100dvh);
  border-radius: 0;
  background: var(--color-surface);
}

.learn-panel :deep(.learn-content__header) {
  padding-inline: var(--space-8);
}

.learn-panel :deep(.learn-content__body) {
  padding-inline: var(--space-8);
}

.learn-sheet :deep(.learn-content__body) {
  overflow: visible;
  padding: var(--space-2) 0 0;
}

:global(.q-dialog__inner--right.learn-dialog),
:global(.learn-dialog .q-dialog__inner--right) {
  padding: 0;
}

@media (min-width: 1440px) {
  .learn-panel {
    width: min(48rem, 100vw);
  }
}
</style>
