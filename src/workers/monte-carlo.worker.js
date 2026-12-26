// Runs one Monte Carlo simulation off the main thread and replies with the aggregated result. `kind`
// chooses it: a Your Strategy scenario unless it is `retirement`.
import { simulateMonteCarlo } from '../../functions/shared/plan/monte-carlo.js'
import { simulateRetirementMonteCarlo } from '../../functions/shared/plan/retirement-monte-carlo.js'

self.onmessage = ({ data }) => {
  try {
    const { kind, ...options } = data
    const simulate = kind === 'retirement' ? simulateRetirementMonteCarlo : simulateMonteCarlo
    self.postMessage({ ok: true, result: simulate(options) })
  } catch (error) {
    self.postMessage({ ok: false, message: String(error?.message || error) })
  }
}
