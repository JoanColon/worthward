import { ref, watch } from 'vue'

/**
 * Confirms before a form dialog drops unsaved edits. `getState` serializes every draft field, so a
 * change made in a tab that is not visible still counts; `snapshot` records the pristine state.
 */
export function useDiscardGuard({ getState, isLocked, onCancel }) {
  const discardDialog = ref(false)
  let initialState = ''
  // Action waiting for the user's decision when leaving the form some other way than cancelling.
  let pendingAction = null

  function snapshot() {
    initialState = getState()
  }

  function requestCancel() {
    if (isLocked()) return
    if (getState() !== initialState) discardDialog.value = true
    else onCancel()
  }

  /** Runs `action` at once when nothing changed; otherwise only after the user discards the draft. */
  function requestLeave(action) {
    if (isLocked()) return
    if (getState() !== initialState) {
      pendingAction = action
      discardDialog.value = true
    } else action()
  }

  function confirmDiscard() {
    const action = pendingAction
    pendingAction = null
    discardDialog.value = false
    if (action) action()
    else onCancel()
  }

  watch(discardDialog, (open) => {
    if (!open) pendingAction = null
  })

  return { discardDialog, snapshot, requestCancel, requestLeave, confirmDiscard }
}
