import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { authUser } from '@/services/auth'
import { useFinancialScopeStore } from '@/stores/financial-scope-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { getWorkspaceMembers } from '@/utils/workspace-members'

/** The workspace of the current route, its members and the member scope selected in it. */
export function useWorkspaceContext() {
  const route = useRoute()
  const workspaceStore = useWorkspaceStore()
  const scopeStore = useFinancialScopeStore()

  const workspaceId = computed(() => String(route.params.workspaceId))
  const readOnly = computed(() => isDemoWorkspaceId(workspaceId.value))
  const workspace = computed(
    () => workspaceStore.workspaces.find(({ id }) => id === workspaceId.value) || null,
  )
  const members = computed(() => getWorkspaceMembers(workspace.value))
  const memberIds = computed(() => members.value.map(({ id }) => id))
  const selectedMemberId = computed({
    get: () => scopeStore.get(workspaceId.value, memberIds.value, authUser.value?.uid),
    set: (memberId) => scopeStore.select(workspaceId.value, memberId),
  })

  return { workspaceId, readOnly, workspace, members, memberIds, selectedMemberId }
}
