import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  createWorkspace,
  deleteWorkspace as deleteWorkspaceDocument,
  getUserWorkspaces,
  subscribeUserWorkspaces,
  updateWorkspaceSettings as updateWorkspaceSettingsDocument,
} from '@/services/firebase/workspace.service'
import {
  getActiveWorkspaceId,
  saveActiveWorkspaceId,
} from '@/services/firebase/user-preferences.service'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'

export const useWorkspaceStore = defineStore('workspace', () => {
  const workspaces = ref([])
  const activeWorkspaceId = ref(null)
  const loading = ref(false)
  const error = ref(null)
  const initializedForUserId = ref(null)
  let loadRequestId = 0
  let workspaceUnsubscribe = null
  let watchedUserId = null

  const realWorkspaces = computed(() =>
    workspaces.value.filter((workspace) => !isDemoWorkspaceId(workspace.id)),
  )
  const hasWorkspaces = computed(() => realWorkspaces.value.length > 0)
  const activeWorkspaceIsDemo = computed(() => isDemoWorkspaceId(activeWorkspaceId.value))
  const ready = computed(() => initializedForUserId.value !== null)
  const activeWorkspace = computed(
    () => workspaces.value.find((workspace) => workspace.id === activeWorkspaceId.value) || null,
  )

  async function load(user, force = false) {
    if (!user?.uid || (!force && initializedForUserId.value === user.uid)) return

    loading.value = true
    error.value = null
    const requestId = ++loadRequestId

    try {
      // Listening first lets the query below share the listener instead of being billed twice.
      startWatching(user.uid)
      const [loadedWorkspaces, storedWorkspaceId] = await Promise.all([
        getUserWorkspaces(),
        getActiveWorkspaceId(),
      ])
      if (requestId !== loadRequestId) return
      workspaces.value = loadedWorkspaces
      initializedForUserId.value = user.uid
      await restoreActiveWorkspace(storedWorkspaceId)
    } catch (loadError) {
      if (requestId !== loadRequestId) return
      error.value = loadError
      throw loadError
    } finally {
      if (requestId === loadRequestId) loading.value = false
    }
  }

  async function create(payload) {
    const workspace = await createWorkspace(payload)
    // The live listener may already have delivered the new workspace before the callable returns.
    const existingIndex = workspaces.value.findIndex(({ id }) => id === workspace.id)
    if (existingIndex < 0) workspaces.value.push(workspace)
    else workspaces.value[existingIndex] = workspace
    initializedForUserId.value = workspace.createdBy
    try {
      await setActiveWorkspace(workspace.id)
    } catch {
      // Creating the workspace succeeded. Keep it active in this session even if
      // persisting the convenience preference fails, so navigation can continue.
      activeWorkspaceId.value = workspace.id
    }
    return workspace
  }

  async function deleteWorkspace(workspaceId) {
    await deleteWorkspaceDocument(workspaceId)
    workspaces.value = workspaces.value.filter((workspace) => workspace.id !== workspaceId)
    if (activeWorkspaceId.value === workspaceId) {
      await clearActiveWorkspace()
      await selectOnlyWorkspace()
    }
  }

  async function updateSettings(workspaceId, settings) {
    const updated = await updateWorkspaceSettingsDocument(workspaceId, settings)
    const index = workspaces.value.findIndex((workspace) => workspace.id === workspaceId)
    if (index < 0) throw new Error('Workspace not found')
    workspaces.value[index] = { ...workspaces.value[index], ...updated }
    return workspaces.value[index]
  }

  async function setActiveWorkspace(workspaceId) {
    const id = String(workspaceId || '')
    if (!workspaces.value.some((workspace) => workspace.id === id)) return false
    if (activeWorkspaceId.value === id) return true

    const previousWorkspaceId = activeWorkspaceId.value
    activeWorkspaceId.value = id
    if (isDemoWorkspaceId(id)) return true
    try {
      await saveActiveWorkspaceId(id)
    } catch (saveError) {
      activeWorkspaceId.value = previousWorkspaceId
      throw saveError
    }
    return true
  }

  async function clearActiveWorkspace() {
    const previousWorkspaceId = activeWorkspaceId.value
    activeWorkspaceId.value = null
    if (isDemoWorkspaceId(previousWorkspaceId)) return
    try {
      await saveActiveWorkspaceId(null)
    } catch (saveError) {
      activeWorkspaceId.value = previousWorkspaceId
      throw saveError
    }
  }

  function setMilestoneTracking(workspaceId, milestoneTracking) {
    const index = workspaces.value.findIndex((workspace) => workspace.id === workspaceId)
    if (index < 0) return
    workspaces.value[index] = { ...workspaces.value[index], milestoneTracking }
  }

  function reset() {
    loadRequestId += 1
    workspaces.value = []
    activeWorkspaceId.value = null
    error.value = null
    initializedForUserId.value = null
    loading.value = false
    stopWatching()
  }

  function stopWatching() {
    workspaceUnsubscribe?.()
    workspaceUnsubscribe = null
    watchedUserId = null
  }

  function startWatching(userId) {
    if (workspaceUnsubscribe && watchedUserId === userId) return
    stopWatching()
    watchedUserId = userId
    workspaceUnsubscribe = subscribeUserWorkspaces(
      userId,
      (realWorkspaceUpdates) => {
        if (initializedForUserId.value !== userId) return
        const demo = workspaces.value.filter(({ id }) => isDemoWorkspaceId(id))
        workspaces.value = [...realWorkspaceUpdates, ...demo]
        if (
          activeWorkspaceId.value &&
          !workspaces.value.some(({ id }) => id === activeWorkspaceId.value)
        ) {
          activeWorkspaceId.value = null
          void selectOnlyWorkspace()
        }
      },
      (watchError) => {
        // A failed listener is over: the next load subscribes again.
        stopWatching()
        if (initializedForUserId.value === userId) error.value = watchError
      },
    )
  }

  async function restoreActiveWorkspace(storedWorkspaceId) {
    const storedWorkspaceExists = realWorkspaces.value.some(
      (workspace) => workspace.id === storedWorkspaceId,
    )
    const nextWorkspaceId = storedWorkspaceExists
      ? storedWorkspaceId
      : realWorkspaces.value.length === 1
        ? realWorkspaces.value[0].id
        : null

    activeWorkspaceId.value = nextWorkspaceId
    if (storedWorkspaceId !== nextWorkspaceId) await saveActiveWorkspaceId(nextWorkspaceId)
  }

  async function selectOnlyWorkspace() {
    if (realWorkspaces.value.length === 1) await setActiveWorkspace(realWorkspaces.value[0].id)
  }

  return {
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    activeWorkspaceIsDemo,
    realWorkspaces,
    hasWorkspaces,
    ready,
    loading,
    error,
    load,
    create,
    deleteWorkspace,
    updateSettings,
    setActiveWorkspace,
    clearActiveWorkspace,
    setMilestoneTracking,
    reset,
  }
})
