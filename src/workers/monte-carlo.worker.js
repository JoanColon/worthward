// Runs one Monte Carlo simulation off the main thread and replies with the aggregated result.
// `kind` selects the simulation: the Your Strategy accumulation (default) or a whole retirement.
import { simulateMonteCarlo } from '../../functions/shared/plan/monte-carlo.js'
import { simulateRetirementMonteCarlo } from '../../functions/shared/plan/retirement-monte-carlo.js'

self.onmessage = ({ data }) => {
  try {
    const { kind, ...options } = data
    const result =
      kind === 'retirement' ? simulateRetirementMonteCarlo(options) : simulateMonteCarlo(options)
    self.postMessage({ ok: true, result })
  } catch (error) {
    self.postMessage({ ok: false, message: String(error?.message || error) })
  }
}
