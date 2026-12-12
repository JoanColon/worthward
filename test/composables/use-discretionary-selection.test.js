import { describe, expect, it } from 'vitest'
import { useDiscretionarySelection } from '../../src/composables/useDiscretionarySelection.js'

const entries = [
  { id: 'a', categoryId: 'food', rawAnnual: 1200, annual: 1200, monthly: 100 },
  { id: 'b', categoryId: 'food', rawAnnual: 600, annual: 600, monthly: 50 },
  { id: 'c', categoryId: 'leisure', rawAnnual: 360, annual: 360, monthly: 30 },
]

describe('useDiscretionarySelection', () => {
  it('selects, multi-selects and deselects expenses updating the potential savings', () => {
    const selection = useDiscretionarySelection({ entries: () => entries })
    selection.begin([])
    selection.toggle('a', true)
    expect(selection.totalMonthly.value).toBe(100)
    selection.toggle('c', true)
    expect(selection.totalMonthly.value).toBe(130)
    selection.toggle('a', false)
    expect(selection.ids.value).toEqual(['c'])
    expect(selection.totalMonthly.value).toBe(30)
  })

  it('handles category groups, select all and clear all', () => {
    const selection = useDiscretionarySelection({ entries: () => entries })
    selection.begin([])
    selection.toggle('a', true)
    expect(selection.stateOf(['a', 'b'])).toBe(null)
    selection.toggleMany(['a', 'b'])
    expect(selection.stateOf(['a', 'b'])).toBe(true)
    selection.toggleMany(['a', 'b'])
    expect(selection.stateOf(['a', 'b'])).toBe(false)
    selection.selectAll()
    expect(selection.totalMonthly.value).toBe(180)
    selection.clearAll()
    expect(selection.ids.value).toEqual([])
  })

  it('discards edits on Cancel: reopening shows the saved selection again', () => {
    const saved = ['b']
    const selection = useDiscretionarySelection({ entries: () => entries })
    selection.begin(saved)
    selection.toggle('a', true)
    selection.clearAll()
    selection.begin(saved) // dialog reopened after Cancel or close
    expect(selection.ids.value).toEqual(['b'])
    expect(saved).toEqual(['b'])
  })

  it('shows the applied selection when reopened and drops expenses that left the model', () => {
    let current = entries
    const selection = useDiscretionarySelection({ entries: () => current })
    selection.begin(['a', 'c'])
    const applied = selection.ids.value
    current = entries.filter(({ id }) => id !== 'c') // reclassified as essential
    selection.begin(applied)
    expect(selection.ids.value).toEqual(['a'])
    expect(selection.totalMonthly.value).toBe(100)
  })

  it('follows later changes of the model amounts', () => {
    let current = entries
    const selection = useDiscretionarySelection({ entries: () => current })
    selection.begin(['a'])
    current = entries.map((entry) =>
      entry.id === 'a' ? { ...entry, rawAnnual: 2400, annual: 2400, monthly: 200 } : entry,
    )
    expect(selection.totalMonthly.value).toBe(200)
  })
})
