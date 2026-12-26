<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <AppFormDialog
      :title="t('setup.members.avatar.title')"
      :subtitle="memberName"
      :cancel-label="t('common.cancel')"
      width="26rem"
      @cancel="emit('update:modelValue', false)"
      @submit="submit"
    >
      <div class="avatar-editor">
        <MemberAvatar class="avatar-preview" :initials="initials" :color="color" size="5rem" />

        <q-input
          :model-value="initials"
          outlined
          autofocus
          hide-bottom-space
          autocomplete="off"
          autocapitalize="characters"
          :label="t('setup.members.avatar.initials')"
          :hint="t('setup.members.avatar.initialsHint')"
          :rules="[(value) => Boolean(value) || t('setup.members.avatar.initialsRequired')]"
          @update:model-value="updateInitials"
        />

        <div class="avatar-colors">
          <span :id="colorLabelId" class="app-section-label">
            {{ t('setup.members.avatar.color') }}
          </span>
          <div class="avatar-palette" role="group" :aria-labelledby="colorLabelId">
            <button
              v-for="option in AVATAR_COLORS"
              :key="option"
              type="button"
              class="avatar-swatch"
              :class="{ selected: option === color }"
              :style="{
                '--avatar-swatch-background': `var(--avatar-${option}-background)`,
                '--avatar-swatch-text': `var(--avatar-${option}-text)`,
              }"
              :aria-label="t(`setup.members.avatar.colors.${option}`)"
              :aria-pressed="option === color"
              @click="color = option"
            >
              <span><q-icon v-if="option === color" name="check" /></span>
            </button>
          </div>
        </div>
      </div>

      <template #actions>
        <div class="primary-actions">
          <q-btn
            flat
            no-caps
            :label="t('common.cancel')"
            @click="emit('update:modelValue', false)"
          />
          <q-btn unelevated no-caps color="primary" type="submit" :label="t('common.apply')" />
        </div>
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import MemberAvatar from '@/components/ui/MemberAvatar.vue'
import {
  AVATAR_COLORS,
  DEFAULT_AVATAR_COLOR,
  sanitizeAvatarInitials,
} from '../../../functions/shared/workspaces/member-avatar.js'

const props = defineProps({
  modelValue: { type: Boolean, required: true },
  memberName: { type: String, default: '' },
  avatarInitials: { type: String, default: '' },
  avatarColor: { type: String, default: DEFAULT_AVATAR_COLOR },
})

const emit = defineEmits(['update:modelValue', 'confirm'])
const { t } = useI18n()
const colorLabelId = useId()
const initials = ref('')
const color = ref(DEFAULT_AVATAR_COLOR)

// Every opening starts from the current avatar, so Cancel needs no rollback.
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    initials.value = props.avatarInitials
    color.value = props.avatarColor
  },
  { immediate: true },
)

// The raw value is kept for one tick so the field re-renders even when it sanitizes to the same text.
async function updateInitials(value) {
  initials.value = String(value ?? '')
  await nextTick()
  initials.value = sanitizeAvatarInitials(value)
}

function submit() {
  const avatarInitials = sanitizeAvatarInitials(initials.value)
  if (!avatarInitials) return
  emit('confirm', { avatarInitials, avatarColor: color.value })
  emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;

.avatar-editor {
  display: grid;
  gap: var(--space-5);
}

.avatar-preview {
  justify-self: center;
  --member-avatar-font-size: 1.75rem;
}

.avatar-colors {
  display: grid;
  gap: var(--space-2);
}

.avatar-palette {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  justify-items: center;
}

// The button is the touch target; the visible circle is smaller.
.avatar-swatch {
  display: grid;
  width: var(--touch-target-min);
  max-width: 100%;
  height: var(--touch-target-min);
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
}

.avatar-swatch > span {
  display: grid;
  width: 2rem;
  height: 2rem;
  place-items: center;
  border: 1px solid var(--color-line-strong);
  border-radius: 50%;
  background: var(--avatar-swatch-background);
  color: var(--avatar-swatch-text);
  font-size: 1.1rem;
}

.avatar-swatch.selected > span {
  border: 2px solid var(--avatar-swatch-text);
}

.avatar-swatch:focus-visible {
  @include focus-ring;
  outline-offset: 0;
}
</style>
