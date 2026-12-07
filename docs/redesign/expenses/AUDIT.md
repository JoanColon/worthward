# Auditoría técnica comprobada

> **Especificación congelada.** Describe el diseño aprobado del rediseño de Expenses y puede
> mencionar nombres anteriores (`isRemainingEstimate`, `remainingEstimateLevel`, subcategoría
> `Other`, «Remaining estimate»). El contrato vigente está en [`DATA_MODEL.md`](../../DATA_MODEL.md),
> [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`DECISIONS.md`](../../DECISIONS.md)
> («Expenses — Unclassified como concepto único»); ante cualquier diferencia prevalecen esos documentos.

Estado: registro de diferencias detectadas durante la planificación, conservado como trazabilidad.
La Fase 1 ya sustituye los contratos de tracking, proyección, normalización, guards y Rules descritos
abajo. La operación dedicada de breakdown corresponde a Fase 2.

- `src/services/firebase/expenses.service.js` normaliza con allowlist y delega create/update al modelo
  financiero. Debe incorporar los campos canónicos obligatorios y opcionales.
- `functions/features/financial-model/service.js` ya realiza en una transacción mutación fuente y
  proyección anual. Update fija actualmente categoría/subcategoría; breakdown necesita una operación
  dedicada. La sincronización hipotecaria puede reponer `monthlyAmounts`, por lo que requiere guard.
- `src/config/expense-categories.js` ya proporciona un Other estable por categoría; no hace falta
  modificar la taxonomía.
- `functions/features/financial-years/projection.js` preserva hoy solo meses con
  `positionStatus: closed` al reconstruir Expenses. `buildExpenseMonth` y `applyTrackingMonth`
  agregan por `itemId`, pero aplican una fuente por subcategoría. Ambos deben usar el reconciliador
  canónico por ítem y una frontera histórica independiente del cierre de posiciones.
- `src/domain/financial/expense-tracking.js` guarda actualmente decisiones por subcategoría y elimina
  `model`; borrar la última entrada también elimina la decisión. Todo ello se sustituye por el
  contrato canónico.
- `src/services/firebase/expense-tracking.service.js` escribe el documento mensual completo desde el
  cliente y un trigger actualiza después la proyección. Para garantizar atomicidad, integridad
  referencial y concurrencia debe delegar mutaciones a backend; la transacción escribirá también el
  mes materializado y sustituirá el trigger redundante.
- `firestore.rules` permite actualmente create/update directo de tracking y valida solo el envelope.
  El contrato objetivo hace esas escrituras server-owned.
- Dashboard, Plan, Progress, Strategy y milestones consumen `financialYears`, no los documentos de
  Tracker. `src/domain/financial/history.js` usa hoy `subcategory.source` para coverage y debe pasar a
  fuentes por ítem. `ExpenseTrackerPage.vue` también asume decisiones agregadas por subcategoría y
  necesita adaptación funcional al nuevo contrato. Los tests correspondientes forman parte de
  Fase 1.
- Los tests de dominio, servicios, stores y Functions disponibles cubren la arquitectura actual. La
  auditoría inicial ejecutó 9 archivos dirigidos, 101 tests, sin fallos.

Limitación conocida: si se elimina completamente un `financialYears` histórico no puede recuperarse
su estimación exacta solo desde el modelo vigente. Se trata como recuperación operativa mediante
backup, no mediante periodos de actividad en el modelo.
