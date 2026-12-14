import { dateInFinancialTimeZone } from '../../../functions/shared/core/dates.js'
import {
  DEMO_REFERENCE_DATE,
  isDemoWorkspaceId,
} from '../../../functions/shared/workspaces/demo.js'

/** Reference date of a workspace's financial calculations; the demo is frozen in time. */
export function financialAsOfDate(workspaceId, now = Date.now()) {
  return isDemoWorkspaceId(workspaceId)
    ? DEMO_REFERENCE_DATE
    : dateInFinancialTimeZone(new Date(now))
}
