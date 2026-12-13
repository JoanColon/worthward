import { ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'

vi.mock('quasar', () => ({ useQuasar: () => ({ notify: vi.fn() }) }))

import { usePositionEstimate } from '../../src/composables/usePositionEstimate'

function estimate(section, items) {
  const editItem = vi.fn().mockResolvedValue(undefined)
  const composable = usePositionEstimate({
    section,
    itemsForCategory: () => items,
    editItem,
    memberIds: ref(['member-a']),
    selectedMemberId: ref('all'),
    readOnly: ref(false),
    errorMessage: () => 'error',
  })
  return { composable, editItem }
}

describe('usePositionEstimate', () => {
  it.each([
    ['assets', 'currentValue'],
    ['liabilities', 'balance'],
  ])('updates the %s Simple total with the entered amount', async (section, field) => {
    const item = { id: 'item', entryMode: 'simple', [field]: 0 }
    const { composable, editItem } = estimate(section, [item])
    await composable.saveValue('cash', 1500)
    expect(editItem).toHaveBeenCalledWith('item', { ...item, [field]: 1500 })
  })

  it('does not edit a category that is broken down', async () => {
    const items = [
      { id: 'a', entryMode: 'detailed', currentValue: 10 },
      { id: 'b', entryMode: 'detailed', currentValue: 20 },
    ]
    const { composable, editItem } = estimate('assets', items)
    expect(composable.canEdit('cash')).toBe(false)
    await composable.saveValue('cash', 5)
    expect(editItem).not.toHaveBeenCalled()
  })
})
