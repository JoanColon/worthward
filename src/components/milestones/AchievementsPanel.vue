<template>
  <q-page class="achievements-panel">
    <main>
      <MilestoneSummary
        v-if="progress.length"
        :total-count="visibleMilestones.length"
        :achieved-count="achievedCount"
      />

      <q-banner v-if="!readOnly && !trackingActive && !loading" rounded class="setup-banner">
        <template #avatar>
          <q-icon name="flag" />
        </template>
        <strong class="app-row-title">{{ t('milestones.setup.title') }}</strong>
        <p class="app-caption">{{ t('milestones.setup.description') }}</p>
        <template #action>
          <q-btn
            unelevated
            no-caps
            color="primary"
            icon="task_alt"
            :label="t('milestones.setup.action')"
            @click="activationDialogOpen = true"
          />
        </template>
      </q-banner>

      <div v-if="loading && !progress.length" class="app-page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('milestones.loading') }}</span>
      </div>
      <section v-else-if="error && !progress.length" class="app-page-state">
        <q-icon name="cloud_off" />
        <p class="app-body">{{ t('milestones.error') }}</p>
        <q-btn
          unelevated
          no-caps
          color="primary"
          icon="refresh"
          :label="t('common.retry')"
          @click="retry"
        />
      </section>
      <template v-else>
        <nav class="milestone-filters" :aria-label="t('achievements.filterLabel')">
          <button
            v-for="filter in filters"
            :key="filter.id"
            type="button"
            :class="[`family--${filter.id}`, { active: activeFilter === filter.id }]"
            :aria-pressed="activeFilter === filter.id"
            @click="activeFilter = filter.id"
          >
            <q-icon :name="filter.icon" />
            <span>{{ filter.label }}</span>
            <small>{{ filter.count }}</small>
          </button>
        </nav>

        <div class="family-grid">
          <section
            v-for="family in filteredFamilies"
            :key="family.id"
            class="family-card"
            :class="`family--${family.id}`"
          >
            <header class="family-header">
              <span class="family-icon"><q-icon :name="family.icon" /></span>
              <div class="family-copy">
                <div class="family-title">
                  <h2 class="app-card-title">{{ t(`milestones.families.${family.id}.title`) }}</h2>
                  <q-btn
                    flat
                    round
                    dense
                    size="sm"
                    icon="info_outline"
                    class="family-info-button"
                    :aria-label="
                      t('milestones.familyInfoAction', {
                        family: t(`milestones.families.${family.id}.title`),
                      })
                    "
                    @click.stop="showFamilyInfo(family.id)"
                    @keydown.stop
                  >
                    <q-tooltip v-if="$q.screen.gt.xs" max-width="24rem">
                      {{ t(`milestones.families.${family.id}.info`) }}
                    </q-tooltip>
                  </q-btn>
                </div>
                <p class="app-caption">
                  {{ t(`milestones.families.${family.id}.shortDescription`) }}
                </p>
                <strong class="family-count app-caption">
                  {{
                    t('achievements.familyCount', {
                      achieved: family.achieved,
                      total: family.total,
                    })
                  }}
                  {{ t('achievements.achieved').toLowerCase() }}
                </strong>
                <span class="family-progress-track">
                  <span :style="{ width: `${family.percentage}%` }" />
                </span>
              </div>
            </header>

            <div class="achievement-list">
              <article
                v-for="milestone in family.filteredMilestones"
                :key="milestone.id"
                role="button"
                tabindex="0"
                :aria-label="
                  t('achievements.openDetails', { achievement: milestoneTitle(milestone) })
                "
                :class="{
                  unlocked: milestoneIsUnlocked(milestone),
                  pending: milestone.pending,
                  current: family.currentIds.has(milestone.id),
                  locked: !milestoneIsUnlocked(milestone) && !family.currentIds.has(milestone.id),
                }"
                @click="openAchievement(milestone)"
                @keydown.enter.prevent="openAchievement(milestone)"
                @keydown.space.prevent="openAchievement(milestone)"
              >
                <MilestoneBadge
                  :family="milestone.family"
                  :milestone-id="milestone.id"
                  :level="milestoneLevel(family, milestone)"
                  :final="family.milestones.at(-1)?.id === milestone.id"
                  :locked="!milestoneIsUnlocked(milestone) && !family.currentIds.has(milestone.id)"
                />
                <strong class="milestone-title app-row-title">{{
                  milestoneTitle(milestone)
                }}</strong>
                <div
                  v-if="milestoneIsUnlocked(milestone)"
                  class="milestone-state app-caption achieved"
                >
                  <q-icon name="check_circle" />
                  <span>{{ achievedDateLabel(milestone.id) }}</span>
                </div>
                <template v-else-if="family.currentIds.has(milestone.id)">
                  <div class="milestone-current-row app-caption">
                    <q-linear-progress
                      rounded
                      size="0.42rem"
                      :value="milestone.progress"
                      track-color="grey-3"
                    />
                    <b>{{ Math.round(milestone.progress * 100) }}%</b>
                  </div>
                  <small class="app-caption">{{ currentTargetLabel(milestone) }}</small>
                </template>
                <div v-else class="milestone-state app-caption">
                  <q-icon name="lock_outline" />
                  <span>{{ t('achievements.locked') }}</span>
                </div>
              </article>
            </div>
          </section>
          <p v-if="!filteredFamilies.length" class="filter-empty">
            {{ t('achievements.filterEmpty') }}
          </p>
        </div>
      </template>

      <AppBottomSheet
        v-if="selectedInfoFamily"
        v-model="infoDialogOpen"
        :title="t(`milestones.families.${selectedInfoFamily.id}.infoTitle`)"
      >
        <template #leading>
          <span class="family-icon" :class="`family--${selectedInfoFamily.id}`">
            <q-icon :name="selectedInfoFamily.icon" />
          </span>
        </template>
        <div class="app-info-copy">
          <p>{{ t(`milestones.families.${selectedInfoFamily.id}.info`) }}</p>
        </div>
      </AppBottomSheet>

      <q-dialog v-model="achievementDialogOpen" class="achievement-detail-dialog-shell">
        <q-card
          v-if="selectedMilestone && selectedMilestoneFamily"
          class="achievement-detail-dialog"
        >
          <q-btn
            v-close-popup
            flat
            round
            dense
            icon="close"
            class="dialog-close"
            :aria-label="t('common.close')"
          />
          <q-card-section class="achievement-detail-body">
            <MilestoneBadge
              :family="selectedMilestone.family"
              :milestone-id="selectedMilestone.id"
              :level="milestoneLevel(selectedMilestoneFamily, selectedMilestone)"
              :final="selectedMilestoneFamily.milestones.at(-1)?.id === selectedMilestone.id"
              :locked="!milestoneIsUnlocked(selectedMilestone)"
            />
            <span class="achievement-detail-family app-section-label">
              {{ t(`milestones.families.${selectedMilestone.family}.title`) }}
            </span>
            <h2 class="app-page-title">{{ milestoneTitle(selectedMilestone) }}</h2>
            <p class="app-body">{{ milestoneDescription(selectedMilestone) }}</p>
            <div
              class="milestone-state app-row-title"
              :class="{ achieved: milestoneIsUnlocked(selectedMilestone) }"
            >
              <q-icon
                :name="milestoneIsUnlocked(selectedMilestone) ? 'check_circle' : 'lock_outline'"
              />
              <span>
                {{
                  milestoneIsUnlocked(selectedMilestone)
                    ? achievedDateLabel(selectedMilestone.id)
                    : t('achievements.locked')
                }}
              </span>
            </div>
          </q-card-section>
          <q-card-actions v-if="milestoneIsUnlocked(selectedMilestone)" align="center">
            <q-btn
              unelevated
              no-caps
              color="primary"
              icon="share"
              class="achievement-share-button"
              :label="t('achievements.share.action')"
              :loading="sharingAchievement"
              @click="shareAchievement"
            />
          </q-card-actions>
        </q-card>
      </q-dialog>

      <AppConfirmDialog
        v-model="activationDialogOpen"
        persistent
        :title="t('milestones.setup.confirmTitle')"
        :cancel-label="t('common.cancel')"
        :confirm-label="t('milestones.setup.confirmAction')"
        :loading="activationLoading"
        @confirm="activateTracking"
      >
        <div class="app-info-copy">
          <p>{{ t('milestones.setup.confirmDescription') }}</p>
          <p class="app-caption">{{ t('milestones.setup.confirmNote') }}</p>
        </div>
      </AppConfirmDialog>
    </main>
  </q-page>
