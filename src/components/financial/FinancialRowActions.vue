<template>
  <q-btn
    v-if="groups.length"
    flat
    round
    dense
    icon="more_vert"
    class="financial-list__menu"
    :aria-label="t('common.moreActions', { name })"
    @click.stop
    @keydown.stop
  >
    <q-menu anchor="bottom right" self="top right">
      <q-list dense class="financial-row-actions">
        <template v-for="(group, index) in groups" :key="group.id">
          <q-separator v-if="index > 0 && groups[index - 1].id === 'subcategory'" />
          <q-item
            v-for="action in group.actions"
            :key="action.id"
            v-close-popup
            clickable
            :disable="action.disabled"
            :class="{ 'text-negative': action.tone === 'negative' }"
            :data-action="action.id"
            @click="emit('select', action.id)"
          >
            <q-item-section avatar><q-icon :name="action.icon" /></q-item-section>
            <q-item-section>
              <span>{{ action.label }}</span>
              <q-item-label v-if="action.caption" caption>{{ action.caption }}</q-item-label>
            </q-item-section>
          </q-item>
        </template>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * Row menu shared by every Financial Model level. It only presents: the page decides which actions
 * exist, their restrictions and what each one does, and receives the chosen id through `select`.
 * Actions are grouped and ordered the same everywhere: view/edit, structure, removal.
 */
const props = defineProps({
  name: { type: String, required: true },
  // [{ id, label, icon, group: 'subcategory' | 'view' | 'structure' | 'removal', tone?, disabled?, caption? }]
  actions: { type: Array, default: () => [] },
})
const emit = defineEmits(['select'])
const { t } = useI18n()

// `subcategory` holds what acts on a grouping row, ahead of the actions of the item it shows and
// apart from them by a separator. The rest act on the same element and share one block.
const GROUPS = ['subcategory', 'view', 'structure', 'removal']
const groups = computed(() =>
  GROUPS.map((id) => ({
    id,
    actions: props.actions.filter((action) => (action.group || 'structure') === id),
  })).filter((group) => group.actions.length),
)
</script>

<style scoped lang="scss">
.financial-row-actions {
  min-width: 11rem;
}
</style>
