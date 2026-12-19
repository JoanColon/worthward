/** Minimal in-memory Firestore for services: documents by path and atomic transactions. */
export function createMemoryFirestore({ failOn = null } = {}) {
  const store = new Map()
  let nextId = 0

  const snapshot = (path) => ({
    id: path.split('/').at(-1),
    ref: documentReference(path),
    exists: store.has(path),
    data: () => store.get(path),
  })
  const querySnapshot = (path, filters) => {
    const docs = [...store.keys()]
      .filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
      .map(snapshot)
      .filter((document) => filters.every(([field, value]) => document.data()[field] === value))
    return { docs, size: docs.length }
  }
  const documentReference = (path) => ({
    id: path.split('/').at(-1),
    path,
    collection: (name) => collectionReference(`${path}/${name}`),
  })
  const collectionReference = (path, filters = []) => ({
    queryPath: path,
    filters,
    doc: (id) => documentReference(`${path}/${id ?? `id-${String(++nextId).padStart(3, '0')}`}`),
    where: (field, _operator, value) => collectionReference(path, [...filters, [field, value]]),
    count: () => ({ countPath: path }),
  })

  const firestore = {
    collection: (name) => collectionReference(name),
    async runTransaction(callback) {
      const writes = []
      const stage = (reference, data) => {
        if (failOn && reference.path.includes(failOn)) throw new Error('write failed')
        writes.push([reference.path, data])
      }
      const result = await callback({
        async get(target) {
          if (target.countPath) {
            const { size } = querySnapshot(target.countPath, [])
            return { data: () => ({ count: size }) }
          }
          return target.queryPath
            ? querySnapshot(target.queryPath, target.filters)
            : snapshot(target.path)
        },
        create: stage,
        set: stage,
        update: (reference, data) => stage(reference, { ...store.get(reference.path), ...data }),
        delete: (reference) => stage(reference, null),
      })
      for (const [path, data] of writes) {
        if (data === null) store.delete(path)
        else store.set(path, data)
      }
      return result
    },
  }
  return {
    firestore,
    paths: () => [...store.keys()],
    data: (path) => store.get(path),
    collection: (path) =>
      querySnapshot(path, []).docs.map((document) => ({ id: document.id, ...document.data() })),
  }
}
