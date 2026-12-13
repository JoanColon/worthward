import { setGlobalOptions } from 'firebase-functions'
import { initializeApp } from 'firebase-admin/app'

export { mutateFinancialModel } from './features/financial-model/callable.js'
export { mutateExpenseTracking } from './features/expense-tracking/callable.js'
export { deleteAccount } from './features/accounts/callable.js'
export { verifyGooglePlaySubscription } from './features/billing/callable.js'
export { reconcileGooglePlaySubscriptions } from './features/billing/reconcile.schedule.js'
export { claimProTrialEndNotice, startProTrial } from './features/trials/callable.js'
export { ensureFinancialYear } from './features/financial-years/callable.js'
export { correctFinancialHistoryValue } from './features/financial-years/history-correction.callable.js'
export {
  readInvestmentPortfolioSheet,
  syncWorkspaceInvestmentPortfolios,
  updateInvestmentPortfolio,
} from './features/investment-portfolios/callable.js'
export {
  acceptWorkspaceInvite,
  createWorkspace,
  createWorkspaceInvite,
  deleteWorkspace,
  getWorkspaceInvite,
  listWorkspaceInvites,
  removeWorkspaceMember,
  revokeWorkspaceInvite,
  updateWorkspaceSettings,
} from './features/workspaces/callable.js'
export { closeMonthlyFinancialPositions } from './features/financial-years/close-month.schedule.js'
export { onModelConfigWritten } from './features/financial-years/triggers.js'

setGlobalOptions({ maxInstances: 10 })

initializeApp()
