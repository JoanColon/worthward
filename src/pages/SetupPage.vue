<template>
  <q-page class="setup-page">
    <main class="setup-shell">
      <header>
        <div>
          <q-btn
            flat
            dense
            no-caps
            color="grey-7"
            icon="arrow_back"
            :label="t('navigation.backToWorkspaceHome')"
            :to="homeRoute"
            class="back-button"
          />
          <h1>{{ t('setup.title') }}</h1>
          <p>{{ t('setup.subtitle') }}</p>
        </div>
      </header>

      <q-form v-if="workspace" class="settings-form" @submit.prevent="save">
        <section class="settings-card">
          <div class="section-heading">
            <span class="section-icon"><q-icon name="group" /></span>
            <div>
              <h2>{{ t('setup.members.title') }}</h2>
              <p>{{ t('setup.members.description') }}</p>
            </div>
          </div>

          <div class="member-list">
            <label v-for="member in members" :key="member.id" class="member-field">
              <span class="member-avatar">{{ memberInitial(member.name) }}</span>
              <span class="member-input">
                <span>{{ t('setup.members.name') }}</span>
                <q-input
                  v-model.trim="memberNames[member.id]"
                  outlined
                  dense
                  hide-bottom-space
                  maxlength="80"
                  :disable="!canEditName(member.id)"
                  :rules="[
                    (value) =>
                      Boolean(String(value || '').trim()) || t('setup.members.nameRequired'),
                  ]"
                />
              </span>
            </label>
          </div>
        </section>

        <section class="settings-card">
          <div class="section-heading">
            <span class="section-icon"><q-icon name="payments" /></span>
            <div>
              <h2>{{ t('setup.currency.title') }}</h2>
              <p>{{ t('setup.currency.description') }}</p>
            </div>
          </div>

          <div class="currency-field">
            <label>{{ t('setup.currency.label') }}</label>
            <q-select
              v-model="currency"
              outlined
              dense
              emit-value
              map-options
              :disable="!isOwner"
              :options="currencyOptions"
            />
            <small>{{
              isOwner ? t('setup.currency.noConversion') : t('setup.currency.ownerOnly')
            }}</small>
          </div>
        </section>

        <section v-if="!isDemo && removable.length" class="settings-card">
          <div class="section-heading">
            <span class="section-icon"><q-icon name="manage_accounts" /></span>
            <div>
              <h2>{{ t('setup.members.manage.title') }}</h2>
              <p>
                {{
                  t(
                    isOwner
                      ? 'setup.members.manage.ownerDescription'
                      : 'setup.members.manage.description',
                  )
                }}
              </p>
            </div>
          </div>
          <ul class="invite-list">
            <li v-for="member in removable" :key="member.id">
              <span>{{ member.name }}</span>
              <q-btn
                flat
                no-caps
                dense
                color="negative"
                :icon="member.id === currentUserId ? 'logout' : 'person_remove'"
                :label="
                  t(
                    member.id === currentUserId
                      ? 'setup.members.manage.leave'
                      : 'setup.members.manage.remove',
                  )
                "
                @click="leaving = member"
              />
            </li>
          </ul>
        </section>

        <section v-if="isOwner && !isDemo" class="settings-card">
          <div class="section-heading">
            <span class="section-icon"><q-icon name="mail" /></span>
            <div>
              <h2>{{ t('setup.invites.title') }}</h2>
              <p>{{ t('setup.invites.description') }}</p>
            </div>
          </div>
          <p v-if="!invites.length" class="invite-empty">{{ t('setup.invites.empty') }}</p>
          <ul v-else class="invite-list">
            <li v-for="invite in invites" :key="invite.id">
              <span>{{ t('setup.invites.expires', { date: formatDate(invite.expiresAt) }) }}</span>
              <q-btn
                flat
                no-caps
                dense
                color="negative"
                icon="block"
                :label="t('setup.invites.revoke')"
                :loading="revokingId === invite.id"
                @click="revoke(invite.id)"
              />
            </li>
          </ul>
        </section>

        <div class="form-actions">
          <q-btn
            unelevated
            no-caps
            color="primary"
            type="submit"
            icon="save"
            :label="t('common.save')"
            :loading="saving"
            :disable="!hasChanges"
          />
        </div>
      </q-form>

      <AppConfirmDialog
        :model-value="Boolean(leaving)"
        :title="
          t(leavingSelf ? 'setup.members.leave.title' : 'setup.members.remove.title', {
            name: leaving?.name || '',
          })
        "
        :message="
          t(leavingSelf ? 'setup.members.leave.description' : 'setup.members.remove.description')
        "
        :cancel-label="t('common.cancel')"
        :confirm-label="
          t(leavingSelf ? 'setup.members.leave.confirm' : 'setup.members.remove.confirm')
        "
        confirm-color="negative"
        :loading="removing"
        @update:model-value="leaving = null"
        @confirm="confirmRemoval"
      />

      <AppConfirmDialog
        v-model="confirmCurrencyOpen"
        :title="t('setup.currency.confirmTitle')"
        :message="t('setup.currency.confirmDescription', { currency })"
        :cancel-label="t('common.cancel')"
        :confirm-label="t('setup.currency.confirmAction')"
        :loading="saving"
        @confirm="persist(true)"
      />
    </main>
  </q-page>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { authUser } from '@/services/auth'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import {
  listWorkspaceInvites,
  removeWorkspaceMember,
  revokeWorkspaceInvite,
} from '@/services/firebase/workspace.service'
import { useWorkspaceStore } from '@/stores/workspace-store'

