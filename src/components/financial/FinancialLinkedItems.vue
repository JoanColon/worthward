<template>
  <section
    v-if="draft.types.value.length"
    class="financial-links"
    :aria-label="t('financialLinks.title')"
  >
    <h3 class="app-row-title">{{ t('financialLinks.title') }}</h3>
    <div v-for="type in draft.types.value" :key="type" class="financial-links__group">
      <div
        v-for="row in draft.rows(type)"
        :key="row.item.id"
        class="financial-form-linked financial-links__row"
      >
        <q-icon :name="presentation(row).icon" />
        <div>
          <span
            class="financial-links__entity"
            :class="`financial-links__entity--${entityOf(row.type)}`"
          >
            {{ t(`financialLinks.entity.${entityOf(row.type)}`) }}
          </span>
          <strong class="app-row-title">{{ row.item.itemName }}</strong>
          <span class="app-caption">{{ presentation(row).caption }}</span>
          <span v-if="stateLabel(row)" class="app-caption">{{ stateLabel(row) }}</span>
        </div>
        <strong class="app-row-value">{{ presentation(row).amount }}</strong>
        <div class="financial-links__actions">
          <q-btn
            flat
            round
            dense
            icon="open_in_new"
            :aria-label="t('financialLinks.open', { name: row.item.itemName })"
            :disable="disabled"
            @click="emit('open', row)"
          />
          <q-btn
            v-if="!readOnly"
            flat
            round
            dense
            icon="link_off"
            :aria-label="t('financialLinks.unlink', { name: row.item.itemName })"
            :disable="locked"
            @click="requestUnlink(row)"
          />
        </div>
        <div v-if="draft.syncTypes.includes(row.type)" class="financial-links__sync">
          <q-toggle
            :model-value="draft.syncEnabled(row.type)"
            :label="t(`financialLinks.sync.${row.type}.label`)"
            :disable="
              locked ||
              (!draft.syncEnabled(row.type) && !draft.syncAvailability(row.type, row).available)
            "
            @update:model-value="requestSync(row, $event)"
          />
          <span v-if="syncHint(row)" class="app-caption">{{ syncHint(row) }}</span>
        </div>
      </div>
      <template v-if="!readOnly && !draft.limitReached(type)">
        <q-select
          v-if="pickingType === type"
          :model-value="null"
          outlined
          dense
          emit-value
          map-options
          autofocus
          hide-bottom-space
          :label="t(`financialLinks.link.${roleOf(type)}`)"
          :options="options(type)"
          :hint="options(type).length ? '' : t('financialLinks.none', { role: roleName(type) })"
          :disable="locked"
          @update:model-value="choose(type, $event)"
          @blur="pickingType = ''"
        >
          <template #prepend><q-icon name="link" /></template>
        </q-select>
        <q-btn
          v-else
          flat
          no-caps
          dense
          color="primary"
          icon="add_link"
          class="financial-links__add"
          :label="t(`financialLinks.link.${roleOf(type)}`)"
          :disable="locked"
          @click="pickingType = type"
        />
      </template>
    </div>

    <AppConfirmDialog
      v-model="confirmSync"
      :title="pendingSync ? t(`financialLinks.sync.${pendingSync.row.type}.confirmTitle`) : ''"
      :message="
        pendingSync
          ? t(`financialLinks.sync.${pendingSync.row.type}.confirmMessage`, {
              from: formatCurrency(pendingSync.preview.from),
              to: formatCurrency(pendingSync.preview.to),
              name: pendingSync.row.item.itemName,
            })
          : ''
      "
      :cancel-label="t('common.cancel')"
      :confirm-label="t('financialLinks.sync.confirmAction')"
      @confirm="confirmPendingSync"
    />
    <AppConfirmDialog
      v-model="confirmUnlink"
      :title="t('financialLinks.stopSyncTitle')"
      :message="t('financialLinks.stopSyncMessage')"
      :cancel-label="t('common.cancel')"
      :confirm-label="t('financialLinks.unlinkAction')"
      @confirm="confirmPendingUnlink"
    />
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AppConfirmDialog from '@/components/ui/AppConfirmDialog.vue'
import { getAssetCategory } from '@/config/asset-categories'
import { getIncomeCategory } from '@/config/income-categories'
import { getLiabilityCategory } from '@/config/liability-categories'
import { formatCurrency } from '@/utils/formatters'
import { calculateAnnualExpenseAmount } from '../../../functions/shared/expenses/calculations.js'
import {
  FINANCIAL_LINK_STATES,
  FINANCIAL_LINK_TYPES,
  counterpartRole,
  counterpartSection,
} from '../../../functions/shared/financial-links/index.js'
import { calculateAnnualIncomeAmount } from '../../../functions/shared/income/calculations.js'

