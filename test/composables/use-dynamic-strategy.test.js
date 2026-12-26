import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const plan = ref(null)
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }))
vi.mock('@/composables/useFinancialModel', () => ({ useFinancialModel: () => ({ plan }) }))
vi.mock('@/composables/useWorkspaceContext', () => ({
  useWorkspaceContext: () => ({ workspaceId: ref('home'), selectedMemberId: ref('all') }),
}))
vi.mock('@/stores/assets-store', () => ({ useAssetsStore: () => ({ itemsForCategory: () => [] }) }))
vi.mock('@/stores/liabilities-store', () => ({ useLiabilitiesStore: () => ({ allItems: [] }) }))

import { useDynamicStrategy } from '@/composables/useDynamicStrategy'
import { normalizeStrategyScenario } from '../../functions/shared/plan/what-if.js'

describe('useDynamicStrategy', () => {
  beforeEach(() => (plan.value = null))

  it('can be read before the Financial Model has loaded', () => {
    const scenario = normalizeStrategyScenario({ id: 'plan', horizonYears: 2 })
    const dynamic = useDynamicStrategy({ scenario: () => scenario })
    expect(dynamic.projection.value.points.at(-1)).toMatchObject({ month: 24, netWorth: 0 })
    expect(dynamic.baseline.value.viability.firstDeficitMonth).toBeNull()
    expect(dynamic.debtPayoff.value.order).toEqual([])
    expect(dynamic.currentMilestones.value).toBeInstanceOf(Array)
    expect(dynamic.freedomReachedMonth.value).toBeNull()
  })
})
