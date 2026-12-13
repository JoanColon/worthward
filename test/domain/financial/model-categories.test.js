import { describe, expect, it } from 'vitest'
import {
  buildModelCategories,
  canonicalCategories,
  financialModuleSetupStatus,
} from '../../../src/domain/financial/model-categories'

describe('model category construction', () => {
  it('records only whether each category is enabled', () => {
    expect(buildModelCategories(['one', 'two'], ['two'])).toEqual({
      one: { enabled: false },
      two: { enabled: true },
    })
  })

  it('drops everything but the enabled flag from persisted categories', () => {
    expect(
      canonicalCategories({
        one: { enabled: true, manualValue: 75, ownership: { mode: 'equal' }, itemCount: 1 },
      }),
    ).toEqual({ one: { enabled: true } })
  })

  it('distinguishes incomplete financial setup without adding persisted state', () => {
    expect(
      financialModuleSetupStatus({
        setupCompleted: false,
        enabledCategories: [],
        total: 0,
      }),
    ).toBe('not-configured')
    expect(
      financialModuleSetupStatus({
        setupCompleted: true,
        enabledCategories: [],
        total: 0,
      }),
    ).toBe('not-applicable')
    expect(
      financialModuleSetupStatus({
        setupCompleted: true,
        enabledCategories: ['cash'],
        total: 0,
      }),
    ).toBe('empty')
    expect(
      financialModuleSetupStatus({
        setupCompleted: true,
        enabledCategories: ['cash'],
        total: 1,
      }),
    ).toBe('ready')
    expect(
      financialModuleSetupStatus({
        setupCompleted: true,
        enabledCategories: ['cash'],
        total: 0,
        hasInformation: true,
      }),
    ).toBe('ready')
  })
})
