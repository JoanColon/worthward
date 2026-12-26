import { doc, getDoc } from 'firebase/firestore'
import { db } from '@/firebase/firebase'
import { RETIREMENT_SCENARIOS_SCHEMA_VERSION } from '@/domain/financial/retirement-scenarios'
import { STRATEGY_SCHEMA_VERSION } from '../../../functions/shared/plan/what-if.js'

const defaults = {
  assets: { schemaVersion: 1, setupCompleted: false, categories: {} },
  liabilities: { schemaVersion: 1, setupCompleted: false, categories: {} },
  income: { schemaVersion: 1, setupCompleted: false, categories: {} },
  expenses: { schemaVersion: 1, setupCompleted: false, categories: {} },
  expenseTracking: { schemaVersion: 2, enabledSubcategories: null },
  whatIf: {
    schemaVersion: 2,
    discretionaryReductionPercent: 0,
    extraMonthlySavings: 0,
    discretionaryExpenseIds: [],
  },
  whatIfStrategies: {
    schemaVersion: STRATEGY_SCHEMA_VERSION,
    activeScenarioId: 'default',
    scenarios: [],
  },
  retirementScenarios: {
    schemaVersion: RETIREMENT_SCENARIOS_SCHEMA_VERSION,
    activeScenarioId: 'default',
    scenarios: [],
  },
}

export function defaultModelConfig(model) {
  return defaults[model] ? { ...defaults[model] } : null
}

export function modelConfigRef(workspaceId, model) {
  if (!Object.hasOwn(defaults, model)) throw new Error('A valid model config is required')
  return doc(db, 'workspaces', workspaceId, 'modelConfig', model)
}

export async function getModelConfig(workspaceId, model) {
  const reference = modelConfigRef(workspaceId, model)
  const snapshot = await getDoc(reference)
  return snapshot.exists() ? snapshot.data() : defaultModelConfig(model)
}
