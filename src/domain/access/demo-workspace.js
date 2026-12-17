// Interruptor único del acceso al demo. En true el onboarding ofrece la tarjeta
// y el workspace compartido `worthward_demo` se lista junto a los reales de cualquier
// usuario autenticado. En false no se ofrece ni se lee (la protección permanece).
// Instancia, regeneración y procedimiento: docs/operations/DEMO.md.
export const DEMO_ACCESS_ENABLED = true

export {
  DEMO_REFERENCE_DATE,
  DEMO_WORKSPACE_ID,
  assertMutableWorkspaceId,
  financialMonthForWorkspace,
  financialYearForWorkspace,
  isDemoWorkspaceId,
} from '../../../functions/shared/workspaces/demo.js'
