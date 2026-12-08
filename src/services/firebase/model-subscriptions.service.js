import { collection, onSnapshot } from 'firebase/firestore'
import { db } from '@/firebase/firebase'
import { defaultModelConfig, modelConfigRef } from '@/services/firebase/model-config.service'

const COLLECTIONS = {
  assets: 'modelAssets',
  liabilities: 'modelLiabilities',
  income: 'modelIncome',
  expenses: 'modelExpenses',
}

// Metadata changes are needed to learn that the server confirmed what the cache already showed
// (e.g. an empty collection). They are otherwise noise: only a change of data or of `settled`
// is forwarded, so a metadata-only event never recomputes the annual plan.
const LISTEN_OPTIONS = { includeMetadataChanges: true }

/**
 * Subscribes to one Financial Model section: its config document and its whole source collection.
 * `settled` is false for an empty snapshot served only from the local cache, which cannot yet
 * distinguish "no documents" from "not downloaded"; callers must not treat it as loaded. A
 * non-empty cache is accepted as settled so the model keeps working offline; the server snapshot
 * that follows corrects it through ordinary document changes.
 */
export function subscribeModelSection(workspaceId, section, { onConfig, onItems, onError }) {
  const collectionName = COLLECTIONS[section]
  if (!collectionName) throw new Error('A valid model section is required')
  const configGate = changeGate()
  const itemsGate = changeGate()
  let configKey = null
  const stops = [
    onSnapshot(
      modelConfigRef(workspaceId, section),
      LISTEN_OPTIONS,
      (snapshot) => {
        const settled = snapshot.exists() || !snapshot.metadata.fromCache
        const data = snapshot.exists() ? snapshot.data() : null
        const key = JSON.stringify(data)
        const changed = key !== configKey
        configKey = key
        if (configGate(settled, changed)) return
        onConfig(data ?? defaultModelConfig(section), settled)
      },
      onError,
    ),
    onSnapshot(
      collection(db, 'workspaces', workspaceId, collectionName),
      LISTEN_OPTIONS,
      (snapshot) => {
        const settled = !snapshot.empty || !snapshot.metadata.fromCache
        if (itemsGate(settled, snapshot.docChanges().length > 0)) return
        onItems(
          snapshot.docs.map((document) => ({ id: document.id, ...document.data() })),
          settled,
        )
      },
      onError,
    ),
  ]
  return () => stops.forEach((stop) => stop())
}

/** Returns a gate that is true for an event changing neither `settled` nor the data. */
function changeGate() {
  let started = false
  let settled = null
  return (nextSettled, dataChanged) => {
    const skip = started && nextSettled === settled && !dataChanged
    started = true
    settled = nextSettled
    return skip
  }
}
