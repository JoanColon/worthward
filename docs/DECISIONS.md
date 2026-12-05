# Registro de decisiones

Este registro conserva decisiones que afectan a varias áreas. El código muestra el comportamiento;
cuando la justificación histórica no está documentada se indica expresamente. Los planes temporales
no sustituyen este registro.

## Decisiones vigentes

### Expenses MVP — Contrato canónico y snapshots mensuales

- **Estado:** motor y persistencia implementados; UX incremental según
  [`redesign/expenses/IMPLEMENTATION_PLAN.md`](redesign/expenses/IMPLEMENTATION_PLAN.md).
- **Decisión:** tracking plano v2, reconciliación por ítem, estados reviewed/pending y una única regla
  financiera compartida. Tracker y proyección se escriben en la misma transacción backend.
- **Histórico:** toda edición del modelo afecta solo al mes corriente y futuros. Expenses de meses
  anteriores se conserva incluso sin cierre de posición. Las correcciones explícitas de Tracker
  actualizan actual/effective sin sustituir el estimado histórico.
- **Consecuencia:** se elimina `source` agregado de subcategoría, la escritura directa de tracking y
  su trigger. No se mantienen formatos anteriores durante el MVP.

### D-001 — Arquitectura por workspaces

- **Estado:** aceptada e implementada.
- **Decisión:** toda información financiera se limita a un workspace; `memberIds` concede membership
  y `members` conserva rol/perfil.
- **Consecuencia:** todas las consultas, caches, listeners y mutaciones necesitan `workspaceId`.
- **Evidencia:** `firestore.rules`, `workspace.service.js`, `functions/features/workspaces/`.

### D-002 — Motor financiero compartido

- **Estado:** aceptada e implementada.
- **Decisión:** reglas portables viven en `functions/shared/` y no dependen de Firebase o Vue.
- **Justificación:** evita divergencias entre SPA y backend; no se conserva una justificación
  histórica más específica.
- **Consecuencia:** pages/stores no son ubicación válida para una fórmula canónica.

### D-003 — Separar modelo, tracking y proyección

- **Estado:** aceptada e implementada.
- **Decisión:** documentos `model*` son fuentes editables, `expenseTracking` conserva observaciones y
  `financialYears` materializa el año y la historia.
- **Consecuencia:** reconciliar no elimina tracking ni crea una segunda fuente de Cost of Life.

### D-004 — Preservar periodos financieros cerrados

- **Estado:** aceptada e implementada.
- **Decisión:** posiciones cerradas no se recalculan desde el modelo actual.
- **Consecuencia:** correcciones históricas requieren una operación explícita, no un rebuild casual.

### D-005 — Mutación atómica del modelo

- **Estado:** aceptada e implementada.
- **Decisión:** activos, pasivos, ingresos y gastos se mutan mediante callable junto con la proyección
  afectada.
- **Consecuencia:** Rules bloquea su escritura directa desde cliente.

### D-006 — Google Sheets sin OAuth

- **Estado:** aceptada e implementada.
- **Decisión:** portfolios usan un enlace accesible y consultas GViz.
- **Consecuencia:** la hoja debe cumplir nombres/columnas y ser legible por enlace; no hay acceso a
  hojas privadas mediante OAuth.

### D-007 — Demo compartido de solo lectura

- **Estado:** aceptada e implementada.
- **Decisión:** `worthward_demo` es legible por cualquier usuario autenticado, no requiere membership
  y no admite persistencia.
- **Consecuencia:** cliente, Rules, Functions, triggers y schedules deben proteger el ID reservado.

### D-008 — Separar suscripción de cuenta y entitlement de workspace

- **Estado:** aceptada e implementada.
- **Decisión:** la cuenta conserva proveedor/trial; el workspace almacena una proyección mínima del
  owner que heredan sus miembros.
- **Consecuencia:** un invitado puede usar Pro dentro del workspace sin adquirirlo en su cuenta.

### D-009 — What If Free y Strategy Pro

- **Estado:** aceptada e implementada.
- **Decisión:** Plan y What If están disponibles en Free; Strategy y modelos avanzados requieren Pro.
- **Consecuencia:** configuración y autorización de ambos escenarios permanecen separadas.

### D-010 — Identificadores técnicos estables durante el rebrand

- **Estado:** aceptada.
- **Decisión:** Worthward es la marca comercial, pero IDs técnicos existentes se conservan cuando
  cambiarlos rompería Firebase, Android, billing o datos.
- **Consecuencia:** la migración de dominios no autoriza renombrar package IDs, proyectos o claves
  persistidas. Consulta `operations/BRAND_MIGRATION.md`.

### D-011 — Suspender automatización Pro sin eliminar modelos

- **Estado:** aceptada e implementada.
- **Decisión:** Free ofrece gestión manual y Pro automatización. Al perder Pro, modelos, conexiones,
  relaciones y estrategias se conservan; `valueSource` mantiene la autoridad elegida y el estado
  `paused` se deriva del entitlement. `lastProEndedAt` fija el corte temporal mínimo.
- **Consecuencia:** modelos deterministas se congelan en el corte, Sheets deja de sincronizar y una
  transición explícita puede materializar el valor en L2 manual. Recuperar Pro reactiva únicamente
  documentos que siguen en fuente `model`; meses cerrados no se reconstruyen.
- **Evidencia:** `functions/shared/billing/model-management.js`, servicios de billing/trial,
  `financial-model`, `financial-years` e `investment-portfolios`.

### D-012 — El cierre mensual no depende de integraciones externas

- **Estado:** aceptada e implementada.
- **Decisión:** el cierre intenta actualizar portfolios, pero un fallo de Google Sheets no impide
  materializar el mes con el último valor efectivo persistido.
- **Consecuencia:** la posición conserva fuente, fecha real de observación y estado desactualizado;
  nunca presenta el valor reutilizado como una observación de la fecha de cierre.
- **Evidencia:** `functions/features/financial-years/close-month.schedule.js`, `service.js` y
  `projection.js`.

## Decisiones pendientes

### P-001 — Solo lectura de workspaces adicionales o compartidos

- **Implementado:** ciclo de suspensión Pro de D-011, con escritura ordinaria manual permitida.
- **Requisito histórico:** workspaces adicionales y compartidos del owner pasarían a solo lectura.
- **Implicación:** adoptar el requisito histórico exige cambiar capacidades, UX, Rules/Functions y
  tests; no es una corrección documental.
- **Estado:** pendiente de confirmación funcional. Hasta entonces, la documentación operativa refleja
  la implementación.

### P-002 — Gestor de paquetes raíz

- **Estado actual:** existen `yarn.lock` y `package-lock.json`; la convención histórica instala SPA y
  Capacitor con Yarn, y Functions con npm.
- **Implicación:** regenerar ambos puede producir dependencias distintas.
- **Estado:** pendiente de elegir un único lockfile raíz. No resolver dentro de tareas ajenas.

### P-003 — Roadmap vigente

- **Estado actual:** el documento histórico mezcla fases completadas, propuestas obsoletas y trabajo
  potencial.
- **Decisión pendiente:** identificar compromisos futuros reales antes de crear `ROADMAP.md`.
- **Consecuencia:** el repositorio no presenta propuestas antiguas como roadmap activo.
