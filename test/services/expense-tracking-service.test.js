import { beforeEach, describe, expect, it, vi } from 'vitest'

const { call, getDoc, getDocs, setDoc } = vi.hoisted(() => ({
  call: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
}))
vi.mock('firebase/functions', () => ({ httpsCallable: () => call }))
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal()),
  collection: (...parts) => ({ path: parts.slice(1).join('/') }),
  doc: (...parts) => ({ id: 'generated', path: parts.slice(1).join('/') }),
  getDoc,
  getDocs,
  setDoc,
}))
vi.mock('@/firebase/firebase', () => ({ db: {}, functions: {} }))
vi.mock('@/services/firebase/current-user', () => ({ currentUserId: () => 'member-a' }))
vi.mock('@/services/firebase/model-config.service', () => ({
  getModelConfig: vi.fn(),
  modelConfigRef: vi.fn(),
}))

import {
  createTrackedExpense,
  saveTrackingReconciliations,
} from '../../src/services/firebase/expense-tracking.service.js'

const ownership = { mode: 'single', shares: [{ memberId: 'member-a', percentage: 100 }] }
const month = { schemaVersion: 2, entries: [], reconciliation: {} }

describe('expense tracking callable client', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    call.mockResolvedValue({ data: {} })
    getDoc.mockResolvedValue({ exists: () => true, data: () => month })
  })

  it('sends a calendar date across the callable boundary and reloads canonical timestamps', async () => {
    const result = await createTrackedExpense(
      'workspace-a',
      '2026-10',
      'fuel_charging',
      {
        itemId: 'car-1',
        amount: 135,
        date: '2026-10-10',
        notes: 'Fuel',
        ownership,
      },
      ['member-a'],
      [{ id: 'car-1', subcategoryId: 'fuel_charging' }],
    )
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'workspace-a',
        operation: 'createEntry',
        period: '2026-10',
        entry: expect.objectContaining({ itemId: 'car-1', amount: 135, date: '2026-10-10' }),
      }),
    )
    expect(result).toEqual(month)
    expect(setDoc).not.toHaveBeenCalled()
  })

  it('sends item decisions without subcategory state', async () => {
    await saveTrackingReconciliations('workspace-a', '2026-10', {
      'car-1': 'tracked',
      'car-2': 'model',
    })
    expect(call).toHaveBeenCalledWith({
      workspaceId: 'workspace-a',
      period: '2026-10',
      operation: 'setReconciliation',
      decisions: { 'car-1': 'tracked', 'car-2': 'model' },
    })
  })

  it('rejects demo mutations before calling the backend', async () => {
    await expect(
      saveTrackingReconciliations('worthward_demo', '2026-10', { 'car-1': 'tracked' }),
    ).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
  })

  it.each(['2026-02-30', '2026-03-01'])(
    'rejects an invalid or out-of-period calendar date: %s',
    async (date) => {
      await expect(
        createTrackedExpense(
          'workspace-a',
          '2026-02',
          'fuel_charging',
          {
            itemId: 'car-1',
            amount: 135,
            date,
            ownership,
          },
          ['member-a'],
          [{ id: 'car-1', subcategoryId: 'fuel_charging' }],
        ),
      ).rejects.toThrow('date')
      expect(call).not.toHaveBeenCalled()
    },
  )
})
