import { doc, onSnapshot } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '@/firebase/firebase'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

function financialYearRef(workspaceId, year) {
  return doc(db, 'workspaces', workspaceId, 'financialYears', String(year))
}

export async function ensureFinancialYear(workspaceId, year) {
  assertMutableWorkspaceId(workspaceId)
  assertYear(year)
  return httpsCallable(functions, 'ensureFinancialYear')({ workspaceId, year })
}

export function subscribeFinancialYear(workspaceId, year, onValue, onError) {
  assertYear(year)
  return onSnapshot(
    financialYearRef(workspaceId, year),
    // Metadata changes tell when the server has confirmed what the cache showed.
    { includeMetadataChanges: true },
    (snapshot) =>
      onValue(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null, {
        exists: snapshot.exists(),
        fromCache: snapshot.metadata.fromCache,
      }),
    onError,
  )
}

function assertYear(year) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) {
    throw new Error('A valid financial year is required')
  }
}
