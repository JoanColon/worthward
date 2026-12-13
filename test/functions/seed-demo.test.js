import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const script = new URL('../../functions/scripts/seed-demo.mjs', import.meta.url).pathname
const directory = mkdtempSync(join(tmpdir(), 'seed-demo-'))

const minimalFixture = (overrides = {}) => ({
  workspaceId: 'worthward_demo',
  documents: {
    'workspaces/worthward_demo': {
      memberIds: ['alex-demo'],
      createdAt: { $timestamp: '2026-01-05T09:00:00.000Z' },
    },
  },
  ...overrides,
})

function dryRun(fixture) {
  const input = join(directory, `${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(input, JSON.stringify(fixture))
  return spawnSync(process.execPath, [script, '--input', input, '--project', 'seed-test', '--dry-run'], {
    encoding: 'utf8',
    env: { ...process.env, FIRESTORE_EMULATOR_HOST: '' },
  })
}

describe('demo seeder (canonical fixtures only)', () => {
  it('accepts a minimal canonical fixture in dry-run mode without connecting', () => {
    const result = dryRun(minimalFixture())
    expect(result.status).toBe(0)
    const report = JSON.parse(result.stdout)
    expect(report).toMatchObject({ mode: 'dry-run', documentCount: 1, workspaceId: 'worthward_demo' })
    expect(report).not.toHaveProperty('timestampCorrections')
    expect(report).not.toHaveProperty('strategyCorrections')
  })

  it('accepts only recorded financial year months and rejects legacy projection metadata', () => {
    const financialYear = (extra, status = 'closed') => ({
      documents: {
        ...minimalFixture().documents,
        'workspaces/worthward_demo/financialYears/2026': {
          schemaVersion: 2,
          year: 2026,
          months: { '10': { positionStatus: status } },
          ...extra,
        },
      },
    })

    expect(dryRun(minimalFixture(financialYear({}))).status).toBe(0)
    const unobserved = dryRun(minimalFixture(financialYear({}, null)))
    expect(unobserved.status).not.toBe(0)
    expect(unobserved.stderr).toContain('must be closed or current')
    const legacy = dryRun(minimalFixture(financialYear({ projectionState: {} })))
    expect(legacy.status).not.toBe(0)
    expect(legacy.stderr).toContain('Legacy projection state')
  })

  it('rejects non-canonical timestamps instead of correcting them', () => {
    const result = dryRun(
      minimalFixture({
        documents: {
          'workspaces/worthward_demo': { createdAt: { $timestamp: '2026-01-5T09:00:00.000Z' } },
        },
      }),
    )
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Invalid timestamp marker')
  })

  it('rejects documents outside the reserved workspace and fixtures without its root document', () => {
    expect(dryRun(minimalFixture({ documents: { 'workspaces/other': { a: 1 } } })).status).not.toBe(0)
    expect(
      dryRun(minimalFixture({ documents: { 'workspaces/worthward_demo/modelConfig/assets': { a: 1 } } }))
        .stderr,
    ).toContain('reserved workspace document is missing')
  })

  it('rejects a fixture for a different workspace id', () => {
    expect(dryRun(minimalFixture({ workspaceId: 'someone_else' })).status).not.toBe(0)
  })

  it('accepts the current Assets, Liabilities and Income contract and rejects the legacy one', () => {
    const base = minimalFixture().documents
    const root = 'workspaces/worthward_demo'
    const single = { mode: 'single', shares: [{ memberId: 'alex-demo', percentage: 100 }] }
    const cash = (extra = {}) => ({
      categoryId: 'cash', subcategoryId: 'cash_other', itemName: 'Cash', notes: '', currentValue: 10,
      detail: {}, valueSource: 'manual', entryMode: 'simple', ownership: single, ...extra,
    })
    const fixture = (documents) => minimalFixture({ documents: { ...base, ...documents } })
    const ok = fixture({
      [`${root}/modelConfig/assets`]: { categories: { cash: { enabled: true } } },
      [`${root}/modelAssets/estimate`]: cash(),
    })
    expect(dryRun(ok).status).toBe(0)

    const legacyConfig = dryRun(
      fixture({ [`${root}/modelConfig/assets`]: { categories: { cash: { enabled: true, manualValue: 5 } } } }),
    )
    expect(legacyConfig.status).not.toBe(0)
    expect(legacyConfig.stderr).toContain('Non-canonical category configuration')

    const noMode = cash()
    delete noMode.entryMode
    expect(dryRun(fixture({ [`${root}/modelAssets/a`]: noMode })).stderr).toContain('missing entryMode')
    const crowded = dryRun(
      fixture({ [`${root}/modelAssets/a`]: cash(), [`${root}/modelAssets/b`]: cash({ entryMode: 'detailed' }) }),
    )
    expect(crowded.stderr).toContain('a simple total must be the only active item')
    const linked = dryRun(fixture({ [`${root}/modelAssets/a`]: cash({ mortgageLiabilityId: 'x' }) }))
    expect(linked.stderr).toContain('cannot be linked or modeled')
  })
})
