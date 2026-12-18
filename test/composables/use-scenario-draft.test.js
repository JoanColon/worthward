import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useScenarioDraft } from '../../src/composables/useScenarioDraft.js'
import * as edit from '../../src/domain/financial/strategy-settings.js'
import {
  defaultStrategyScenario,
  normalizeStrategyScenario,
} from '../../functions/shared/plan/what-if.js'

function setup(save = vi.fn().mockResolvedValue(true)) {
  const persisted = ref(normalizeStrategyScenario({ ...defaultStrategyScenario, id: 'base' }))
  const draft = useScenarioDraft({
    source: () => persisted.value,
    normalize: normalizeStrategyScenario,
    save,
  })
  return { persisted, draft, save }
}

// One edit per Settings tab: Allocation, Financial parameters and Debt payments.
function editEverything(draft) {
  draft.apply({ allocation: edit.setAllocation(draft.scenario.value.allocation, 'cash', 40) })
  draft.apply({ inflationAnnualPercent: 3.5 })
  draft.apply({ cashAnnualReturnPercent: 2.2 })
  draft.apply({ freedDebtPayments: 'save' })
}

describe('useScenarioDraft', () => {
  it('edits the draft without touching the persisted scenario or saving', () => {
    const { persisted, draft, save } = setup()
    const before = JSON.stringify(persisted.value)
    draft.begin()
    editEverything(draft)
    expect(draft.scenario.value.allocation.cash).toBe(40)
    expect(draft.scenario.value.inflationAnnualPercent).toBe(3.5)
    expect(JSON.stringify(persisted.value)).toBe(before)
    expect(save).not.toHaveBeenCalled()
  })

  it('discards every edit on cancel, close or any other dismissal', () => {
    const { persisted, draft, save } = setup()
    draft.begin()
    editEverything(draft)
    draft.discard()
    expect(draft.isOpen.value).toBe(false)
    expect(draft.scenario.value).toEqual(persisted.value)
    draft.begin()
    expect(draft.scenario.value).toEqual(persisted.value)
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the changes of all tabs together as one normalised scenario', async () => {
    const { persisted, draft, save } = setup()
    draft.begin()
    editEverything(draft)
    expect(await draft.commit()).toBe(true)
    expect(save).toHaveBeenCalledTimes(1)
    const saved = save.mock.calls[0][0]
    expect(saved.allocation.cash).toBe(40)
    expect(saved.inflationAnnualPercent).toBe(3.5)
    expect(saved.cashAnnualReturnPercent).toBe(2.2)
    expect(saved.freedDebtPayments).toBe('save')
    expect(saved.id).toBe(persisted.value.id)
    expect(draft.isOpen.value).toBe(false)
  })

  it('produces the same scenario as applying the same changes directly', async () => {
    const { persisted, draft, save } = setup()
    draft.begin()
    editEverything(draft)
    await draft.commit()
    const direct = normalizeStrategyScenario({
      ...persisted.value,
      allocation: edit.setAllocation(persisted.value.allocation, 'cash', 40),
      inflationAnnualPercent: 3.5,
      cashAnnualReturnPercent: 2.2,
      freedDebtPayments: 'save',
    })
    expect(save.mock.calls[0][0]).toEqual(direct)
  })

  it('only accepts the two modes for the installments of repaid debts', () => {
    const { draft } = setup()
    draft.begin()
    expect(draft.scenario.value.freedDebtPayments).toBe('spend')
    draft.apply({ freedDebtPayments: 'save' })
    expect(draft.scenario.value.freedDebtPayments).toBe('save')
    draft.apply({ freedDebtPayments: 'invalid' })
    expect(draft.scenario.value.freedDebtPayments).toBe('spend')
  })

  it('keeps the draft when saving fails so no edit is lost, and allows retrying', async () => {
    const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const { draft } = setup(save)
    draft.begin()
    editEverything(draft)
    expect(await draft.commit()).toBe(false)
    expect(draft.isOpen.value).toBe(true)
    expect(draft.scenario.value.allocation.cash).toBe(40)
    expect(draft.saving.value).toBe(false)
    expect(await draft.commit()).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('keeps the draft when the save call throws', async () => {
    const { draft } = setup(vi.fn().mockRejectedValue(new Error('offline')))
    draft.begin()
    draft.apply({ inflationAnnualPercent: 4 })
    await expect(draft.commit()).rejects.toThrow('offline')
    expect(draft.isOpen.value).toBe(true)
    expect(draft.saving.value).toBe(false)
  })

  it('ignores a second save while one is in flight', async () => {
    let resolve
    const save = vi.fn(() => new Promise((done) => (resolve = done)))
    const { draft } = setup(save)
    draft.begin()
    draft.apply({ inflationAnnualPercent: 4 })
    const first = draft.commit()
    expect(await draft.commit()).toBe(false)
    resolve(true)
    expect(await first).toBe(true)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('removes the Cash return override to fall back to the suggested value', () => {
    const { draft } = setup()
    draft.begin()
    draft.apply({ cashAnnualReturnPercent: 2.2 })
    expect(Object.hasOwn(draft.scenario.value, 'cashAnnualReturnPercent')).toBe(true)
    draft.omit('cashAnnualReturnPercent')
    expect(Object.hasOwn(draft.scenario.value, 'cashAnnualReturnPercent')).toBe(false)
  })

  it('saves an edited volatility, including zero, and discards it on cancel', async () => {
    const { persisted, draft, save } = setup()
    const edited = { ...persisted.value.investmentVolatilities, stockMarket: 0 }
    draft.begin()
    draft.apply({ investmentVolatilities: edited })
    draft.discard()
    expect(draft.scenario.value.investmentVolatilities.stockMarket).toBe(18)
    expect(save).not.toHaveBeenCalled()

    draft.begin()
    draft.apply({ investmentVolatilities: edited })
    expect(persisted.value.investmentVolatilities.stockMarket).toBe(18)
    expect(await draft.commit()).toBe(true)
    expect(save.mock.calls[0][0].investmentVolatilities).toEqual(edited)
  })

  it('preserves volatilities when a scenario is copied and restores defaults on reset', () => {
    const source = normalizeStrategyScenario({
      id: 'base',
      name: 'Base',
      investmentVolatilities: { stockMarket: 25, crypto: 90 },
    })
    // Same expressions as addScenario and resetScenario in WhatIfStrategyPage.
    const copy = normalizeStrategyScenario({ ...source, id: 'copy', name: 'Copy' })
    expect(copy.investmentVolatilities).toEqual(source.investmentVolatilities)
    const reset = normalizeStrategyScenario({
      ...defaultStrategyScenario,
      id: source.id,
      name: source.name,
    })
    expect(reset.investmentVolatilities).toMatchObject({ stockMarket: 18, crypto: 60 })
  })

  it('does nothing without an open draft', async () => {
    const { persisted, draft, save } = setup()
    draft.apply({ inflationAnnualPercent: 9 })
    expect(await draft.commit()).toBe(false)
    expect(draft.scenario.value).toEqual(persisted.value)
    expect(save).not.toHaveBeenCalled()
  })
})
