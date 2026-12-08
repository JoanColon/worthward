import { collection, onSnapshot } from 'firebase/firestore'
import { db } from '@/firebase/firebase'
import { defaultModelConfig, modelConfigRef } from '@/services/firebase/model-config.service'

const COLLECTIONS = {
  assets: 'modelAssets',
  liabilities: 'modelLiabilities',
  income: 'modelIncome',
  expenses: 'modelExpenses',
}

/**
 * Subscribes to one Financial Model section: its config document and its whole source collection.
 * `settled` is false for an empty snapshot served only from the local cache, which cannot yet
 * distinguish "no documents" from "not downloaded"; callers must not treat it as loaded.
 */
export function subscribeModelSection(workspaceId, section, { onConfig, onItems, onError }) {
  const collectionName = COLLECTIONS[section]
  if (!collectionName) throw new Error('A valid model section is required')
  const stops = [
    onSnapshot(
      modelConfigRef(workspaceId, section),
      (snapshot) =>
        onConfig(
          snapshot.exists() ? snapshot.data() : defaultModelConfig(section),
          snapshot.exists() || !snapshot.metadata.fromCache,
        ),
      onError,
    ),
    onSnapshot(
      collection(db, 'workspaces', workspaceId, collectionName),
      (snapshot) =>
        onItems(
          snapshot.docs.map((document) => ({ id: document.id, ...document.data() })),
          !snapshot.empty || !snapshot.metadata.fromCache,
        ),
      onError,
    ),
  ]
  return () => stops.forEach((stop) => stop())
}
