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
    call.mockResolvedValue({ data: { month } })
    getDoc.mockResolvedValue({ exists: () => true, data: () => month })
  })

  it('sends a calendar date and uses the committed response without a second read', async () => {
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
    expect(getDoc).not.toHaveBeenCalled()
  })

  it('sends item decisions without subcategory state', async () => {
    const expected = { items: [], entries: [], reconciliation: {} }
    await saveTrackingReconciliations(
      'workspace-a',
      '2026-10',
      {
        'car-1': 'tracked',
        'car-2': 'model',
      },
      expected,
    )
    expect(call).toHaveBeenCalledWith({
      workspaceId: 'workspace-a',
      period: '2026-10',
      operation: 'setReconciliation',
      decisions: { 'car-1': 'tracked', 'car-2': 'model' },
      expected,
      confirmedZeroItemIds: [],
    })
  })

  it('hydrates committed ISO dates without risking a failed read after a successful write', async () => {
    getDoc.mockRejectedValue(new Error('Read unavailable'))
    call.mockResolvedValue({
      data: {
        month: {
          schemaVersion: 2,
          entries: [
            {
              id: 'entry',
              itemId: 'car-1',
              amount: 25,
              ownership,
              date: '2026-10-10T12:00:00.000Z',
            },
          ],
          reconciliation: {
            'car-1': {
              decision: 'tracked',
              status: 'pending',
              reviewedAt: '2026-10-09T12:00:00.000Z',
              reviewedBy: 'member-a',
            },
          },
        },
      },
    })
    const result = await saveTrackingReconciliations(
      'workspace-a',
      '2026-10',
      {
        'car-1': 'tracked',
      },
      { items: [], entries: [], reconciliation: {} },
    )
    expect(result.entries[0].date.toDate().toISOString()).toBe('2026-10-10T12:00:00.000Z')
    expect(result.reconciliation['car-1'].reviewedAt.toDate().toISOString()).toBe(
      '2026-10-09T12:00:00.000Z',
    )
    expect(getDoc).not.toHaveBeenCalled()
  })

  it('rejects demo mutations before calling the backend', async () => {
    await expect(
      saveTrackingReconciliations('worthward_demo', '2026-10', { 'car-1': 'tracked' }, {}),
    ).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
  })

  it('requires a preview and forwards explicit zero acknowledgements', async () => {
    await expect(
      saveTrackingReconciliations('workspace-a', '2026-10', { 'car-1': 'tracked' }),
    ).rejects.toThrow('preview')
    expect(call).not.toHaveBeenCalled()
    await saveTrackingReconciliations('workspace-a', '2026-10', { 'car-1': 'tracked' }, {}, [
      'car-1',
    ])
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({ expected: {}, confirmedZeroItemIds: ['car-1'] }),
    )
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
