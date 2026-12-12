import { computed, ref, watch } from 'vue'
import { assetCategories } from '@/config/asset-categories'
import { useAssetsStore } from '@/stores/assets-store'
import { useExpensesStore } from '@/stores/expenses-store'
import { useIncomeStore } from '@/stores/income-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import {
  FINANCIAL_LINKS,
  FINANCIAL_LINK_STATES,
  counterpartSection,
  financialLinkChanges,
  financialLinkLimit,
  financialLinkTypesForItem,
  linkSyncAvailability,
  linkCandidates,
  syncSourceSupplies,
  resolveItemLinks,
  syncRequested,
} from '../../functions/shared/financial-links/index.js'

/**
 * Draft of the links of one financial item while its form is open. Nothing is written here: the
 * form reads `changes()` when it saves, so a link chosen in Settings is persisted with the item in
 * one atomic mutation and discarded with the rest of the draft.
 *
 * `item` is the persisted item (or a new draft with its role fields), `section` its model section.
 *
 * `getEntitlement` is the workspace entitlement that decides whether an automation can act; `null`
 * (unknown) never pauses. `sync` lets the form edit the automation of the links it owns (dividends
 * on Income, the mortgage payment on Expenses): `{ types, preview(type, row), onChange(type, row,
 * enabled) }`. The sync choice is
 * its own draft value: linking never turns it on, and unlinking turns it off.
 */
