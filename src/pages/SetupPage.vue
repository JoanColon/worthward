<template>
  <q-page class="setup-page">
    <main class="setup-shell">
      <AppPageHeader
        :title="t('setup.title')"
        :subtitle="t('setup.subtitle')"
        :back-label="t('navigation.backToWorkspaceHome')"
        :back-to="homeRoute"
      />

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
            <div
              v-for="member in members"
              :key="member.id"
              class="member-field"
              :class="{ 'member-field--actions': hasMemberActions }"
            >
              <button
                v-if="canEditMember(member.id)"
                type="button"
                class="member-avatar-button"
                :aria-label="t('setup.members.avatar.edit', { name: member.name })"
                @click="openAvatar(member)"
              >
                <MemberAvatar
                  :initials="memberAvatar(member.id).avatarInitials"
                  :color="memberAvatar(member.id).avatarColor"
                  size="2.75rem"
                />
              </button>
              <MemberAvatar
                v-else
                :initials="memberAvatar(member.id).avatarInitials"
                :color="memberAvatar(member.id).avatarColor"
                size="2.75rem"
              />
              <label class="member-input">
                <span>{{ t('setup.members.name') }}</span>
                <q-input
                  v-model.trim="memberNames[member.id]"
                  outlined
                  dense
                  hide-bottom-space
                  maxlength="80"
                  :disable="!canEditMember(member.id)"
                  :rules="[
                    (value) =>
                      Boolean(String(value || '').trim()) || t('setup.members.nameRequired'),
                  ]"
                />
              </label>
              <FinancialRowActions
                class="member-actions"
                :name="member.name"
                :actions="memberActions(member.id)"
                @select="leaving = member"
              />
            </div>
          </div>

          <div v-if="isOwner && !isDemo" class="invite-section">
            <h3>{{ t('setup.invites.title') }}</h3>
            <p>{{ t('setup.invites.description') }}</p>
            <p v-if="!invites.length">{{ t('setup.invites.empty') }}</p>
            <ul v-else class="invite-list">
              <li v-for="invite in invites" :key="invite.id">
                <span>{{
                  t('setup.invites.expires', { date: formatDate(invite.expiresAt) })
                }}</span>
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

      <MemberAvatarDialog
        v-model="avatarOpen"
        :member-name="avatarMember?.name"
        :avatar-initials="memberAvatar(avatarMember?.id).avatarInitials"
        :avatar-color="memberAvatar(avatarMember?.id).avatarColor"
        @confirm="applyAvatar"
      />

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
import FinancialRowActions from '@/components/financial/FinancialRowActions.vue'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import MemberAvatar from '@/components/ui/MemberAvatar.vue'
import MemberAvatarDialog from '@/components/workspace/MemberAvatarDialog.vue'
import { authUser } from '@/services/auth'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import {
  listWorkspaceInvites,
  removeWorkspaceMember,
  revokeWorkspaceInvite,
} from '@/services/firebase/workspace.service'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { resolveMemberAvatar } from '../../functions/shared/workspaces/member-avatar.js'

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
// Avatar fields changed in this form and not saved yet, by member.
const avatarDrafts = ref({})
const avatarOpen = ref(false)
const avatarMember = ref(null)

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
  if (Object.keys(avatarDrafts.value).length) return true
  return members.value.some(
    (member) => String(memberNames.value[member.id] || '').trim() !== member.name,
  )
})

const currentUserId = computed(() => authUser.value?.uid)
const leavingSelf = computed(() => leaving.value?.id === currentUserId.value)
const hasMemberActions = computed(() =>
  members.value.some((member) => memberActions(member.id).length),
)

// The owner removes any other member; a member can only leave. The owner can never leave.
function memberActions(memberId) {
  const self = memberId === currentUserId.value
  if (isDemo.value || self === isOwner.value) return []
  return [
    {
      id: self ? 'leave' : 'remove',
      label: t(self ? 'setup.members.manage.leave' : 'setup.members.manage.remove'),
      icon: self ? 'logout' : 'person_remove',
      group: 'removal',
      tone: 'negative',
    },
  ]
}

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
  avatarDrafts.value = {}
  memberNames.value = Object.fromEntries(
    (value?.memberIds || []).map((id) => [
      id,
      value?.members?.[id]?.displayName || t('setup.members.fallbackName'),
    ]),
  )
}

function canEditMember(memberId) {
  return !isDemo.value && (isOwner.value || memberId === authUser.value?.uid)
}

function memberAvatar(memberId) {
  return resolveMemberAvatar({
    ...workspace.value?.members?.[memberId],
    displayName: memberNames.value[memberId],
    ...avatarDrafts.value[memberId],
  })
}

function openAvatar(member) {
  avatarMember.value = member
  avatarOpen.value = true
}

// Only the fields that differ from the saved avatar are drafted, so initials left untouched keep
// following the name.
function applyAvatar(avatar) {
  const memberId = avatarMember.value.id
  const saved = resolveMemberAvatar({
    ...workspace.value?.members?.[memberId],
    displayName: memberNames.value[memberId],
  })
  const drafts = { ...avatarDrafts.value }
  delete drafts[memberId]
  const changes = Object.entries(avatar).filter(([field, value]) => value !== saved[field])
  if (changes.length) drafts[memberId] = Object.fromEntries(changes)
  avatarDrafts.value = drafts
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
              canEditMember(member.id) &&
              String(memberNames.value[member.id] || '').trim() !== member.name,
          )
          .map((member) => [member.id, String(memberNames.value[member.id]).trim()]),
      ),
      memberAvatars: avatarDrafts.value,
    })
    $q.notify({ type: 'positive', message: t('setup.saved'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('setup.saveError'), position: 'top' })
  } finally {
    saving.value = false
    confirmCurrencyOpen.value = false
  }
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
@use '@/css/mixins' as *;

.setup-page {
  @include financial-page;
}

.setup-shell {
  @include financial-shell;
  max-width: 50rem;
}

.settings-form {
  display: grid;
  gap: 1rem;
  margin-top: var(--page-section-gap);
}

.settings-card {
  @include dashboard-card;
  padding: clamp(1rem, 3vw, 1.5rem);
}

.section-heading {
  display: flex;
  gap: 0.9rem;
  align-items: flex-start;
}

.section-icon {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 50%;
  background: var(--color-blue-soft);
  color: var(--color-primary);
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

.invite-section {
  margin-top: 1.25rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--color-line);
}

.invite-section h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.4;
}

.invite-section p {
  margin: 0.25rem 0 0;
  color: var(--color-copy);
  font-size: 0.85rem;
}

.invite-section p + p {
  margin-top: 0.75rem;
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

// Every row keeps the menu column, so the owner's field lines up with the rest.
.member-field--actions {
  grid-template-columns: auto 1fr 2.25rem;
  column-gap: 0.5rem;
}

// Centres the 36px button on the 40px field, below its label.
.member-actions {
  align-self: end;
  margin-bottom: 0.125rem;
}

.member-avatar-button {
  display: grid;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
}

.member-avatar-button:hover .member-avatar {
  border-color: var(--color-primary);
}

.member-avatar-button:focus-visible {
  @include focus-ring;
}

// Grid drops the inline gap below the field.
.member-input {
  display: grid;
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
</style>