</template>

<script setup>
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import MilestoneBadge from '@/components/milestones/MilestoneBadge.vue'
import MilestoneSummary from '@/components/milestones/MilestoneSummary.vue'
import { BRAND } from '@/config/brand'
import { milestoneBadgeAssets } from '@/config/milestone-badges'
import { milestoneFamilies } from '@/config/milestone-families'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useMilestonesStore } from '@/stores/milestones-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { ACCENT_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'
import { getWorkspaceMembers } from '@/utils/workspace-members'

const achievementFamilies = ['netWorth', 'freedom', 'safety', 'debt']
  .map((familyId) => milestoneFamilies.find(({ id }) => id === familyId))
  .filter(Boolean)

const { t } = useI18n()
const $q = useQuasar()
const route = useRoute()
const milestonesStore = useMilestonesStore()
const scopeStore = useFinancialScopeStore()
const workspaceStore = useWorkspaceStore()
const workspaceId = computed(() => String(route.params.workspaceId))
const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
const {
  achievements,
  achievementsReady,
  activationLoading,
  currentMonth,
  error,
  financialYear,
  historyDocuments,
  loading,
  trackingActive,
} = storeToRefs(milestonesStore)
const workspace = computed(
  () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
)
const members = computed(() => getWorkspaceMembers(workspace.value))
const memberIds = computed(() => members.value.map(({ id }) => id))
const selectedMemberId = computed(() =>
  scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
)
// As in the store, nothing is measured until the financial year and the achievements are read:
// otherwise a direct link would fail or show every achievement as not reached.
const progress = computed(() => {
  if (!financialYear.value || !achievementsReady.value) return []
  return calculateMilestoneProgress({
    financialYear: financialYear.value,
    financialHistory: historyDocuments.value,
    achievements: trackingActive.value ? achievements.value : [],
    month: currentMonth.value,
    memberId: selectedMemberId.value,
  })
})
const activeFilter = ref('all')
const infoDialogOpen = ref(false)
const activationDialogOpen = ref(false)
const achievementDialogOpen = ref(false)
const sharingAchievement = ref(false)
const selectedInfoFamilyId = ref(null)
const selectedMilestone = ref(null)

