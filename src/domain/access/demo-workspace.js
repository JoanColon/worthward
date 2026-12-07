// Interruptor único del acceso al demo. Mientras no exista una instancia demo
// publicada se mantiene en false: el onboarding no la ofrece y el workspace no
// se carga. La infraestructura (guards, solo lectura, reglas) permanece activa.
// Procedimiento de reactivación: docs/operations/DEMO.md.
export const DEMO_ACCESS_ENABLED = false

export {
  DEMO_REFERENCE_DATE,
  DEMO_WORKSPACE_ID,
  assertMutableWorkspaceId,
  financialMonthForWorkspace,
  financialYearForWorkspace,
  isDemoWorkspaceId,
} from '../../../functions/shared/workspaces/demo.js'