const currencies = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'NZD',
  'JPY',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
]

const $q = useQuasar()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const workspaceStore = useWorkspaceStore()
const saving = ref(false)
const confirmCurrencyOpen = ref(false)
const invites = ref([])
const leaving = ref(null)
const removing = ref(false)
const revokingId = ref('')
const currency = ref('EUR')
const memberNames = ref({})

const workspaceId = computed(() => String(route.params.workspaceId))
const workspace = computed(
  () => workspaceStore.workspaces.find((candidate) => candidate.id === workspaceId.value) || null,
)
// The server enforces these rules; the UI only hides what the caller cannot change.
const isOwner = computed(() => workspace.value?.members?.[authUser.value?.uid]?.role === 'owner')
const currencyChanged = computed(() => currency.value !== (workspace.value?.currency || 'EUR'))
const members = computed(() =>
  (workspace.value?.memberIds || []).map((id) => ({
    id,
    name: workspace.value?.members?.[id]?.displayName || t('setup.members.fallbackName'),
  })),
)
const currencyOptions = computed(() =>
  currencies.map((code) => ({
    value: code,
    label: `${code} · ${currencyName(code)}`,
  })),
)
const homeRoute = computed(() => ({
  name: 'workspace-dashboard',
  params: { workspaceId: workspaceId.value },
}))
const hasChanges = computed(() => {
  if (!workspace.value) return false
  if (currency.value !== (workspace.value.currency || 'EUR')) return true
  return members.value.some(
    (member) => String(memberNames.value[member.id] || '').trim() !== member.name,
  )
})

const currentUserId = computed(() => authUser.value?.uid)
const leavingSelf = computed(() => leaving.value?.id === currentUserId.value)
// The owner removes any other member; a member can only leave. The owner can never leave.
const removable = computed(() =>
  isOwner.value
    ? members.value.filter((member) => member.id !== currentUserId.value)
    : members.value.filter((member) => member.id === currentUserId.value),
)

async function confirmRemoval() {
  removing.value = true
  const self = leavingSelf.value
  try {
    await removeWorkspaceMember(workspaceId.value, self ? null : leaving.value.id)
    $q.notify({
      type: 'positive',
      message: t(self ? 'setup.members.leave.done' : 'setup.members.remove.done'),
      position: 'top',
    })
    if (self) await router.push({ name: 'home' })
  } catch {
    $q.notify({ type: 'negative', message: t('setup.members.remove.error'), position: 'top' })
  } finally {
    removing.value = false
    leaving.value = null
  }
}

const isDemo = computed(() => isDemoWorkspaceId(workspaceId.value))
watch(workspace, reset, { immediate: true })
watch([workspaceId, isOwner], loadInvites, { immediate: true })