watch(
  workspaceId,
  () => {
    activeFilter.value = 'all'
  },
  { immediate: true },
)

const visibleMilestones = computed(() =>
  progress.value.filter(
    (milestone) => milestone.family !== 'debt' || milestone.relevant || milestone.achieved,
  ),
)
const achievedCount = computed(
  () => visibleMilestones.value.filter((milestone) => milestoneIsUnlocked(milestone)).length,
)
const filters = computed(() => [
  {
    id: 'all',
    label: t('achievements.filters.all'),
    count: visibleMilestones.value.length,
    icon: 'grid_view',
  },
  ...achievementFamilies.map((family) => ({
    ...family,
    label: t(`milestones.families.${family.id}.title`),
    count: visibleMilestones.value.filter(({ family: familyId }) => familyId === family.id).length,
  })),
])
const families = computed(() =>
  achievementFamilies.map((family) => {
    const milestones = visibleMilestones.value.filter(
      ({ family: familyId }) => familyId === family.id,
    )
    const achieved = milestones.filter((milestone) => milestoneIsUnlocked(milestone)).length
    const remaining = milestones.filter((milestone) => !milestoneIsUnlocked(milestone))
    const currentIds = new Set(
      (family.id === 'debt'
        ? remaining.filter(({ relevant }) => relevant)
        : remaining.slice(0, 1)
      ).map(({ id }) => id),
    )
    return {
      ...family,
      milestones,
      achieved,
      total: milestones.length,
      percentage: milestones.length ? (achieved / milestones.length) * 100 : 0,
      currentIds,
    }
  }),
)
const filteredFamilies = computed(() =>
  families.value
    .map((family) => ({
      ...family,
      filteredMilestones: family.milestones,
    }))
    .filter(
      ({ id, filteredMilestones }) =>
        filteredMilestones.length && (activeFilter.value === 'all' || activeFilter.value === id),
    ),
)
const achievementById = computed(
  () => new Map(achievements.value.map((achievement) => [achievement.milestoneId, achievement])),
)
const selectedInfoFamily = computed(() =>
  achievementFamilies.find(({ id }) => id === selectedInfoFamilyId.value),
)
const selectedMilestoneFamily = computed(() =>
  families.value.find(({ id }) => id === selectedMilestone.value?.family),
)

