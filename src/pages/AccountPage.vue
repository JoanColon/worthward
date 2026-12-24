<template>
  <q-page class="account-page">
    <main class="account-content">
      <AppPageHeader :title="t('account.title')" :subtitle="t('account.subtitle')" size="hero" />

      <ProSection class="account-pro" />

      <q-card flat bordered class="account-card">
        <q-card-section>
          <h2 class="app-card-title">{{ t('account.legalTitle') }}</h2>
          <p class="app-card-subtitle">{{ t('account.legalDescription') }}</p>
        </q-card-section>
        <q-list separator class="account-links">
          <q-item
            v-for="link in legalLinks"
            :key="link.href"
            clickable
            :href="link.href"
            target="_blank"
            rel="noopener"
          >
            <q-item-section avatar>
              <q-icon :name="link.icon" color="primary" />
            </q-item-section>
            <q-item-section>
              <q-item-label>{{ t(link.title) }}</q-item-label>
              <q-item-label caption>{{ t(link.description) }}</q-item-label>
            </q-item-section>
            <q-item-section side>
              <q-icon name="open_in_new" size="1.1rem" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>

      <q-card flat bordered class="account-card">
        <q-card-section class="account-website">
          <div>
            <h2 class="app-card-title">{{ t('account.websiteTitle') }}</h2>
            <p class="app-card-subtitle">{{ t('account.websiteDescription') }}</p>
          </div>
          <div class="account-website-actions">
            <q-btn
              outline
              no-caps
              color="primary"
              icon="language"
              :label="websiteLabel"
              :href="BRAND.websiteUrl"
              target="_blank"
              rel="noopener"
            />
            <q-btn
              outline
              no-caps
              color="primary"
              icon="share"
              :label="t('account.shareApp')"
              @click="shareWorthward"
            />
          </div>
        </q-card-section>
      </q-card>

      <q-card flat bordered class="account-card danger-card">
        <q-card-section>
          <h2 class="app-card-title">{{ t('account.deleteTitle') }}</h2>
          <p class="app-card-subtitle">{{ t('account.deleteDescription') }}</p>
          <q-btn
            unelevated
            no-caps
            color="negative"
            icon="delete_forever"
            :label="t('account.deleteAction')"
            @click="confirmingDelete = true"
          />
        </q-card-section>
      </q-card>
    </main>

    <AppConfirmDialog
      v-model="confirmingDelete"
      :title="t('account.confirmTitle')"
      :message="t('account.confirmDescription')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('account.deleteAction')"
      confirm-color="negative"
      persistent
      :loading="deleting"
      @confirm="removeAccount"
    />
  </q-page>
</template>

<script setup>
import { ref } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import ProSection from '@/components/account/ProSection.vue'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { BRAND } from '@/config/brand'
import { shareApp } from '@/services/share-app'
import { deleteAccount } from '@/services/firebase/account.service'

const privacyUrl = new URL('/privacy/', BRAND.websiteUrl).href
const termsUrl = new URL('/terms/', BRAND.websiteUrl).href
const websiteLabel = new URL(BRAND.websiteUrl).host
const legalLinks = [
  {
    href: privacyUrl,
    icon: 'shield',
    title: 'account.privacyPolicy',
    description: 'account.privacyDescription',
  },
  {
    href: termsUrl,
    icon: 'description',
    title: 'account.termsOfUse',
    description: 'account.termsDescription',
  },
]
const $q = useQuasar()
const { t } = useI18n()
const router = useRouter()
const confirmingDelete = ref(false)
const deleting = ref(false)

async function shareWorthward() {
  try {
    const result = await shareApp({
      title: t('account.shareTitle'),
      text: t('account.shareMessage'),
    })
    if (result === 'copied') {
      $q.notify({ type: 'positive', message: t('account.shareCopied'), position: 'top' })
    }
  } catch {
    $q.notify({ type: 'negative', message: t('account.shareError'), position: 'top' })
  }
}

async function removeAccount() {
  deleting.value = true
  try {
    await deleteAccount()
    confirmingDelete.value = false
    await router.replace({ name: 'login' })
    $q.notify({ type: 'positive', message: t('account.deleted'), position: 'top' })
  } catch {
    $q.notify({ type: 'negative', message: t('account.errors.generic'), position: 'top' })
  } finally {
    deleting.value = false
  }
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;

.account-page {
  padding: clamp(1.25rem, 3vw, 3rem);
}
.account-content {
  width: min(52rem, 100%);
  margin: 0 auto;
}
.account-pro {
  margin-top: 1.25rem;
}
.account-card {
  margin-top: 1.25rem;
  border-radius: 1rem;
}
.account-card .app-card-subtitle {
  margin-top: 0.35rem;
}
.danger-card .app-card-subtitle {
  margin-bottom: 1rem;
}
.account-links {
  border-top: 1px solid var(--color-line);
}
.account-website {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.account-website-actions {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: 0.75rem;
}
@media (max-width: bp.$xs-max) {
  .account-website-actions {
    grid-auto-flow: row;
    width: 100%;
  }
}
.danger-card {
  border-color: rgba(193, 38, 38, 0.35);
}
</style>
