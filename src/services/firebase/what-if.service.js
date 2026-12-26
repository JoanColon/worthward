import { serverTimestamp, setDoc } from 'firebase/firestore'
import {
  normalizeWhatIfConfig,
  STRATEGY_SCHEMA_VERSION,
} from '../../../functions/shared/plan/what-if.js'
import { auth } from '@/firebase/firebase'
import { getModelConfig, modelConfigRef } from '@/services/firebase/model-config.service'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'

export async function getWhatIfConfig(workspaceId, { includeStrategy = true } = {}) {
  if (!includeStrategy) {
    return normalizeWhatIfConfig(await getModelConfig(workspaceId, 'whatIf'))
  }

  const [simulation, strategy] = await Promise.all([
    getModelConfig(workspaceId, 'whatIf'),
    getModelConfig(workspaceId, 'whatIfStrategies'),
  ])
  // Another version stores other assumptions: normalizing it would silently drop them.
  if (strategy.schemaVersion !== STRATEGY_SCHEMA_VERSION) {
    throw new Error(`Unsupported strategy scenarios version: ${strategy.schemaVersion}`)
  }
  return normalizeWhatIfConfig({ ...strategy, ...simulation })
}

export async function saveWhatIfSimulation(workspaceId, config) {
  assertMutableWorkspaceId(workspaceId)
  const normalized = normalizeWhatIfConfig(config)
  await setDoc(modelConfigRef(workspaceId, 'whatIf'), {
    schemaVersion: 2,
    discretionaryReductionPercent: normalized.discretionaryReductionPercent,
    extraMonthlySavings: normalized.extraMonthlySavings,
    discretionaryExpenseIds: normalized.discretionaryExpenseIds,
    updatedAt: serverTimestamp(),
    updatedBy: authenticatedUserId(),
  })
  return normalized
}

export async function saveWhatIfStrategy(workspaceId, config) {
  assertMutableWorkspaceId(workspaceId)
  const normalized = normalizeWhatIfConfig(config)
  await setDoc(modelConfigRef(workspaceId, 'whatIfStrategies'), {
    schemaVersion: STRATEGY_SCHEMA_VERSION,
    activeScenarioId: normalized.activeScenarioId,
    scenarios: normalized.scenarios,
    updatedAt: serverTimestamp(),
    updatedBy: authenticatedUserId(),
  })
  return normalized
}

function authenticatedUserId() {
  const userId = auth.currentUser?.uid
  if (!userId) throw new Error('Authentication is required')
  return userId
}