function retry() {
  milestonesStore.load(workspaceId.value, true)
}

function showFamilyInfo(familyId) {
  if (!$q.screen.lt.sm) return
  selectedInfoFamilyId.value = familyId
  infoDialogOpen.value = true
}

function openAchievement(milestone) {
  selectedMilestone.value = milestone
  achievementDialogOpen.value = true
}

function milestoneIsUnlocked(milestone) {
  return trackingActive.value ? milestone.achieved : milestone.reached
}

async function activateTracking() {
  if (readOnly.value) return
  try {
    await milestonesStore.activateTracking()
    activationDialogOpen.value = false
    $q.notify({ type: 'positive', message: t('milestones.setup.activated') })
  } catch {
    $q.notify({ type: 'negative', message: t('milestones.setup.activationError') })
  }
}

function milestoneTitle(milestone) {
  return t(`milestones.items.${milestone.id}`, {
    amount: formatCurrency(milestone.target),
  })
}

function milestoneDescription(milestone) {
  if (milestone.family === 'safety') {
    return t('milestones.descriptions.safety', { target: milestone.target })
  }
  if (milestone.family === 'freedom') {
    return t('milestones.descriptions.freedom', { target: milestone.target })
  }
  if (milestone.family === 'netWorth') {
    if (milestone.id === 'net_worth_positive') {
      return t('milestones.descriptions.netWorthPositive')
    }
    return t('milestones.descriptions.netWorth', { target: formatCurrency(milestone.target) })
  }
  return t(`milestones.descriptions.${milestone.id}`)
}

function milestoneLevel(family, milestone) {
  const index = family.milestones.findIndex(({ id }) => id === milestone.id)
  if (index < 0 || family.milestones.length < 2) return 0
  return Math.round((index / (family.milestones.length - 1)) * 3)
}

function currentTargetLabel(milestone) {
  const current = milestone.currentValue
  if (milestone.family === 'safety') {
    return t('milestones.values.monthsCurrentTarget', {
      current: formatDecimal(current),
      target: milestone.target,
    })
  }
  if (milestone.family === 'freedom') {
    return t('milestones.values.yearsCurrentTarget', {
      current: formatDecimal(current),
      target: milestone.target,
    })
  }
  if (milestone.family === 'debt') {
    return t('milestones.values.remaining', { value: formatCurrency(current) })
  }
  return `${formatCurrency(current)} / ${formatCurrency(milestone.target)}`
}

function formatDecimal(value) {
  if (value == null) return '—'
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(Number(value || 0))
}

function achievedDateLabel(milestoneId) {
  const date = achievementDate(milestoneId)
  if (!date) return t('achievements.achieved')
  return t('milestones.achievedOn', {
    date: new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(date),
  })
}

function achievementDate(milestoneId) {
  const value = achievementById.value.get(milestoneId)?.achievedAt
  return typeof value?.toDate === 'function' ? value.toDate() : value ? new Date(value) : null
}

async function shareAchievement() {
  const milestone = selectedMilestone.value
  if (!milestone || !milestoneIsUnlocked(milestone) || sharingAchievement.value) return

  sharingAchievement.value = true
  try {
    const blob = await createAchievementShareImage(milestone)
    const fileName = `worthward-${slugify(milestoneTitle(milestone))}.png`
    const file = new File([blob], fileName, { type: 'image/png' })
    const shareData = {
      title: t('achievements.share.title', { achievement: milestoneTitle(milestone) }),
      text: [
        milestoneTitle(milestone),
        milestoneDescription(milestone),
        achievedDateLabel(milestone.id),
      ]
        .filter(Boolean)
        .join('\n'),
      files: [file],
    }

    if (
      typeof navigator.share === 'function' &&
      (!navigator.canShare || navigator.canShare({ files: [file] }))
    ) {
      await navigator.share(shareData)
      return
    }

    if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      $q.notify({ type: 'positive', message: t('achievements.share.copied') })
      return
    }

    downloadBlob(blob, fileName)
    $q.notify({ type: 'positive', message: t('achievements.share.downloaded') })
  } catch (error) {
    if (error?.name !== 'AbortError') {
      try {
        const blob = await createAchievementShareImage(milestone)
        downloadBlob(blob, `worthward-${slugify(milestoneTitle(milestone))}.png`)
        $q.notify({ type: 'positive', message: t('achievements.share.downloaded') })
      } catch {
        $q.notify({ type: 'negative', message: t('achievements.share.error') })
      }
    }
  } finally {
    sharingAchievement.value = false
  }
}