async function loadInvites() {
  invites.value = []
  if (!isOwner.value || isDemo.value) return
  try {
    invites.value = await listWorkspaceInvites(workspaceId.value)
  } catch {
    // The list is secondary to the settings form; a failed load leaves it empty.
  }
}

async function revoke(inviteId) {
  revokingId.value = inviteId
  try {
    await revokeWorkspaceInvite(workspaceId.value, inviteId)
    invites.value = invites.value.filter(({ id }) => id !== inviteId)
    $q.notify({ type: 'positive', message: t('setup.invites.revoked'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('setup.invites.revokeError'), position: 'top' })
  } finally {
    revokingId.value = ''
  }
}

function formatDate(milliseconds) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(milliseconds))
}

function reset(value) {
  currency.value = value?.currency || 'EUR'
  memberNames.value = Object.fromEntries(
    (value?.memberIds || []).map((id) => [
      id,
      value?.members?.[id]?.displayName || t('setup.members.fallbackName'),
    ]),
  )
}

function canEditName(memberId) {
  return isOwner.value || memberId === authUser.value?.uid
}

function save() {
  if (saving.value || !hasChanges.value) return
  if (currencyChanged.value) confirmCurrencyOpen.value = true
  else void persist(false)
}

async function persist(confirmNoConversion) {
  if (saving.value) return
  saving.value = true
  try {
    await workspaceStore.updateSettings(workspaceId.value, {
      currency: currency.value,
      confirmNoConversion,
      // Only names the caller may change and that actually changed are sent.
      memberNames: Object.fromEntries(
        members.value
          .filter(
            (member) =>
              canEditName(member.id) &&
              String(memberNames.value[member.id] || '').trim() !== member.name,
          )
          .map((member) => [member.id, String(memberNames.value[member.id]).trim()]),
      ),
    })
    $q.notify({ type: 'positive', message: t('setup.saved'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('setup.saveError'), position: 'top' })
  } finally {
    saving.value = false
    confirmCurrencyOpen.value = false
  }
}

function memberInitial(name) {
  return (
    String(name || '?')
      .trim()
      .charAt(0)
      .toUpperCase() || '?'
  )
}

function currencyName(code) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) || code
  } catch {
    return code
  }
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

.setup-page {
  @include financial-page;
}

.setup-shell {
  @include financial-shell;
  max-width: 50rem;
}

header {
  @include financial-header;
  margin-bottom: 0.75rem;
}

.back-button {
  @include financial-back-button;
}

h1 {
  @include financial-title;
}

.settings-form {
  display: grid;
  gap: 1rem;
}

.settings-card {
  padding: clamp(1rem, 3vw, 1.5rem);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
}

.section-heading {
  display: flex;
  gap: 0.9rem;
  align-items: flex-start;
}

.section-icon,
.member-avatar {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 50%;
  background: var(--color-blue-soft);
  color: var(--color-primary);
}

.section-icon {
  width: 2.75rem;
  height: 2.75rem;
  font-size: 1.25rem;
}

.section-heading h2 {
  margin: 0;
  font-size: 1.15rem;
}

.section-heading p {
  margin: 0.25rem 0 0;
  color: var(--color-copy);
  font-size: 0.85rem;
}

.invite-empty {
  margin: 1rem 0 0;
  color: var(--color-copy);
}
.invite-list {
  display: grid;
  gap: var(--space-2);
  margin: 1rem 0 0;
  padding: 0;
  list-style: none;
}
.invite-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.member-list {
  display: grid;
  gap: 0.85rem;
  margin-top: 1.25rem;
}

.member-field {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.75rem;
  align-items: center;
}

.member-avatar {
  width: 2.4rem;
  height: 2.4rem;
  font-weight: 750;
}

.member-input > span,
.currency-field > label {
  display: block;
  margin-bottom: 0.35rem;
  color: var(--color-ink-soft);
  font-size: 0.78rem;
  font-weight: 700;
}

.currency-field {
  max-width: 24rem;
  margin-top: 1.25rem;
}

.currency-field small {
  display: block;
  margin-top: 0.5rem;
  color: var(--color-muted);
  font-size: 0.75rem;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

@media (max-width: bp.$sm-max) {
  .settings-card {
    border-radius: var(--radius-md);
  }
}
</style>
