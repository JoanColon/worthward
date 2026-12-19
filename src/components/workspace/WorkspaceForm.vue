<template>
  <q-card flat class="workspace-card">
    <q-card-section class="q-pa-none">
      <h1>{{ t('workspace.newTitle') }}</h1>
      <p class="description">{{ t('workspace.newDescription') }}</p>
    </q-card-section>

    <q-card-section class="q-pa-none q-mt-xl">
      <q-form class="q-gutter-lg" @submit="submit">
        <q-input
          v-model.trim="name"
          outlined
          autofocus
          :label="t('workspace.name')"
          maxlength="60"
          lazy-rules
          :rules="nameRules"
        >
          <template #prepend><q-icon name="account_balance_wallet" /></template>
        </q-input>

        <fieldset class="start-options" :disabled="loading">
          <legend class="app-section-label">{{ t('workspace.initialization.label') }}</legend>
          <label
            v-for="option in startOptions"
            :key="option.value"
            class="start-option"
            :class="{ 'is-selected': initialization === option.value }"
          >
            <input
              v-model="initialization"
              type="radio"
              name="workspace-initialization"
              :value="option.value"
              class="start-option__input"
            />
            <q-icon :name="option.icon" class="start-option__icon" />
            <span class="start-option__copy">
              <span class="start-option__title">
                <strong class="app-row-title">{{ t(`${option.key}.title`) }}</strong>
                <span v-if="option.recommended" class="start-option__badge">
                  {{ t('workspace.initialization.recommended') }}
                </span>
              </span>
              <small class="app-caption">{{ t(`${option.key}.description`) }}</small>
            </span>
            <q-icon
              :name="initialization === option.value ? 'check_circle' : 'radio_button_unchecked'"
              class="start-option__indicator"
              aria-hidden="true"
            />
          </label>
          <ul v-if="initialization === 'quick_start'" class="start-includes app-caption">
            <li v-for="included in quickStartIncludes" :key="included">
              <q-icon name="check" aria-hidden="true" />
              {{ t(`workspace.initialization.quickStart.includes.${included}`) }}
            </li>
          </ul>
        </fieldset>

        <q-banner v-if="errorMessage" rounded class="error-banner">
          <template #avatar><q-icon name="error_outline" color="negative" /></template>
          {{ errorMessage }}
        </q-banner>

        <div class="form-actions">
          <q-btn
            v-if="showCancel"
            flat
            no-caps
            :label="t('common.cancel')"
            :disable="loading"
            @click="emit('cancel')"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            class="app-btn--wide app-btn--large app-btn--mobile-block"
            type="submit"
            :label="t('workspace.create')"
            :loading="loading"
          />
        </div>
      </q-form>
    </q-card-section>
  </q-card>
</template>

<script setup>
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { authUser } from '@/services/auth'

defineProps({
  showCancel: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['created', 'cancel'])
const { t } = useI18n()
const workspaceStore = useWorkspaceStore()

const name = ref('')
const initialization = ref('quick_start')
const startOptions = [
  {
    value: 'quick_start',
    key: 'workspace.initialization.quickStart',
    icon: 'bolt',
    recommended: true,
  },
  { value: 'blank', key: 'workspace.initialization.blank', icon: 'note_add' },
]
const quickStartIncludes = ['positions', 'income', 'categories', 'tracker']
const loading = ref(false)
const errorMessage = ref('')

const nameRules = [
  (value) => Boolean(value) || t('workspace.validation.nameRequired'),
  (value) => value.length <= 60 || t('workspace.validation.nameLength'),
]
async function submit() {
  // Enter submits the form even while the button is loading.
  if (!authUser.value || loading.value) return

  loading.value = true
  errorMessage.value = ''

  try {
    const workspace = await workspaceStore.create({
      name: name.value,
      initialization: initialization.value,
    })

    emit('created', { workspace })
  } catch {
    errorMessage.value = t('workspace.errors.create')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped lang="scss">
.workspace-card {
  width: 100%;
  max-width: 36rem;
  padding: clamp(1.75rem, 5vw, 3rem);
  border: 1px solid var(--color-line);
  border-radius: 1.5rem;
  background: var(--color-surface);
  box-shadow: var(--shadow-dialog);
}

h1 {
  margin: 0;
  color: var(--color-ink);
  font-family: var(--font-family-display);
  font-size: clamp(2rem, 5vw, 3rem);
  font-weight: 500;
  line-height: 1.08;
  letter-spacing: -0.035em;
}

.description {
  margin: 1rem 0 0;
  color: var(--color-copy);
  font-size: 1rem;
  line-height: 1.65;
}

.start-options {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
  // The left margin belongs to the form gutter, which aligns every field.
  margin-right: 0;
  padding: 0;
  border: 0;
}

.start-options legend {
  margin-bottom: var(--space-2);
  padding: 0;
}

.start-option {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: 0.75rem;
  cursor: pointer;
}

.start-option.is-selected {
  border-color: var(--color-primary);
}

.start-option:focus-within {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

// Visually hidden, still focusable and announced as a radio button.
.start-option__input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.start-option__icon,
.start-option__indicator {
  font-size: 1.35rem;
  color: var(--color-copy);
}

.start-option.is-selected .q-icon {
  color: var(--color-primary);
}

.start-option__copy {
  display: grid;
  gap: 0.15rem;
  min-width: 0;
}

.start-option__title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.start-option__badge {
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  background: var(--color-green-soft);
  color: var(--color-success-dark);
  font-size: var(--font-size-caption);
}

.start-includes {
  display: grid;
  gap: 0.25rem;
  margin: 0;
  padding: 0 var(--space-3);
  list-style: none;
}

.start-includes .q-icon {
  margin-right: var(--space-1);
  color: var(--color-success-dark);
}

.error-banner {
  background: var(--color-red-soft);
  color: var(--color-danger-dark);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
}

@media (max-width: 480px) {
  .workspace-card {
    padding: 1.35rem;
    border-radius: 1.15rem;
  }

  .form-actions {
    flex-direction: column-reverse;
  }

  .form-actions .q-btn {
    width: 100%;
  }
}
</style>
