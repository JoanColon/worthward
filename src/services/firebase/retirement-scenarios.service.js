import { serverTimestamp, setDoc } from 'firebase/firestore'
import { auth } from '@/firebase/firebase'
import { getModelConfig, modelConfigRef } from '@/services/firebase/model-config.service'
import { assertMutableWorkspaceId } from '@/domain/access/demo-workspace'
import {
  RETIREMENT_SCENARIOS_SCHEMA_VERSION,
  normalizeRetirementScenariosConfig,
} from '@/domain/financial/retirement-scenarios'

export async function getRetirementScenarios(workspaceId) {
  const stored = await getModelConfig(workspaceId, 'retirementScenarios')
  // Another version stores other hypotheses: normalizing it would silently drop them.
  if (stored.schemaVersion !== RETIREMENT_SCENARIOS_SCHEMA_VERSION) {
    throw new Error(`Unsupported retirement scenarios version: ${stored.schemaVersion}`)
  }
  return normalizeRetirementScenariosConfig(stored)
}

export async function saveRetirementScenarios(workspaceId, config) {
  assertMutableWorkspaceId(workspaceId)
  const userId = auth.currentUser?.uid
  if (!userId) throw new Error('Authentication is required')
  const normalized = normalizeRetirementScenariosConfig(config)
  await setDoc(modelConfigRef(workspaceId, 'retirementScenarios'), {
    schemaVersion: RETIREMENT_SCENARIOS_SCHEMA_VERSION,
    activeScenarioId: normalized.activeScenarioId,
    scenarios: normalized.scenarios,
    updatedAt: serverTimestamp(),
    updatedBy: userId,
  })
  return normalized
}