export function useFinancialLinkDraft({
  section,
  getItem,
  getDraftItem = getItem,
  getEntitlement = () => null,
  sync = {},
}) {
  const assets = useAssetsStore()
  const liabilities = useLiabilitiesStore()
  const income = useIncomeStore()
  const expenses = useExpensesStore()

  const selected = ref({})
  // Configured sync per link type and whether the user touched it in this draft.
  const syncChoice = ref({})
  const syncTouched = ref({})
  let persisted = {}
  const syncTypes = sync.types || []

  const model = computed(() => ({
    assets: assetCategories.flatMap(({ id }) => assets.itemsForCategory(id)),
    liabilities: liabilities.allItems,
    income: income.allItems,
    expenses: expenses.allItems,
  }))

  // Links of other documents are only known once the whole model is loaded; until then the draft
  // is read-only and saves no relation, so a missing document is never read as an unlink.
  const ready = computed(() =>
    [assets, liabilities, income, expenses].every((store) => store.modelStatus === 'ready'),
  )

  // Types follow the item being edited, so a new item changes them while the user picks a subtype.
  const types = computed(() => financialLinkTypesForItem(section, getDraftItem()))

  // Links of other documents resolve from the loaded model: when it finishes loading after the
  // form opened, the draft is read again (nothing could be edited meanwhile) so a later change
  // starts from the complete set instead of replacing it.
  watch(
    ready,
    (isReady, wasReady) => {
      if (isReady && !wasReady) reset()
    },
    { flush: 'sync' },
  )

  /** Loads the persisted links as the draft. Call whenever the form resets. */
  function reset() {
    const item = getItem()
    const next = {}
    persisted = {}
    const links = item?.id ? resolveItemLinks(section, item, model.value) : []
    for (const type of Object.keys(FINANCIAL_LINKS)) {
      const ids = links.filter((link) => link.type === type).map((link) => link.item.id)
      if (ids.length) {
        next[type] = [...ids]
        persisted[type] = [...ids]
      }
    }
    // The reference this item stores is read from the document itself: it survives even when the
    // other item is not (yet) in the store, instead of being dropped by the next save.
    for (const [type, definition] of Object.entries(FINANCIAL_LINKS)) {
      const stored = definition.owner.section === section ? item?.[definition.owner.field] : null
      if (stored) {
        next[type] = [stored]
        persisted[type] = [stored]
      }
    }
    selected.value = next
    const choice = {}
    for (const type of syncTypes) {
      const field = FINANCIAL_LINKS[type].syncField
      const source = next[type]?.[0]
        ? findItem(counterpartSection(type, section), next[type][0])
        : null
      // A stored choice is shown as it is; a legacy link without the flag syncs while its source can.
      choice[type] =
        typeof item?.[field] === 'boolean'
          ? item[field]
          : Boolean(next[type]?.length) &&
            syncRequested(item, field) &&
            syncSourceSupplies(type, source)
    }
    syncChoice.value = choice
    syncTouched.value = {}
  }

  function findItem(counterpart, id) {
    return model.value[counterpart].find((candidate) => candidate.id === id) || null
  }

  /** Counterpart rows for one link type: the item, its section and its automation state. */
  function rows(type) {
    const other = counterpartSection(type, section)
    const item = getItem()
    const links = item?.id ? resolveItemLinks(section, item, model.value) : []
    return (selected.value[type] || [])
      .map((id) => {
        const counterpart = findItem(other, id)
        if (!counterpart) return null
        const persistedLink = links.find((link) => link.type === type && link.item.id === id)
        // Where this form owns the sync, the row shows the draft choice; from the other end the
        // stored state. Either way an automation paused by the plan reads as a manual link.
        const configured = syncTypes.includes(type)
          ? syncChoice.value[type] && syncSourceSupplies(type, counterpart)
            ? FINANCIAL_LINK_STATES.AUTOMATED
            : FINANCIAL_LINK_STATES.LINKED
          : persistedLink?.state || FINANCIAL_LINK_STATES.LINKED
        const source = FINANCIAL_LINKS[type].counterpart.section === other ? counterpart : item
        const state =
          configured === FINANCIAL_LINK_STATES.AUTOMATED && syncPaused(type, source)
            ? FINANCIAL_LINK_STATES.LINKED
            : configured
        return { type, section: other, item: counterpart, state }
      })
      .filter(Boolean)
  }

  /** Items the user can still link, never offering one already in the draft. */
  function candidates(type) {
    const other = counterpartSection(type, section)
    const item = getDraftItem()
    const taken = new Set(selected.value[type] || [])
    // A candidate linked elsewhere in the persisted model is excluded by `linkCandidates`; items
    // freed in this draft stay unavailable until saved, which keeps the 1:1 rules simple.
    const own = { ...item, id: getItem()?.id || null }
    return linkCandidates(type, section, own, model.value)
      .filter((candidate) => !taken.has(candidate.id))
      .filter((candidate) => findItem(other, candidate.id))
  }

  function limitReached(type) {
    return (selected.value[type] || []).length >= financialLinkLimit(type, section)
  }

  function link(type, id) {
    if (!id) return
    const current = selected.value[type] || []
    if (current.includes(id)) return
    selected.value = {
      ...selected.value,
      [type]: financialLinkLimit(type, section) === 1 ? [id] : [...current, id],
    }
    // A new link is a plain relationship; automating it is a separate, explicit step.
    if (syncTypes.includes(type)) setSyncChoice(type, false)
  }

  function setSyncChoice(type, enabled) {
    syncChoice.value = { ...syncChoice.value, [type]: enabled }
    syncTouched.value = { ...syncTouched.value, [type]: true }
  }

  // A configured sync whose plan lapsed keeps its choice but acts on nothing until Pro returns.
  function syncPaused(type, source) {
    const entitlement = getEntitlement()
    return (
      entitlement != null && linkSyncAvailability(type, source, entitlement).reason === 'no_pro'
    )
  }

  /** Why a configured sync cannot act now: `no_source`, `no_pro` or `null` when it can. */
  function syncReason(type, source) {
    if (!syncSourceSupplies(type, source)) return 'no_source'
    return syncPaused(type, source) ? 'no_pro' : null
  }

  /** Whether the user can switch this link's sync on right now, and why not. */
  function syncAvailability(type, row) {
    return linkSyncAvailability(type, row.item, getEntitlement())
  }

  /** What turning sync on would overwrite, for the confirmation: `{ from, to }` or null. */
  function syncPreview(type, row) {
    return sync.preview?.(type, row) || null
  }

  function setSync(type, row, enabled) {
    setSyncChoice(type, enabled)
    sync.onChange?.(type, row, enabled)
  }

  function unlink(type, id) {
    selected.value = {
      ...selected.value,
      [type]: (selected.value[type] || []).filter((candidate) => candidate !== id),
    }
    if (syncTypes.includes(type)) setSyncChoice(type, false)
  }

  /** `{ fields, relations }` to merge into the save payload. */
  function changes() {
    const result = financialLinkChanges(section, types.value, selected.value, persisted)
    for (const type of syncTypes.filter((candidate) => types.value.includes(candidate))) {
      const definition = FINANCIAL_LINKS[type]
      const id = selected.value[type]?.[0]
      const stored = getItem()?.[definition.syncField]
      if (!id) {
        // Unlinking switches the automation off explicitly, so a previous `true` can never be
        // combined with a missing reference.
        if (persisted[type]?.[0] || stored !== undefined)
          result.fields[definition.syncField] = false
        continue
      }
      const changed = (persisted[type]?.[0] ?? null) !== id
      // An untouched link keeps what it stored (including an absent legacy flag).
      if (changed || syncTouched.value[type]) {
        result.fields[definition.syncField] = syncChoice.value[type] === true
      } else if (typeof stored === 'boolean') result.fields[definition.syncField] = stored
    }
    // Relations of other documents are never sent from a partially loaded model.
    return ready.value ? result : { ...result, relations: {} }
  }

  /** Stable text for the discard guard. */
  function state() {
    return JSON.stringify(
      types.value.map((type) => [
        type,
        [...(selected.value[type] || [])].sort(),
        syncTypes.includes(type) ? syncChoice.value[type] === true : null,
      ]),
    )
  }

  return {
    section,
    ready,
    types,
    rows,
    candidates,
    limitReached,
    link,
    unlink,
    syncTypes,
    syncEnabled: (type) => syncChoice.value[type] === true,
    syncPaused,
    syncReason,
    syncAvailability,
    syncPreview,
    setSync,
    reset,
    changes,
    state,
  }
}
