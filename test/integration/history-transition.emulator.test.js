import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initializeApp } from '../../functions/node_modules/firebase-admin/lib/esm/app/index.js'
import {
  FieldValue,
  getFirestore,
  Timestamp,
} from '../../functions/node_modules/firebase-admin/lib/esm/firestore/index.js'
import {
  applyTransition,
  deleteInTransaction,
  inspectTransition,
  readBackup,
  restoreTransition,
} from '../../functions/scripts/lib/history-transition.mjs'

// Real Admin SDK transactions against the Firestore emulator (see docs/TESTING.md). Skipped
// unless FIRESTORE_EMULATOR_HOST is set.
const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST)
const workspaceId = 'workspace-transition'
const year = 2026
const target = { workspaceId, year }
const itemPath = (id) =>
  `months.0${id}.expenses.categories.food.subcategories.groceries.items.i${id}`

const month = (id, extra = {}) => ({
  assets: { categories: { cash: { total: Number(id) * 10, memberValues: { a: Number(id) } } } },
  liabilities: { categories: {} },
  income: { categories: {} },
  expenses: {
    categories: {
      food: {
        subcategories: {
          groceries: {
            items: { [`i${Number(id)}`]: { source: 'model', actual: null, effective: 100 } },
          },
        },
      },
    },
  },
  ...extra,
})
const closed = (id, asOf) =>
  month(id, {
    positionStatus: 'closed',
    positionAsOf: asOf,
    positionCalculatedAt: Timestamp.fromDate(new Date('2026-12-01T00:05:00Z')),
  })

function financialYearData() {
  const months = {}
  for (let id = 1; id <= 9; id += 1) months[String(id).padStart(2, '0')] = month(String(id))
  months['10'] = closed('10', '2026-10-31')
  months['11'] = closed('11', '2026-11-30')
  months['12'] = month('12', { positionStatus: 'current', positionAsOf: '2026-12-07' })
  return {
    schemaVersion: 2,
    year,
    status: 'active',
    generatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    projectionState: { assetsInitializedMonth: '10', liabilitiesInitializedMonth: '10' },
    months,
  }
}

