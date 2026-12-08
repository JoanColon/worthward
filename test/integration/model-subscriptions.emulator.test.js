import { afterEach, describe, expect, it, vi } from 'vitest'
import { deleteApp, initializeApp } from 'firebase/app'
import {
  connectFirestoreEmulator,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  initializeFirestore,
  memoryLocalCache,
  memoryLruGarbageCollector,
  setDoc,
} from 'firebase/firestore'

// The real client SDK against the Firestore emulator: what its listeners actually deliver when the
// cache and the server disagree. Skipped unless FIRESTORE_EMULATOR_HOST is set (docs/TESTING.md).
const holder = vi.hoisted(() => ({ db: null }))
vi.mock('@/firebase/firebase', () => ({
  get db() {
    return holder.db
  },
}))

import { subscribeModelSection } from '@/services/firebase/model-subscriptions.service'

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const projectId = process.env.GCLOUD_PROJECT || 'worthward-rules-test'
const apps = []
let run = 0

function connect() {
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST.split(':')
  const app = initializeApp({ projectId }, `model-subscriptions-${run++}`)
  apps.push(app)
  // LRU keeps the cache between listeners, like the persistent cache of the Android app.
  const db = initializeFirestore(app, {
    localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }),
  })
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: 'owner' })
  return db
}

function listen(workspaceId) {
  const onConfig = vi.fn()
  const onItems = vi.fn()
  const stop = subscribeModelSection(workspaceId, 'liabilities', {
    onConfig,
    onItems,
    onError: vi.fn(),
  })
  return { onConfig, onItems, stop }
}

const summary = (call) => [call[0].map(({ id }) => id), call[1]]
const quiet = (ms = 800) => new Promise((resolve) => setTimeout(resolve, ms))

describe.skipIf(!hasEmulator)('model subscriptions with the real Firestore SDK', () => {
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => deleteApp(app)))
  })

  it('settles an empty section when the server confirms what the empty cache showed', async () => {
    holder.db = connect()
    const workspaceId = `empty-${run}`
    await disableNetwork(holder.db)
    const { onConfig, onItems, stop } = listen(workspaceId)

    await vi.waitFor(() => expect(onItems).toHaveBeenCalledTimes(1))
    expect(onItems.mock.calls.map(summary)).toEqual([[[], false]])
    expect(onConfig.mock.calls.map(([, settled]) => settled)).toEqual([false])

    await enableNetwork(holder.db)
    await vi.waitFor(() => expect(onItems).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(onConfig).toHaveBeenCalledTimes(2))
    expect(onItems.mock.calls.map(summary)).toEqual([
      [[], false],
      [[], true],
    ])
    expect(onConfig.mock.calls.map(([, settled]) => settled)).toEqual([false, true])
    // Nothing else is delivered afterwards: metadata-only events are not forwarded.
    await quiet()
    expect(onItems).toHaveBeenCalledTimes(2)
    expect(onConfig).toHaveBeenCalledTimes(2)
    stop()
  })

  it('settles an empty section when it is listened to again with a warm cache', async () => {
    holder.db = connect()
    const workspaceId = `warm-${run}`
    const first = listen(workspaceId)
    await vi.waitFor(() => expect(first.onItems.mock.calls.at(-1)?.[1]).toBe(true))
    first.stop()

    const second = listen(workspaceId)
    await vi.waitFor(() => expect(second.onItems).toHaveBeenCalled())
    await vi.waitFor(() => expect(second.onItems.mock.calls.at(-1)[1]).toBe(true))
    await vi.waitFor(() => expect(second.onConfig.mock.calls.at(-1)[1]).toBe(true))
    second.stop()
  })

  it('accepts a partial cache and then receives every document', async () => {
    const workspaceId = `partial-${run}`
    const seeding = connect()
    for (const id of ['a', 'b', 'c']) {
      await setDoc(doc(seeding, 'workspaces', workspaceId, 'modelLiabilities', id), {
        categoryId: 'loan',
      })
    }
    holder.db = connect()
    // Only one of the three documents has ever reached this client's cache.
    await getDoc(doc(holder.db, 'workspaces', workspaceId, 'modelLiabilities', 'a'))
    await disableNetwork(holder.db)
    const { onItems, stop } = listen(workspaceId)

    await vi.waitFor(() => expect(onItems).toHaveBeenCalledTimes(1))
    expect(onItems.mock.calls.map(summary)).toEqual([[['a'], true]])

    await enableNetwork(holder.db)
    await vi.waitFor(() => expect(onItems).toHaveBeenCalledTimes(2))
    expect(onItems.mock.calls.map(summary).at(-1)).toEqual([['a', 'b', 'c'], true])
    await quiet()
    expect(onItems).toHaveBeenCalledTimes(2)
    stop()
  })
})
