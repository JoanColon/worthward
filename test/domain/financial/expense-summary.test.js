import { describe, expect, it } from 'vitest'
import {
  decisionSources,
  pruneDraft,
  summarizeExpenseItems,
  toggleDraftSource,
  toggleExpenseSource,
  zeroConfirmationItems,
} from '../../../src/domain/financial/expense-summary'

describe('Monthly Summary source selection', () => {
  it('maps each decision to its selected sources', () => {
    expect(decisionSources('model')).toEqual({ planned: true, tracked: false })
    expect(decisionSources('tracked')).toEqual({ planned: false, tracked: true })
    expect(decisionSources('combined')).toEqual({ planned: true, tracked: true })
  })

  it.each([
    ['model', 'tracked', 'combined'],
    ['tracked', 'planned', 'combined'],
    ['combined', 'planned', 'tracked'],
    ['combined', 'tracked', 'model'],
  ])('%s + toggling %s gives %s', (decision, source, expected) => {
    expect(toggleExpenseSource(decision, source)).toBe(expected)
  })

  it('never deselects the only active source', () => {
    expect(toggleExpenseSource('model', 'planned')).toBe('model')
    expect(toggleExpenseSource('tracked', 'tracked')).toBe('tracked')
  })
})

describe('Monthly Summary local draft', () => {
  const item = (id, decision, savedDecision = null, entryCount = 1) => ({
    id,
    decision,
    savedDecision,
    entryCount,
  })

  it('keeps the draft unchanged when the only active source is toggled', () => {
    const draft = {}
    expect(toggleDraftSource(draft, item('a', 'model'), 'planned')).toBe(draft)
  })

  it('stores only decisions that differ from the persisted one', () => {
    let draft = toggleDraftSource({}, item('a', 'model'), 'tracked')
    expect(draft).toEqual({ a: 'combined' })
    // The view now shows the drafted decision; going back to the saved one drops the entry.
    draft = toggleDraftSource(draft, item('a', 'combined'), 'tracked')
    expect(draft).toEqual({})
  })

  it('toggles repeatedly without leaving stale entries', () => {
    let current = 'model'
    let draft = {}
    for (const source of ['tracked', 'planned', 'planned', 'tracked']) {
      draft = toggleDraftSource(draft, item('a', current), source)
      current = draft.a || 'model'
    }
    expect(current).toBe('model')
    expect(draft).toEqual({})
  })

  it('prunes entries that match the persisted state or whose item disappeared', () => {
    const items = [item('a', 'combined', 'combined'), item('b', 'model', 'tracked')]
    expect(pruneDraft({ a: 'combined', b: 'model', gone: 'tracked' }, items)).toEqual({
      b: 'model',
    })
  })

  it('asks for zero confirmation only for tracked drafts without records', () => {
    const items = [
      item('a', 'tracked', null, 0),
      item('b', 'tracked', null, 2),
      item('c', 'combined', null, 0),
    ]
    const draft = { a: 'tracked', b: 'tracked', c: 'combined' }
    expect(zeroConfirmationItems(draft, items).map(({ id }) => id)).toEqual(['a'])
  })

  it('does not confirm zero for add both without records', () => {
    expect(zeroConfirmationItems({ a: 'combined' }, [item('a', 'combined', null, 0)])).toEqual([])
  })
})

describe('Monthly Summary group totals', () => {
  const item = (decision, estimated, recorded) => ({ decision, estimated, recorded })

  it('keeps absence of records distinct from a tracked zero', () => {
    expect(summarizeExpenseItems([item('model', 100, null), item('model', 50, null)])).toEqual({
      planned: 150,
      tracked: null,
      decision: 'model',
    })
    expect(summarizeExpenseItems([item('tracked', 100, 0)]).tracked).toBe(0)
  })

  it('sums only observed items and reports mixed sources', () => {
    expect(
      summarizeExpenseItems([item('tracked', 100.1, 40.2), item('combined', 50.2, null)]),
    ).toEqual({ planned: 150.3, tracked: 40.2, decision: 'mixed' })
  })

  it('does not confuse add both with mixed sources', () => {
    expect(summarizeExpenseItems([item('combined', 1, 1), item('combined', 2, 2)]).decision).toBe(
      'combined',
    )
  })

  it('aggregates a category once from the items of all its subcategories', () => {
    const subcategories = [
      [item('model', 100, null), item('tracked', 60, 50)],
      [item('combined', 40, 40)],
    ]
    const category = summarizeExpenseItems(subcategories.flat())
    expect(category.planned).toBe(
      subcategories.reduce((sum, items) => sum + summarizeExpenseItems(items).planned, 0),
    )
    expect(category).toEqual({ planned: 200, tracked: 90, decision: 'mixed' })
  })

  it('reflects a changed decision in the group source without altering amounts', () => {
    const before = [item('model', 100, 80), item('model', 50, 20)]
    const after = [{ ...before[0], decision: 'tracked' }, before[1]]
    expect(summarizeExpenseItems(before).decision).toBe('model')
    expect(summarizeExpenseItems(after)).toEqual({ planned: 150, tracked: 100, decision: 'mixed' })
  })
})
