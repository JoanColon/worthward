import { describe, expect, it } from 'vitest'
import {
  DEMO_ACCESS_ENABLED,
  DEMO_WORKSPACE_ID,
  assertMutableWorkspaceId,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'

describe('temporary demo access switch', () => {
  it('keeps the demo hidden while the infrastructure stays active', () => {
    expect(DEMO_ACCESS_ENABLED).toBe(false)
    expect(isDemoWorkspaceId(DEMO_WORKSPACE_ID)).toBe(true)
    expect(() => assertMutableWorkspaceId(DEMO_WORKSPACE_ID)).toThrow('read-only')
  })
})