const props = defineProps({
  /** Result of `useFinancialLinkDraft`: the form owns the draft, this component edits it. */
  draft: { type: Object, required: true },
  disabled: Boolean,
  readOnly: Boolean,
})
const emit = defineEmits(['open'])
const { t } = useI18n()
const locked = computed(() => props.disabled || !props.draft.ready.value)
const pickingType = ref('')
const confirmUnlink = ref(false)
let pendingUnlink = null
const confirmSync = ref(false)
const pendingSync = ref(null)

/** Turning sync on may replace the amount, so that case is confirmed; turning it off is not. */
function requestSync(row, enabled) {
  const preview = enabled ? props.draft.syncPreview(row.type, row) : null
  if (preview && preview.from !== preview.to) {
    pendingSync.value = { row, preview }
    confirmSync.value = true
    return
  }
  props.draft.setSync(row.type, row, enabled)
}

function confirmPendingSync() {
  if (pendingSync.value)
    props.draft.setSync(pendingSync.value.row.type, pendingSync.value.row, true)
  pendingSync.value = null
  confirmSync.value = false
}

function syncHint(row) {
  if (props.draft.syncEnabled(row.type)) {
    // A choice kept while the source went manual or the plan lapsed is paused, not following.
    const paused = props.draft.syncReason(row.type, row.item)
    return t(`financialLinks.sync.${row.type}.${paused || 'on'}`)
  }
  const { reason } = props.draft.syncAvailability(row.type, row)
  return t(`financialLinks.sync.${row.type}.${reason || 'off'}`)
}

function roleOf(type) {
  return counterpartRole(type, props.draft.section, props.draft.item?.())
}

/** ALIE entity (assets, liabilities, income, expenses) of the linked counterpart. */
function entityOf(type) {
  return counterpartSection(type, props.draft.section)
}

function roleName(type) {
  return t(`financialLinks.roles.${roleOf(type)}`).toLowerCase()
}

function options(type) {
  return props.draft.candidates(type).map((item) => ({ value: item.id, label: item.itemName }))
}

function choose(type, id) {
  pickingType.value = ''
  props.draft.link(type, id)
}

function requestUnlink(row) {
  if (row.state === FINANCIAL_LINK_STATES.AUTOMATED) {
    pendingUnlink = row
    confirmUnlink.value = true
    return
  }
  props.draft.unlink(row.type, row.item.id)
}

function confirmPendingUnlink() {
  if (pendingUnlink) props.draft.unlink(pendingUnlink.type, pendingUnlink.item.id)
  pendingUnlink = null
  confirmUnlink.value = false
}

// Only links that can control an amount say who controls it.
function stateLabel(row) {
  if (
    ![FINANCIAL_LINK_TYPES.PORTFOLIO_DIVIDENDS, FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT].includes(
      row.type,
    )
  ) {
    return ''
  }
  if (row.state !== FINANCIAL_LINK_STATES.AUTOMATED) return t('financialLinks.state.linked')
  // Seen from the portfolio, the counterpart is the income that follows it.
  // Seen from the owner of the source, the counterpart is the item that follows it.
  if (props.draft.section === 'assets') return t('financialLinks.state.syncsIncome')
  if (props.draft.section === 'liabilities') return t('financialLinks.state.syncsPayment')
  return row.type === FINANCIAL_LINK_TYPES.MORTGAGE_PAYMENT
    ? t('financialLinks.state.mortgageModel')
    : t('financialLinks.state.synced', { name: row.item.itemName })
}

/** Icon, category caption and the figure that matters for the counterpart's module. */
function presentation({ section, item }) {
  if (section === 'assets') {
    const category = getAssetCategory(item.categoryId)
    return {
      icon: category?.icon || 'link',
      caption: t(`assets.subtypes.${item.subcategoryId}`),
      amount: formatCurrency(item.currentValue),
    }
  }
  if (section === 'liabilities') {
    const category = getLiabilityCategory(item.categoryId)
    return {
      icon: category?.icon || 'link',
      caption: t(category?.nameKey || 'financialLinks.title'),
      amount: formatCurrency(item.balance),
    }
  }
  if (section === 'income') {
    const category = getIncomeCategory(item.categoryId)
    return {
      icon: category?.icon || 'link',
      caption: t(`income.subtypes.${item.subcategoryId}`),
      amount: t('financialLinks.perYear', {
        amount: formatCurrency(calculateAnnualIncomeAmount(item.calculation)),
      }),
    }
  }
  return {
    icon: 'home',
    caption: t(`expenses.categories.${item.categoryId}.name`),
    amount: t('financialLinks.perYear', {
      amount: formatCurrency(calculateAnnualExpenseAmount(item.estimate)),
    }),
  }
}
</script>