async function createAchievementShareImage(milestone) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const context = canvas.getContext('2d')
  const familyColor = {
    safety: '#16815f',
    freedom: ACCENT_COLORS.violet,
    debt: '#ea6f22',
    netWorth: ACCENT_COLORS.blue,
  }[milestone.family]

  const background = context.createLinearGradient(0, 0, 1080, 1350)
  background.addColorStop(0, '#f5f7f9')
  background.addColorStop(0.55, '#ffffff')
  background.addColorStop(1, `${familyColor}16`)
  context.fillStyle = background
  context.fillRect(0, 0, 1080, 1350)

  context.strokeStyle = `${familyColor}55`
  context.lineWidth = 4
  context.strokeRect(42, 42, 996, 1266)

  const logo = await loadImage(BRAND.logoPng)
  context.drawImage(logo, 78, 68, 300, 100)

  const image = await loadImage(milestoneBadgeAssets[milestone.id])
  context.drawImage(image, 230, 135, 620, 620)

  context.textAlign = 'center'
  context.fillStyle = familyColor
  context.font = '700 27px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
  context.fillText(t(`milestones.families.${milestone.family}.title`).toUpperCase(), 540, 805)

  context.fillStyle = '#0b1633'
  context.font = '750 64px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
  let nextY = drawWrappedText(context, milestoneTitle(milestone), 540, 880, 850, 72)

  context.fillStyle = '#526987'
  context.font = '400 32px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
  nextY = drawWrappedText(context, milestoneDescription(milestone), 540, nextY + 30, 820, 45)

  context.fillStyle = familyColor
  context.font = '700 27px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
  context.fillText(achievedDateLabel(milestone.id).toUpperCase(), 540, Math.max(nextY + 58, 1235))

  return canvasToBlob(canvas)
}

function drawWrappedText(context, text, x, y, maxWidth, lineHeight) {
  const words = String(text).split(/\s+/)
  const lines = []
  let line = ''

  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  })
  if (line) lines.push(line)

  lines.forEach((value, index) => context.fillText(value, x, y + index * lineHeight))
  return y + lines.length * lineHeight
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.addEventListener('load', () => resolve(image), { once: true })
    image.addEventListener('error', () => reject(new Error('Unable to load badge image.')), {
      once: true,
    })
    image.src = src
  })
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Unable to create badge image.'))),
      'image/png',
      1,
    )
  })
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function slugify(value) {
  return String(value || 'achievement')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
@use '@/css/mixins' as *;

// The panel sits inside the Progress page, which owns the page padding.
.achievements-panel {
  min-height: 0;
  overflow-x: clip;
  background: radial-gradient(circle at 70% 0%, rgb(228 248 240 / 55%), transparent 24rem);
}

// Identity of each family: its filter, header, progress and unlocked milestones share one accent.
.family--safety {
  --family-color: var(--color-success);
  --family-soft: linear-gradient(135deg, #f5fcf8, #eaf8f1);
}

.family--freedom {
  --family-color: var(--color-purple);
  --family-soft: linear-gradient(135deg, #fbf9ff, #f2edff);
}

.family--debt {
  --family-color: #ea6f22;
  --family-soft: linear-gradient(135deg, #fffaf6, #fff1e8);
}

.family--netWorth {
  --family-color: var(--color-primary);
  --family-soft: linear-gradient(135deg, #f7fbff, #eaf4ff);
}

.setup-banner {
  margin-top: var(--page-section-gap);
  padding: var(--space-4) var(--space-5);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-card);
  background: var(--color-blue-soft);

  p {
    margin: var(--card-title-subtitle-gap) 0 0;
  }

  :deep(.q-banner__avatar) {
    color: var(--color-primary);
    font-size: 1.7rem;
  }
}

.milestone-filters {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--space-3);
  margin-top: var(--page-section-gap);

  button {
    @include button-reset;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-width: 0;
    min-height: var(--button-height-lg);
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--color-line);
    border-radius: 999px;
    background: var(--color-surface);
    box-shadow: var(--shadow-control);
    color: var(--family-color, var(--color-copy));
    font-size: var(--font-size-card-subtitle);
    font-weight: var(--font-weight-bold);
    transition:
      border-color 150ms ease,
      box-shadow 150ms ease,
      transform 150ms ease;
  }

  button:hover {
    border-color: color-mix(in srgb, var(--family-color, var(--color-ink)) 38%, white);
    box-shadow: 0 0.45rem 1.2rem rgb(26 45 70 / 9%);
    transform: translateY(-1px);
  }

  button:focus-visible {
    @include focus-ring;
  }

  .q-icon {
    font-size: 1.35rem;
  }

  small {
    color: var(--color-muted);
    font-size: var(--font-size-caption);
  }

  button.active {
    border-color: var(--color-ink);
    background: var(--color-ink);
    color: var(--color-inverse);
  }

  button.active small {
    color: var(--color-inverse-muted);
  }
}

.family-grid {
  display: grid;
  gap: var(--space-4);
  margin-top: var(--page-section-gap);
}

.family-card {
  @include dashboard-card;
  display: grid;
  grid-template-columns: minmax(13.5rem, 14.25rem) minmax(0, 1fr);
  overflow: hidden;
}

.family-header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-5);
  background: var(--family-soft);

  p {
    margin: 0;
  }
}

