import { describe, expect, it } from 'vitest'
import {
  effectiveModelDate,
  financialItemHasControllingModel,
  modelAutomationCutoffMillis,
  resolveModelManagement,
  canonicalModelValueSource,
  resolveModelValueSource,
} from '../../functions/shared/billing/model-management.js'

describe('model management', () => {
  const activeEntitlement = {
    tier: 'pro',
    expiresAt: '2026-12-01T00:00:00.000Z',
  }
  const freeEntitlement = {
    tier: 'free',
    expiresAt: null,
    lastProEndedAt: '2026-11-20T12:00:00.000Z',
  }

  it('rejects an unknown source instead of treating it as model-managed', () => {
    for (const hasModel of [true, false]) {
      expect(() => resolveModelValueSource({ hasModel, valueSource: 'auto' })).toThrow('value source')
      expect(() => resolveModelManagement({ hasModel, valueSource: '' })).toThrow('value source')
    }
  })

  it('pauses model control on loss of Pro, resumes on recovery, and never pauses manual control', () => {
    const lost = { tier: 'free', expiresAt: null, lastProEndedAt: '2026-11-20T12:00:00.000Z' }
    const manage = (valueSource, workspaceEntitlement) =>
      resolveModelManagement({ hasModel: true, valueSource, workspaceEntitlement, now: Date.parse('2026-11-25T00:00:00Z') })
    expect(manage('model', lost)).toBe('paused')
    expect(manage('model', { tier: 'pro', expiresAt: '2026-12-31T00:00:00.000Z' })).toBe('active')
    expect(manage('manual', lost)).toBe('manual')
    expect(manage('manual', { tier: 'pro', expiresAt: '2026-12-31T00:00:00.000Z' })).toBe('manual')
  })

  it('requires an explicit source on persisted controlling models and defaults only on creation', () => {
    expect(() => resolveModelValueSource({ hasModel: true })).toThrow('explicit value source')
    expect(() => resolveModelManagement({ hasModel: true })).toThrow('explicit value source')
    expect(resolveModelValueSource({ hasModel: true, valueSource: 'manual' })).toBe('manual')
    expect(resolveModelValueSource({ hasModel: false, valueSource: 'model' })).toBe('manual')
    expect(canonicalModelValueSource({ hasModel: true })).toBe('model')
    expect(canonicalModelValueSource({ hasModel: true, valueSource: 'manual' })).toBe('manual')
    expect(canonicalModelValueSource({ hasModel: false })).toBe('manual')
    expect(() => canonicalModelValueSource({ hasModel: true, valueSource: 'auto' })).toThrow('value source')
  })

  it('only treats value-controlling L3 details as controlling models', () => {
    expect(
      financialItemHasControllingModel('assets', {
        detail: { realEstate: { schemaVersion: 2 } },
      }),
    ).toBe(true)
    expect(
      financialItemHasControllingModel('assets', { detail: { cash: { schemaVersion: 1 } } }),
    ).toBe(false)
    expect(
      financialItemHasControllingModel('assets', {
        detail: { portfolio: { spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/a' } },
      }),
    ).toBe(true)
    expect(
      financialItemHasControllingModel('liabilities', {
        detail: { mortgage: { schemaVersion: 2 } },
      }),
    ).toBe(true)
  })

  it('derives manual, active, and paused without persisting paused', () => {
    expect(resolveModelManagement({ hasModel: false, workspaceEntitlement: activeEntitlement })).toBe(
      'manual',
    )
    expect(
      resolveModelManagement({
        hasModel: true,
        valueSource: 'manual',
        workspaceEntitlement: activeEntitlement,
      }),
    ).toBe('manual')
    expect(
      resolveModelManagement({ hasModel: true, valueSource: 'model', workspaceEntitlement: activeEntitlement, now: 0 }),
    ).toBe('active')
    expect(
      resolveModelManagement({ hasModel: true, valueSource: 'model', workspaceEntitlement: freeEntitlement }),
    ).toBe('paused')
  })

  it('clamps paused calculations to the authoritative cutoff date', () => {
    expect(
      effectiveModelDate({
        requestedDate: '2026-11-28',
        hasModel: true,
        valueSource: 'model',
        workspaceEntitlement: freeEntitlement,
      }),
    ).toBe('2026-11-20')
    expect(modelAutomationCutoffMillis(freeEntitlement)).toBe(
      Date.parse('2026-11-20T12:00:00.000Z'),
    )
  })

  it('does not clamp manual or active models', () => {
    expect(
      effectiveModelDate({
        requestedDate: '2026-11-28',
        hasModel: true,
        valueSource: 'manual',
        workspaceEntitlement: freeEntitlement,
      }),
    ).toBe('2026-11-28')
    expect(
      effectiveModelDate({
        requestedDate: '2026-11-28',
        hasModel: true,
        valueSource: 'model',
        workspaceEntitlement: activeEntitlement,
        now: Date.parse('2026-11-28T00:00:00.000Z'),
      }),
    ).toBe('2026-11-28')
  })
})
