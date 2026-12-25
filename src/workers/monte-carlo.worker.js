// Runs one Monte Carlo simulation off the main thread and replies with the aggregated result.
import { simulateMonteCarlo } from '../../functions/shared/plan/monte-carlo.js'

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ ok: true, result: simulateMonteCarlo(data) })
  } catch (error) {
    self.postMessage({ ok: false, message: String(error?.message || error) })
  }
}
