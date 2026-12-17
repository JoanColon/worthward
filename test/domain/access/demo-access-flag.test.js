import { describe, expect, it } from 'vitest'
import {
  DEMO_ACCESS_ENABLED,
  DEMO_WORKSPACE_ID,
  assertMutableWorkspaceId,
  isDemoWorkspaceId,
} from '@/domain/access/demo-workspace'

describe('demo access switch', () => {
  it('offers the demo while its read-only protection stays active', () => {
    expect(DEMO_ACCESS_ENABLED).toBe(true)
    expect(isDemoWorkspaceId(DEMO_WORKSPACE_ID)).toBe(true)
    expect(() => assertMutableWorkspaceId(DEMO_WORKSPACE_ID)).toThrow('read-only')
  })
})
