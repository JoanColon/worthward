/**
 * Firestore event entry points that keep financial-year projections synchronized when model configuration or expense tracking changes.
 */
import { getFirestore } from 'firebase-admin/firestore'
import { onDocumentWritten } from 'firebase-functions/firestore'
import { isDemoWorkspaceId } from '../../shared/workspaces/demo.js'
import { syncOpenMonth } from './service.js'

// Both triggers retry transient failures so the open month of the materialized financial year eventually matches
// its source model. Keep this option aligned for every financial-year projection trigger.
const triggerOptions = { region: 'europe-west1', retry: true }
const modelSections = new Set(['assets', 'liabilities', 'income', 'expenses'])

/**
 * Applies a changed model configuration to the open month only.
 */
const onModelConfigWritten = onDocumentWritten(
  { ...triggerOptions, document: 'workspaces/{workspaceId}/modelConfig/{section}' },
  (event) => {
    const { section, workspaceId } = event.params
    if (isDemoWorkspaceId(workspaceId)) return
    if (!modelSections.has(section)) return
    return syncOpenMonth(getFirestore(), workspaceId, { sections: [section] })
  },
)

export { onModelConfigWritten }