describe.skipIf(!hasEmulator)('financial history transition against the Firestore emulator', () => {
  let firestore
  let directory
  const yearRef = () => firestore.doc(`workspaces/${workspaceId}/financialYears/${year}`)
  const assetRef = () => firestore.doc(`workspaces/${workspaceId}/modelAssets/portfolio`)
  const plain = async (reference) => (await reference.get()).data()

  beforeAll(() => {
    firestore = getFirestore(initializeApp({ projectId: 'worthward-transition-test' }))
  })

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'worthward-transition-'))
    await firestore.recursiveDelete(firestore.doc(`workspaces/${workspaceId}`))
    await firestore.doc(`workspaces/${workspaceId}`).set({ memberIds: ['uid-a'] })
    await yearRef().set(financialYearData())
    await assetRef().set({
      categoryId: 'investment',
      detail: {
        portfolio: {
          sync: {
            lastSyncedAt: Timestamp.fromDate(new Date('2026-12-07T10:00:00Z')),
            financialProjectionDirty: false,
            pendingSections: [],
          },
        },
      },
    })
    await firestore.doc(`workspaces/${workspaceId}/modelAssets/plain`).set({ categoryId: 'cash' })
  })

  it('plans the exact deletion set without writing anything', async () => {
    const before = await plain(yearRef())
    const plan = await inspectTransition(firestore, target)

    expect(plan.ok).toBe(true)
    expect(plan.counts).toEqual({
      legacyMonths: 9,
      projectionState: 1,
      portfolioFlags: 2,
      preservedMonths: 3,
    })
    expect(plan.documents.map(({ deletions }) => deletions.length)).toEqual([10, 2])
    expect(await plain(yearRef())).toEqual(before)
  })

  it('backs up, deletes only the authorized data and preserves everything else', async () => {
    const before = await plain(yearRef())
    const result = await applyTransition(firestore, {
      ...target,
      backupFile: join(directory, 'backup.json'),
    })

    expect(result.status).toBe('applied')
    expect(result.postValidation).toEqual({ ok: true, problems: [] })
    const after = await plain(yearRef())
    expect(Object.keys(after.months)).toEqual(['10', '11', '12'])
    expect(after.projectionState).toBeUndefined()
    for (const id of ['10', '11', '12']) expect(after.months[id]).toEqual(before.months[id])
    expect(after.generatedAt).toEqual(before.generatedAt)
    expect(after.schemaVersion).toBe(2)
    const sync = (await plain(assetRef())).detail.portfolio.sync
    expect(sync.financialProjectionDirty).toBeUndefined()
    expect(sync.pendingSections).toBeUndefined()
    expect(sync.lastSyncedAt).toBeInstanceOf(Timestamp)
    expect(await plain(firestore.doc(`workspaces/${workspaceId}/modelAssets/plain`))).toEqual({
      categoryId: 'cash',
    })
  })

  it('writes a verifiable backup with updateTime and a hash per document', async () => {
    const file = join(directory, 'backup.json')
    await applyTransition(firestore, { ...target, backupFile: file })
    const backup = readBackup(file)

    expect(backup.documents).toHaveLength(2)
    for (const document of backup.documents) {
      expect(document.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(document.updateTime).toMatch(/^\d{4}-/)
    }
    const tampered = JSON.parse(readFileSync(file, 'utf8'))
    tampered.documents[0].data.months['05'].assets.categories.cash.total = 1
    writeFileSync(join(directory, 'tampered.json'), JSON.stringify(tampered))
    expect(() => readBackup(join(directory, 'tampered.json'))).toThrow(/hash/)
  })

  it('is idempotent: a second run changes nothing', async () => {
    await applyTransition(firestore, { ...target, backupFile: join(directory, 'one.json') })
    const first = (await yearRef().get()).updateTime
    const second = await applyTransition(firestore, {
      ...target,
      backupFile: join(directory, 'two.json'),
    })

    expect(second.status).toBe('noop')
    expect((await yearRef().get()).updateTime.isEqual(first)).toBe(true)
  })

  it.each([
    [
      'a reconciled legacy expense',
      () => yearRef().update({ [`${itemPath(3)}.actual`]: 50 }),
      'legacy-month-reconciled',
    ],
    [
      'an observed legacy month',
      () => yearRef().update({ 'months.04.positionStatus': 'closed' }),
      'legacy-month-observed',
    ],
    [
      'Tracker data in a legacy period',
      () => firestore.doc(`workspaces/${workspaceId}/expenseTracking/2026-05`).set({ entries: [] }),
      'legacy-month-tracking',
    ],
    ['an unexpected month', () => yearRef().update({ 'months.13': {} }), 'unexpected-month-key'],
    [
      'a missing preserved month',
      () => yearRef().update({ 'months.11': FieldValue.delete() }),
      'preserved-month-missing',
    ],
    [
      'another schema version',
      () => yearRef().update({ schemaVersion: 3 }),
      'schema-version-unexpected',
    ],
  ])('stops without writing when it finds %s', async (_name, mutate, code) => {
    await mutate()
    const before = await plain(yearRef())
    const result = await applyTransition(firestore, {
      ...target,
      backupFile: join(directory, 'blocked.json'),
    })

    expect(result.status).toBe('blocked')
    expect(result.blockers.map((blocker) => blocker.code)).toContain(code)
    expect(await plain(yearRef())).toEqual(before)
    expect(() => readBackup(join(directory, 'blocked.json'))).toThrow()
  })

  it('refuses to delete data that differs from what the backup holds', async () => {
    const file = join(directory, 'backup.json')
    await applyTransition(firestore, { ...target, backupFile: file })
    await restoreTransition(firestore, { backupFile: file, apply: true })
    const backup = readBackup(file)
    // A legitimate edit lands on a legacy month after the backup was taken.
    await yearRef().update({ 'months.02.assets.categories.cash.total': 999 })
    const result = await deleteInTransaction(firestore, backup.documents[0])

    expect(result).toEqual({
      path: backup.documents[0].path,
      status: 'conflict',
      reason: 'data-differs-from-backup',
    })
    expect((await plain(yearRef())).months['02'].assets.categories.cash.total).toBe(999)
  })

  it('restores selectively without overwriting legitimate later changes', async () => {
    const original = await plain(yearRef())
    const file = join(directory, 'backup.json')
    await applyTransition(firestore, { ...target, backupFile: file })
    // After the transition the open month changes legitimately and one legacy slot is reused.
    await yearRef().update({
      'months.12.positionAsOf': '2026-12-09',
      'months.03': { positionStatus: 'closed', note: 'written later' },
    })

    const dry = await restoreTransition(firestore, { backupFile: file })
    expect(dry.mode).toBe('dry-run')
    expect(dry.documents[0]).toMatchObject({ status: 'partial-conflict', conflicts: ['months.03'] })
    expect(Object.keys((await plain(yearRef())).months).sort()).toEqual(['03', '10', '11', '12'])

    const applied = await restoreTransition(firestore, { backupFile: file, apply: true })
    expect(applied.documents[0].restored).toBe(9)
    const restored = await plain(yearRef())
    expect(restored.months['03']).toEqual({ positionStatus: 'closed', note: 'written later' })
    expect(restored.months['12'].positionAsOf).toBe('2026-12-09')
    for (const id of ['01', '02', '04', '05', '06', '07', '08', '09']) {
      expect(restored.months[id]).toEqual(original.months[id])
    }
    expect(restored.projectionState).toEqual(original.projectionState)
    const sync = (await plain(assetRef())).detail.portfolio.sync
    expect(sync.financialProjectionDirty).toBe(false)
    expect(sync.pendingSections).toEqual([])

    const again = await restoreTransition(firestore, { backupFile: file, apply: true })
    expect(again.documents[0].restored).toBe(0)
  })

  it('runs end to end from the command line and refuses unsafe targets', async () => {
    const script = join(process.cwd(), 'functions/scripts/transition-financial-history.mjs')
    const env = { ...process.env }
    const run = (...args) =>
      JSON.parse(execFileSync('node', [script, ...args], { env, encoding: 'utf8' }))
    const base = ['--project', 'worthward-transition-test', '--workspace', workspaceId]

    const dry = run(...base)
    expect(dry).toMatchObject({ mode: 'emulator', dryRun: true, ok: true })
    expect(JSON.stringify(dry)).not.toContain(workspaceId)
    expect(Object.keys((await plain(yearRef())).months)).toHaveLength(12)

    const applied = run(...base, '--apply', '--backup-dir', directory)
    expect(applied.status).toBe('applied')
    expect(Object.keys((await plain(yearRef())).months)).toEqual(['10', '11', '12'])

    expect(() =>
      execFileSync('node', [script, ...base, '--apply', '--backup-dir', process.cwd()], {
        env,
        stdio: 'pipe',
      }),
    ).toThrow(/outside the repository/)
    expect(() =>
      execFileSync('node', [script, '--project', 'cost-of-life-f23b2', '--workspace', 'x'], {
        env,
        stdio: 'pipe',
      }),
    ).toThrow(/production project id against an emulator/)
  }, 60_000)
})
