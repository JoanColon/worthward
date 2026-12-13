import { ref } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useFinancialLinkModel } from '@/composables/useFinancialLinkModel'
import { breakdownBlockReason } from '../../functions/shared/core/breakdown.js'

/**
 * Explicit breakdown of one item, shared by Income, Assets and Liabilities pages: which items can
 * be broken down now (and why not), the dialog state, and the outcome of the save. The section
 * supplies `save(sourceId, items)`; the dialog keeps its draft locally until it is saved.
 */
export function useItemBreakdown({
  section,
  readOnly,
  selectedMemberId,
  memberIds,
  save,
  savedMessage,
  errorMessage,
}) {
  const $q = useQuasar()
  const { t } = useI18n()
  const { model, ready } = useFinancialLinkModel()
  const open = ref(false)
  const source = ref(null)
  const saving = ref(false)

  /**
   * 'ready' when the item can be broken down now; otherwise 'linked' (also when another section
   * references it), 'specialized', 'scope' or 'pending' while the other sections are loading.
   */
  function status(item) {
    if (readOnly.value || !item) return null
    if (!ready.value) return 'pending'
    const reason = breakdownBlockReason(item, { section, model: model.value })
    if (reason) return reason
    const allMembers = selectedMemberId.value === 'all' || memberIds.value.length === 1
    return allMembers ? 'ready' : 'scope'
  }

  function blockedText(item) {
    const reason = status(item)
    if (reason === 'linked') return t('breakdown.unlinkFirst')
    if (reason === 'scope') return t('breakdown.allScopeOnly')
    if (reason === 'pending') return ''
    return t('breakdown.specialized')
  }

  /** Item name, with the kind of residual when the item is one. */
  function caption(item) {
    if (!item.isUnclassified) return item.itemName
    const label =
      item.unclassifiedLevel === 'category'
        ? t('breakdown.unclassified')
        : t('breakdown.remainingEstimate')
    return `${item.itemName} · ${label}`
  }

  function begin(item) {
    if (status(item) !== 'ready') return
    source.value = item
    open.value = true
  }

  async function submit(items) {
    if (!source.value || saving.value) return
    saving.value = true
    try {
      await save(source.value.id, items)
      open.value = false
      $q.notify({ type: 'positive', message: savedMessage(), position: 'top' })
    } catch (error) {
      const message = String(error?.message || '')
      const stale = message.includes('stale-preview')
      const text = stale
        ? t('breakdown.stale')
        : message.includes('Unlink this item')
          ? t('breakdown.unlinkFirst')
          : message.includes('cannot be broken down')
            ? t('breakdown.specialized')
            : errorMessage()
      $q.notify({ type: 'negative', message: text, position: 'top' })
      if (stale) open.value = false
    } finally {
      saving.value = false
    }
  }

  return { open, source, saving, status, blockedText, caption, begin, submit }
}
