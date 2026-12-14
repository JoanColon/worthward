import { ref } from 'vue'
import { useQuasar } from 'quasar'

/**
 * Category setup, selection and deletion of an Assets or Liabilities page. Both stores expose the
 * same operations; the page keeps its metrics, values and item flows.
 * `categoryHasData(categoryId)` decides whether disabling a category needs confirmation.
 */
export function usePositionCategoryActions({ store, workspaceId, errorMessage, categoryHasData }) {
  const $q = useQuasar()
  const saving = ref(false)
  const editingCategories = ref(false)
  const confirmDisable = ref(false)
  const confirmCategoryDelete = ref(false)
  const deletingCategory = ref(null)
  const pendingSelection = ref(null)

  async function persist(action) {
    saving.value = true
    try {
      await action()
      return true
    } catch {
      $q.notify({ type: 'negative', message: errorMessage(), position: 'top' })
      return false
    } finally {
      saving.value = false
    }
  }

  async function completeSetup(selected) {
    await persist(() => store.completeSetup(workspaceId.value, selected))
  }

  function requestCategorySave(selected) {
    const removedWithData = store.enabledCategories.some(
      (categoryId) => !selected.includes(categoryId) && categoryHasData(categoryId),
    )
    if (removedWithData) {
      pendingSelection.value = selected
      confirmDisable.value = true
      return
    }
    saveCategorySelection(selected)
  }

  async function savePendingCategories() {
    confirmDisable.value = false
    await saveCategorySelection(pendingSelection.value)
    pendingSelection.value = null
  }

  async function saveCategorySelection(selected) {
    const saved = await persist(() => store.saveCategorySelection(workspaceId.value, selected))
    if (saved) editingCategories.value = false
  }

  function requestCategoryDelete(category) {
    deletingCategory.value = category
    confirmCategoryDelete.value = true
  }

  async function deleteCategory() {
    if (!deletingCategory.value || saving.value) return
    const saved = await persist(() =>
      store.deleteCategory(workspaceId.value, deletingCategory.value.id),
    )
    if (saved) {
      confirmCategoryDelete.value = false
      deletingCategory.value = null
    }
  }

  return {
    saving,
    persist,
    editingCategories,
    confirmDisable,
    confirmCategoryDelete,
    deletingCategory,
    completeSetup,
    requestCategorySave,
    savePendingCategories,
    requestCategoryDelete,
    deleteCategory,
  }
}
