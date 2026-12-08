import { collection, getDocs, orderBy, query } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '@/firebase/firebase'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

export async function getFinancialHistory(workspaceId) {
  const historyQuery = query(
    collection(db, 'workspaces', workspaceId, 'financialYears'),
    orderBy('year', 'asc'),
  )
  const snapshot = await getDocs(historyQuery)
  return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))
}

/** Explicit correction of one value of a closed historical month (backend-owned write). */
export async function correctFinancialHistoryValue(workspaceId, correction) {
  assertMutableWorkspaceId(workspaceId)
  return httpsCallable(functions, 'correctFinancialHistoryValue')({ workspaceId, ...correction })
}
