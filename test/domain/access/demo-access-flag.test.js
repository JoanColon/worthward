import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DEMO_ACCESS_ENABLED,
  DEMO_WORKSPACE_ID,
  assertMutableWorkspaceId,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')

describe('temporary demo access switch', () => {
  it('keeps the demo hidden while the infrastructure stays active', () => {
    expect(DEMO_ACCESS_ENABLED).toBe(false)
    expect(isDemoWorkspaceId(DEMO_WORKSPACE_ID)).toBe(true)
    expect(() => assertMutableWorkspaceId(DEMO_WORKSPACE_ID)).toThrow('read-only')
  })

  it('gates every entry point on the single switch', () => {
    // Onboarding offers the demo card and its retry banner only when enabled.
    const welcome = read('src/components/onboarding/WelcomeEntry.vue')
    expect(welcome).toContain('v-if="DEMO_ACCESS_ENABLED" class="entry-card entry-card--demo"')
    expect(welcome).toContain('DEMO_ACCESS_ENABLED && demoError')
    // The workspace list never reads the demo document while disabled, so direct links to
    // the demo route resolve to "unknown workspace" and redirect home instead of failing.
    const service = read('src/services/firebase/workspace.service.js')
    expect(service).toMatch(
      /DEMO_ACCESS_ENABLED\s*\?\s*getDoc\(doc\(db, 'workspaces', DEMO_WORKSPACE_ID\)\)/,
    )
  })
})