.family-icon {
  display: grid;
  place-items: center;
  flex: 0 0 2.75rem;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: var(--radius-md);
  background: var(--family-soft);
  color: var(--family-color);
  font-size: 1.35rem;
}

.family-header .family-icon {
  background: var(--color-inverse-muted);
}

.family-copy {
  display: grid;
  flex: 1;
  align-content: start;
  gap: var(--space-1);
  min-width: 0;
}

.family-title {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

.family-info-button {
  color: var(--color-muted);
}

.family-count {
  margin-top: var(--space-4);
  color: var(--color-ink);
  font-weight: var(--font-weight-bold);
}

.family-progress-track {
  height: var(--financial-distribution-bar-height);
  overflow: hidden;
  border-radius: 999px;
  background: rgb(255 255 255 / 76%);

  > span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--family-color);
  }
}

.achievement-list {
  display: grid;
  // Up to five columns; fewer when a badge would no longer fit in its card.
  grid-template-columns: repeat(
    auto-fill,
    minmax(max(8.75rem, calc((100% - 4 * var(--space-3)) / 5)), 1fr)
  );
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3);

  article {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 7rem minmax(2.65rem, auto) minmax(2rem, auto);
    align-content: center;
    justify-items: center;
    gap: var(--space-1);
    min-width: 0;
    min-height: 12.7rem;
    padding: var(--space-3) var(--space-2);
    border: 1px solid var(--color-line);
    border-radius: var(--radius-card);
    background: linear-gradient(180deg, var(--color-surface), #fbfcfe);
    box-shadow: var(--shadow-card);
    text-align: center;
    cursor: pointer;
    transition:
      border-color 150ms ease,
      box-shadow 150ms ease,
      transform 150ms ease;
  }

  article:focus-visible {
    @include focus-ring;
  }

  article.unlocked {
    border-color: color-mix(in srgb, var(--family-color) 48%, white);
    background: linear-gradient(
      180deg,
      color-mix(in srgb, var(--family-color) 6%, white),
      var(--color-surface) 70%
    );
  }

  article.current {
    border-color: color-mix(in srgb, var(--family-color) 34%, var(--color-line));
    box-shadow: 0 0.4rem 1.2rem color-mix(in srgb, var(--family-color) 11%, transparent);
  }

  article:hover {
    border-color: color-mix(in srgb, var(--family-color) 38%, var(--color-line));
    box-shadow: 0 0.65rem 1.5rem rgb(25 49 77 / 10%);
    transform: translateY(-2px);
  }

  :deep(.milestone-badge) {
    width: 7rem;
    height: 7rem;
  }

  :deep(.badge-asset) {
    width: 7.4rem;
    height: 7.4rem;
  }

  :deep(.milestone-badge > svg:not(.badge-laurel)) {
    width: 6.35rem;
    height: 6.35rem;
  }

  :deep(.badge-lock) {
    top: 0.3rem;
    right: 0.1rem;
    width: 1.75rem;
    height: 1.75rem;
    font-size: 1rem;
  }

  small {
    overflow: hidden;
    max-width: 100%;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.milestone-title {
  max-width: 10.5rem;
  line-height: 1.18;
}

.milestone-state {
  display: flex;
  align-items: center;
  align-self: end;
  gap: var(--space-1);
  color: var(--color-muted);
  font-weight: var(--font-weight-semibold);
  line-height: 1.25;

  &.achieved {
    color: var(--color-success-dark);
  }

  .q-icon {
    flex: 0 0 auto;
    font-size: 1rem;
  }
}

.milestone-current-row {
  display: grid;
  grid-template-columns: minmax(3rem, 1fr) auto;
  align-self: end;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  color: var(--color-ink);

  .q-linear-progress {
    color: var(--family-color);
  }
}

.filter-empty {
  @include dashboard-card;
  margin: 0;
  padding: var(--space-10);
  color: var(--color-copy);
  text-align: center;
}

.achievement-detail-dialog {
  @include financial-dialog-card(34rem);
  position: relative;
  overflow-y: auto;
  background:
    radial-gradient(circle at 50% 18%, rgb(228 248 240 / 80%), transparent 15rem),
    var(--color-surface);

  :deep(.q-card__actions) {
    padding: var(--space-3) var(--space-8) var(--space-6);
  }
}

.achievement-detail-body {
  display: grid;
  justify-items: center;
  gap: var(--space-3);
  padding: var(--space-8) var(--space-8) var(--space-3);
  text-align: center;

  p {
    max-width: 28rem;
    margin: 0;
  }

  .milestone-badge {
    width: 15rem;
    height: 15rem;
  }

  :deep(.badge-asset) {
    width: 16rem;
    height: 16rem;
  }

  :deep(.badge-lock) {
    width: 3rem;
    height: 3rem;
    font-size: 1.55rem;
  }
}

.achievement-detail-family {
  color: var(--color-success-dark);
}

.achievement-share-button {
  min-width: 12rem;
  border-radius: 999px;
}

@media (max-width: bp.$md-max) {
  .milestone-filters {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: bp.$content-compact-max) {
  // Two wide filters over three narrow ones; "All" closes the second row.
  .milestone-filters {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--space-2);

    button {
      grid-column: span 2;
      gap: var(--space-1);
      min-height: var(--button-height-md);
      padding-inline: var(--space-2);
    }

    .q-icon {
      font-size: 1.2rem;
    }

    .family--netWorth,
    .family--freedom {
      grid-column: span 3;
    }

    .family--all {
      order: 1;
    }
  }

  // One continuous gallery: families lose their card and header, and their milestones flow together.
  .family-card,
  .achievement-list {
    display: contents;
  }

  .family-header {
    display: none;
  }

  .family-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .filter-empty {
    grid-column: 1 / -1;
  }

  .achievement-list {
    article {
      grid-template-rows: 5.8rem minmax(2.35rem, auto) minmax(2rem, auto);
      min-height: 10.8rem;
      padding: var(--space-2) var(--space-1);
    }

    article:hover {
      transform: none;
    }

    :deep(.milestone-badge) {
      width: 5.7rem;
      height: 5.7rem;
    }

    :deep(.badge-asset) {
      width: 6rem;
      height: 6rem;
    }

    :deep(.milestone-badge > svg:not(.badge-laurel)) {
      width: 5.2rem;
      height: 5.2rem;
    }

    :deep(.badge-lock) {
      top: 0.1rem;
      right: -0.15rem;
      width: 1.65rem;
      height: 1.65rem;
    }

    small {
      display: none;
    }
  }

  .milestone-title {
    font-size: var(--font-size-card-subtitle);
  }

  .milestone-current-row {
    width: calc(100% - var(--space-2));
    gap: var(--space-1);
  }

  .achievement-detail-body {
    padding: var(--space-5) var(--space-4) var(--space-3);

    .milestone-badge {
      width: 12rem;
      height: 12rem;
    }

    :deep(.badge-asset) {
      width: 13rem;
      height: 13rem;
    }
  }

  .achievement-detail-dialog :deep(.q-card__actions) {
    padding: var(--space-3) var(--space-4) var(--space-5);
  }
}

@media (max-width: 360px) {
  .achievement-list {
    article {
      grid-template-rows: 5.1rem minmax(2.35rem, auto) minmax(2rem, auto);
    }

    :deep(.milestone-badge) {
      width: 5rem;
      height: 5rem;
    }

    :deep(.badge-asset) {
      width: 5.25rem;
      height: 5.25rem;
    }
  }
}
</style>
