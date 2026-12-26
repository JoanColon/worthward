/**
 * The saved Retirement scenarios of a workspace. A scenario only holds decisions of the user: which Your
 * Strategy scenario projects the accumulation and the hypotheses of `DEFAULT_RETIREMENT_STATE`, where
 * `null` (or an absent key) keeps following the model. Results are never part of it.
 *
 * The hypotheses are kept by member scope (`all` or a member id): their amounts belong to what that scope
 * owns, so those of the household never apply to one member.
 */
import { DEFAULT_RETIREMENT_STATE, normalizeRetirementState } from './retirement-plan.js'

/** Version of the saved `retirementScenarios` document. Any other version is an error. */
export const RETIREMENT_SCENARIOS_SCHEMA_VERSION = 1
export const MAX_RETIREMENT_SCENARIOS = 10

/**
 * What a workspace without saved scenarios starts with. Only here `strategyScenarioId` is `null`: it
 * follows the active scenario of Your Strategy until the first save, which fixes it.
 */
export const defaultRetirementScenario = Object.freeze({
  id: 'default',
  name: 'Retirement plan',
  strategyScenarioId: null,
  hypotheses: Object.freeze({}),
})

export const defaultRetirementScenariosConfig = Object.freeze({
  activeScenarioId: defaultRetirementScenario.id,
  scenarios: Object.freeze([defaultRetirementScenario]),
})

const text = (value) =>
  String(value ?? '')
    .trim()
    .slice(0, 80)

/** The same value whatever the order of its keys: Firestore does not keep it. */
const canonical = (value) =>
  JSON.stringify(value, (key, entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1)))
      : entry,
  )

/** An invalid value is reported, not replaced: it would silently change the projection. */
function normalizeHypothesis(stored) {
  const normalized = normalizeRetirementState(stored)
  for (const field of Object.keys(DEFAULT_RETIREMENT_STATE)) {
    if (
      stored?.[field] !== undefined &&
      canonical(stored[field]) !== canonical(normalized[field])
    ) {
      throw new RangeError(`Invalid retirement hypothesis "${field}"`)
    }
  }
  return normalized
}

export function normalizeRetirementScenario(scenario) {
  const id = text(scenario?.id)
  if (!id) return null
  return {
    id,
    name: text(scenario.name) || defaultRetirementScenario.name,
    strategyScenarioId: text(scenario.strategyScenarioId) || null,
    hypotheses: Object.fromEntries(
      Object.entries(scenario.hypotheses || {}).map(([scope, stored]) => [
        scope,
        normalizeHypothesis(stored),
      ]),
    ),
  }
}

export function normalizeRetirementScenariosConfig(config = {}) {
  const scenarios = (config.scenarios || [])
    .slice(0, MAX_RETIREMENT_SCENARIOS)
    .map(normalizeRetirementScenario)
    .filter(Boolean)
  if (!scenarios.length) scenarios.push(normalizeRetirementScenario(defaultRetirementScenario))
  return {
    activeScenarioId: scenarios.some(({ id }) => id === config.activeScenarioId)
      ? config.activeScenarioId
      : scenarios[0].id,
    scenarios,
  }
}

export const activeRetirementScenario = ({ scenarios, activeScenarioId }) =>
  scenarios.find(({ id }) => id === activeScenarioId) || scenarios[0]

/**
 * The Your Strategy scenario that projects the accumulation, or `null` when the one the retirement
 * scenario uses was deleted. Another one never takes its place: the user has to choose it.
 */
export function accumulationScenario(scenario, strategyConfig) {
  const id = scenario.strategyScenarioId ?? strategyConfig.activeScenarioId
  return strategyConfig.scenarios.find((strategy) => strategy.id === id) || null
}
