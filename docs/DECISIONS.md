# Registro de decisiones

Este registro conserva decisiones que afectan a varias áreas. El código muestra el comportamiento;
cuando la justificación histórica no está documentada se indica expresamente. Los planes temporales
no sustituyen este registro.

## Decisiones vigentes

### Expenses MVP — Contrato canónico y snapshots mensuales

- **Estado:** motor y persistencia implementados; UX incremental según
  [`redesign/expenses/IMPLEMENTATION_PLAN.md`](redesign/expenses/IMPLEMENTATION_PLAN.md).
- **Decisión:** tracking plano v2, reconciliación por ítem y una única regla financiera compartida.
  Tracker y proyección se escriben en la misma transacción backend.
- **Histórico:** toda edición del modelo afecta solo al mes corriente y futuros. Expenses e Income de
  meses anteriores se conservan incluso sin cierre de posición. Las correcciones explícitas de Tracker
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
  `financialYears` conserva solo la historia registrada y el mes abierto; el plan anual se calcula.
- **Consecuencia:** reconciliar no elimina tracking ni crea una segunda fuente de Cost of Life.

### D-004 — Preservar periodos financieros cerrados

- **Estado:** aceptada e implementada.
- **Decisión:** posiciones cerradas no se recalculan desde el modelo actual.
- **Consecuencia:** correcciones históricas requieren una operación explícita, no un rebuild casual.

### D-005 — Mutación atómica del modelo

- **Estado:** aceptada e implementada.
- **Decisión:** activos, pasivos, ingresos y gastos se mutan mediante callable junto con la proyección
  afectada.
- **Consecuencia:** Rules bloquea su escritura directa desde cliente, incluida la configuración de
  categorías, valores simples y ownership (`modelConfig/assets|liabilities|income|expenses`). Una
  guarda central de tamaño anual proyectado (900 KiB) rechaza solo el crecimiento.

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
- **Decisión:** el cierre ordinario marca como cerrado el mes anterior con sus valores persistidos y
  abre el mes nuevo; después intenta actualizar portfolios sobre el mes nuevo. Un fallo de Google
  Sheets no impide el rollover.
- **Consecuencia:** una valoración externa posterior nunca se registra en el mes que se cierra. La
  posición conserva fuente, fecha real de observación y estado desactualizado; un cierre tardío
  preserva los últimos valores persistidos y no fabrica meses ausentes.
- **D-5 (aprobada):** los valores calculables desde parámetros del modelo y una fecha no se
  persisten periódicamente; se derivan en memoria. Se persisten los valores manuales, congelados,
  externos e históricos.
- **Evidencia:** `functions/features/financial-years/close-month.schedule.js`, `service.js` y
  `projection.js`.

### Expenses Planning — Configuración progresiva y atómica

- **Estado:** implementado.
- **Contrato:** onboarding selecciona categorías y las inicia a cero. Un único diálogo permite
  estimación rápida, subcategorías e ítems sobre un borrador local; solo Save ejecuta
  `saveExpenseCategoryConfiguration` en `mutateFinancialModel`. No se crean otra callable,
  colecciones ni versiones persistidas de preview. Add subcategory y Continue breakdown reutilizan
  ese diálogo sin reconfigurar las subcategorías existentes: Add guarda altas aditivas con
  `saveExpenseCategoryConfiguration` y no consume el residual; Continue envía solo las altas a
  `breakdownExpense`, que consume el residual de categoría mes a mes. Break down into items y
  Continue breakdown de una subcategoría abren la vista de ítems y usan `subcategoryBreakdowns`:
  el Unclassified de la subcategoría (la estimación de la subcategoría, que se crea ya como tal)
  conserva su ID; un residual de categoría no puede ser origen de un desglose de subcategoría.
- **Concurrencia:** se compara el estado esperado de configuración e ítems dentro de la transacción;
  un preview obsoleto exige revisión. La taxonomía y el cálculo son compartidos con la SPA.
- **Presentación:** Planning muestra exclusivamente el modelo financiero vigente, incluido su
  calendario mensual y coste anual. No muestra importes registrados, reconciliados ni aplicados.
  `monthlyAmounts` conserva la distribución autoritativa; cambiar la unidad de presentación no la
  regenera. El coste anual vigente puede diferir intencionadamente del efectivo del ejercicio,
  porque este último procede de snapshots, tracking y reconciliación.
- **Lifecycle:** archivo a cero, restauración a cero y restricciones hipotecarias; Delete comprueba
  referencias en backend. Véase [la entrega de Fase 2](plans/completed/expenses-redesign-phase-2.md).

### Expenses — Clasificación Essential/Lifestyle obligatoria con defaults

- **Estado:** implementado.
- **Defaults:** la taxonomía compartida (`functions/shared/expenses/categories.js`) asigna
  `essential` o `lifestyle` a cada categoría y subcategoría; Other hereda la de su categoría.
  `defaultExpenseNecessity` y `classifiedExpense` son la única regla, usada por SPA y backend.
- **Aplicación:** onboarding y Add category usan el default de categoría; estimaciones genéricas e
  ítems nuevos, el de su subcategoría, en configurador, ExpenseForm, Tracker y breakdown. Los
  residuales conservan la clasificación del gasto original. Una elección válida nunca se sustituye,
  tampoco al cambiar de subcategoría durante la creación.
- **Backend:** los gastos nuevos o editados por planificación se guardan siempre clasificados; si no
  llega clasificación se conserva la anterior válida o se aplica el default. Los gastos históricos sin
  clasificación que no se editan no se modifican: no hay migraciones, backfills ni recálculo de meses.
- **Lectura:** el motor y What If siguen interpretando gastos históricos sin clasificar.

### Expenses — Unclassified como concepto único

- **Estado:** implementado (refactor de Tracker, fase 1).
- **Naming:** `isUnclassified`, `unclassifiedLevel`, `isEmptyUnclassified`, subcategoría
  `${categoryId}_unclassified` (`unclassifiedSubcategoryId`) y claves i18n `unclassified`. Sin
  aliases ni lectura de nombres antiguos; el seeder del demo rechaza fixtures con la nomenclatura
  anterior y deben regenerarse. `remaining` solo nombra el cálculo matemático del breakdown.
- **Existencia, elegibilidad y visibilidad:** el ítem Unclassified existe en Planning (nunca se
  archiva ni elimina al llegar a cero); es elegible para tracking con cualquier presupuesto; la
  visibilidad es un filtro de cada pantalla (`isEmptyUnclassified` solo para Planning).
  Confirmado: Manage tracking lo ofrece aunque valga 0, y Tracker muestra su tarjeta mientras el
  tracking esté activo, con cualquier presupuesto y con o sin registros; el diálogo de alta
  tampoco lo excluye.
- **Contrato persistido y normalización:** un total simple es `simple` en `${categoryId}_unclassified`
  sin flag y es el único ítem activo de la categoría; un residual de categoría es `detailed` en esa
  subcategoría con `isUnclassified` y `unclassifiedLevel: category`; un residual de subcategoría
  conserva su subcategoría con `unclassifiedLevel: subcategory`. Las comprobaciones viven en
  `functions/shared/expenses/contract.js` y las usan el validador de fixtures y la escritura en
  Functions. La normalización de datos heredados (`entryMode` ausente, `*_other`,
  `isRemainingEstimate`) se completó y sus scripts se retiraron; los validadores siguen rechazando
  esos formatos. La aplicación no lee el formato anterior.
- **Un único contrato:** `unclassifiedStructureViolation` en `contract.js` es la única regla
  estructural; `canonicalExpense` (Functions) la aplica al escribir y el normalizador de
  `expenses.service.js` conserva `unclassifiedLevel`. No existe ningún fallback de nivel ni
  limpieza de `estimateStatus`: un Unclassified sin nivel se rechaza.
- **Breakdown:** el ítem simple conserva su ID y pasa a Unclassified; las nuevas subcategorías no
  se activan automáticamente. Los registros no se redistribuyen.
- **Estructura final de la categoría:** existir, estar activo y verse son cosas distintas.
  `isEmptyUnclassified` solo decide la visibilidad; un residual activo a cero sigue contando para la
  unicidad (uno de categoría y uno por subcategoría) y los ítems archivados nunca determinan la
  estructura activa. Create, setup/Add category, `saveExpenseCategoryConfiguration`, breakdown y
  `restoreExpense` validan el estado resultante con `assertExpenseCategoryFinalState`; Restore
  incompatible se rechaza sin escrituras ("This expense cannot be restored because the category
  already contains an active expense structure"). Añadir una categoría que solo conserva un residual
  oculto a cero lo reactiva (`plannedAtZero`) sin crear ningún ítem. Dos borradores no pueden
  vincularse al mismo préstamo. Los datos ya duplicados no se migran: fallarán al guardar esa categoría.
- **Presentación y calendario:** cambiar la unidad €/mes–€/año solo cambia la vista; el calendario
  mensual (`monthlyAmounts`) es la fuente de verdad y solo cambia al editar importe o distribución.
- **Incrementos y scope:** todo breakdown (inicial, de subcategoría y Continue) muestra el mismo
  resumen en su ámbito y exige confirmar si el presupuesto sube; con varios miembros el breakdown
  solo se ofrece con scope all (restricción de UI, no autorización).
- **Breakdown y reconciliación del mes abierto:** el origen conserva decisión y registros, pero queda
  con modelo 0, así que `tracked` o `combined` sumarían lo registrado a los ítems nuevos (Food
  600 €/450 € tracked pasaría a 1.050 €). `expenseBreakdownGate`
  (`functions/shared/expenses/breakdown-gate.js`) decide: decisión `tracked`/`combined` (también con
  cero explícito) bloquea; registros del mes abierto con `model` o sin decisión avisan y exigen
  confirmación; en otro caso se permite. Solo cuenta el mes abierto. Rige para `breakdownExpense` y
  para las fuentes de `saveExpenseCategoryConfiguration` (categoría y subcategoría), y el servidor lo
  comprueba con el Tracker leído en la misma transacción (`breakdown-blocked-by-tracking`). No cambia
  ninguna decisión: el usuario pasa a Planned en Monthly Summary y guarda. Tras el breakdown, el
  usuario puede volver a elegir `tracked` en el residual (limitación aceptada; el aviso lo advierte).

### ALIEA — Configuración progresiva y breakdown unificados

- **Estado:** aprobado. Implementados el núcleo común (`core/breakdown.js`, consumido por Expenses),
  Income, Assets y Liabilities (sin migración ni despliegue en producción todavía); la unificación
  final del contrato de Expenses, pendiente.
  Plan por fases: Expenses como primer consumidor, Income, Assets, Liabilities y, al final, un único
  contrato estructural para todo ALIE.
- **Objetivo:** Assets, Liabilities, Income y Expenses comparten la configuración progresiva
  (estimación simple → breakdown → ítems), el residual y Add item. Solo difiere la organización de L2:
  plana en A/L/I y agrupada por subcategoría en Expenses.
- **Regla única:** `calculateBreakdownVectors` (`functions/shared/core/breakdown.js`) calcula el
  residual por periodo como `max(0, original − asignado)`: doce meses en flujos, un valor en
  posiciones. Cada sección adapta sus documentos a vectores; no repite la regla.
- **Breakdown vs Add item:** Breakdown transforma una estimación existente (conserva su ID como
  residual) y Continue breakdown consume ese residual. Add item incorpora un elemento independiente y
  no lo consume. Ninguna operación convierte un simple en detallado como efecto de crear o editar.
- **Contrato estructural:** un simple representa toda la categoría y es su único ítem activo
  (`simpleCategoryViolation`, compartido por Functions y validadores). Un residual es un ítem
  `detailed` con `isUnclassified`; `unclassifiedLevel` distingue el residual de categoría
  y el de un ítem o subcategoría; ambos se llaman **Unclassified** en la interfaz y los gráficos, y el
  de subcategoría conserva ID y `subcategoryId` del origen. No existe un ítem "General": la estimación
  de una subcategoría se crea directamente como Unclassified de nivel `subcategory`, y ninguna lógica
  se decide por el nombre del ítem. Los IDs de taxonomía `*_other` se conservan, pero su etiqueta no
  presenta simples ni residuales. Una estimación agregada no se vincula a una hipoteca: se vinculan
  los ítems concretos tras el breakdown. No se añade ningún campo nuevo: en A/L/I el nivel no se deduce de la
  ubicación (no hay subcategoría sintética), por lo que el campo existente es el único discriminador.
  En Expenses el nivel ya es derivable de `subcategoryId`; la unificación final del contrato decide si
  se conserva el campo o se deriva.
- **Qué se desglosa:** en A/L/I solo un Simple total o un residual (`isUnclassified`) admite
  breakdown, como en Expenses; cualquier otro ítem es concreto y se edita, y Add item es aditivo. Lo
  hace cumplir el servidor (`breakdownKnownItems`) y el cliente (`useItemBreakdown.status`).
- **Alta de categoría:** habilitar una categoría de A/L/I crea su Simple total a cero en la misma
  transacción (`setPositionCategories`), como `addExpenseCategory`; no existe estado «habilitada sin
  ítem» ni creación diferida. Un simple no admite vínculos ni modelo propio: sus formularios ocultan
  los vínculos y conservan el ownership.
- **Bloqueos:** un simple al que otra sección referencia (portfolio↔dividendos, inmueble↔alquiler,
  hipoteca↔gasto) no admite breakdown hasta desvincularlo explícitamente; un ítem con modelo
  especializado (`detail`) no es desglosable. Sin conversión de modelos.
- **Ownership y scope:** el breakdown hereda el ownership del origen y solo se ofrece con scope all;
  Add item mantiene el comportamiento actual.
- **`manualValue`:** retirado del modelo, sin compatibilidad con contratos anteriores. La configuración
  de categorías de A/L/I solo guarda `enabled`; la estimación simple de una categoría es un documento
  `simple` y su edición es una actualización de ese documento (no existen
  `setSimplePositionValue/Ownership`). Todo ítem guarda su `entryMode`. La migración se ejecutó en
  producción (tres workspaces limpios) y se retiraron su script, la capa de compatibilidad y la
  tolerancia a documentos anteriores. Los consumidores de claves de subcategoría del histórico solo leen los meses ya escritos
  con `buildPositionMonth`; el mes abierto adopta la nueva clave (`*_other`) en la siguiente mutación.
- **Strategy (corrección aprobada; ver nota de contabilidad):** `buildStrategyStartingPosition` mapea el saldo
  inicial por subcategoría. Una estimación simple de investment, real_estate o business se guardaba
  bajo la clave de la categoría, que el mapa no conoce, de modo que Strategy la ignoraba. Ahora vive en
  `investment_other` (→ `other`), `real_estate_other` (→ `realEstate`) o `business_other`
  (→ `businessEquity`) y se incluye en el saldo inicial. Es más coherente, pero cambia el punto de
  partida de Strategy para esos usuarios. Aprobado; verificado que cada importe cuenta una sola vez
  (`strategy-simple-estimate.test.js`).
- **Fixtures y seeder:** `validateModelFixture` (`functions/shared/positions/fixture-validation.js`)
  valida el contrato estructural común de A/L/I y el seeder del demo falla si un fixture lo incumple.
- **Fuera de alcance:** Expense Tracker, reconciliación, modelos especializados, fórmulas, Progress,
  Strategy y Milestones.

### Expense Tracker — Activación y registro selectivo

- **Estado:** implementado en Fase 3; revisión funcional/visual de la entrega antes de Fase 4.
- **Configuración:** Expense Tracker centraliza Manage tracking y usa `enabledSubcategories`.
  Planning no carga preferencias ni ofrece acciones de configuración del seguimiento. Las
  preferencias pasan a server-owned dentro de la frontera existente del modelo. Tracker solo
  activa gastos que ya existen en Planning: no crea General, categorías ni breakdowns (modelo
  funcional fase 1 del refactor; el rediseño de Manage tracking es fase 2). Activar/desactivar ítems
  existentes no reconstruye el año.
- **Resumen:** mismo periodo, conjunto de ítems y scope; la ausencia de snapshot se distingue de un
  estimado numérico a cero y no se reinterpreta desde el modelo vigente.
- **Registro:** respuesta confirmada del callable con fechas ISO hidratadas en cliente; no lectura
  adicional después del commit. Correcciones históricas conservan identidad y decisión.
- **Alcance:** no nuevos gates Pro, colecciones, triggers ni formatos alternativos. La entrega de
  Monthly Summary se documenta en la decisión siguiente.

### Monthly Summary — Selección directa del origen por ítem

- **Estado:** implementado (Fase 2 y corrección posterior); sustituye a Monthly Review. Pendiente de
  revisión visual.
- **Decisión:** Planned y Tracked son selectores independientes por ítem (`model`, `tracked`,
  `combined`); siempre queda uno activo. Las selecciones forman un borrador local y temporal (no un
  estado funcional): Save changes envía solo las decisiones modificadas en una operación y Discard lo
  descarta; no se escribe si no hay diferencias. Se avisa antes de salir o cambiar de mes con cambios
  sin guardar. Los gastos se agrupan por categoría, subcategoría e ítems (una subcategoría expandida a
  la vez, Mixed sources si difieren).
- **Cálculo:** snapshots del periodo y reconciliador compartido. Total planned, Effective expenses y
  Difference from planning cubren los mismos ítems y el scope de miembro.
- **Concurrencia y cero:** `setReconciliation` mantiene valores esperados, generados desde el estado
  persistido y limitados a los ítems relevantes. Un fallo conserva el borrador para reintentar; un
  conflicto real informa y permite recargar el mes sin perder selecciones. Tracked sin registros se
  confirma al guardar; se elimina la acción por lotes.
- **Alcance:** el selector de mes del Tracker no ofrece meses futuros. Sin cambios de backend,
  esquema ni navegación.

### Expense Tracker — Selección del origen sin revisión y correcciones parciales

- **Estado:** implementado (Fase 1 de simplificación); Monthly Summary visual queda para Fase 2.
- **Decisión:** `reconciliation[itemId]` persiste solo `decision` (`model | tracked | combined`) como
  selección del origen del gasto efectivo. Se eliminan `status`, `reviewedAt`, `reviewedBy`, pending,
  contadores de revisión y la reconfirmación tras modificar registros. Se mantienen `schemaVersion: 2`,
  la precondición optimista de `setReconciliation` y la confirmación explícita de cero.
- **Histórico:** Planning solo afecta al mes corriente y futuros. Tracker puede corregir cualquier mes
  pasado, con o sin `positionStatus: 'closed'`, y rechaza meses futuros. Cada mutación declara sus
  `affectedItemIds`; `applyTrackingMonth` recalcula solo esos ítems desde el snapshot y recomputa
  agregados, sin reconstruir el año. Las referencias históricas se validan contra el snapshot.
- **Consecuencia:** sin migración ni compatibilidad: no existen documentos de Tracker previos que
  preservar. `refreshFinancialYearTrackingMonth` se elimina por no tener consumidores. La edición
  directa de Assets, Liabilities, Income o gasto planificado histórico pertenece a Progress.

### ALIE — Acciones de gestión en el menú de la fila y `deleteSubcategory`

- **Estado:** implementado.
- **Decisión:** las acciones de gestión de un elemento persistido (Edit, Break down, Archive, Restore,
  Delete) viven en el menú de su fila, con un orden y una disposición comunes; los formularios solo
  conservan Cancel y Save. Archive se confirma siempre. Retirar un ítem de un borrador es
  «Remove from breakdown», distinto de Delete. Detalle en `DESIGN_SYSTEM.md` (Acciones de gestión).
- **Expenses:** Unclassified se trata como un ítem normal (Archive y Delete incluidos); el backend ya
  rechaza el borrado con tracking o revisión y el archivado de gastos vinculados a hipoteca.
- **`deleteSubcategory`:** nueva operación de Expenses, simétrica a `deleteCategory` y con sus mismas
  validaciones, que borra también los ítems archivados de la subcategoría (ver `DATA_MODEL.md`). En una
  fila de un único ítem solo se ofrece Delete item.
- **Excepción conocida:** en el detalle de una categoría simple de Expenses, Delete actúa sobre la
  categoría entera (como ya hacía el formulario) y se etiqueta «Delete category».

### Contratos persistidos — Retirada de retrocompatibilidades

- **Estado:** implementado tras la auditoría de datos de producción (2026-12-07).
- **Real Estate:** `schemaVersion: 2` es el único contrato; v1 se eliminó (sin documentos ni
  productores).
- **Strategy:** `investmentMix` solo distribuye capital; las rentabilidades siguen D-019. What If es independiente:
  usa los defaults centrales (rentabilidades de `investmentTypeDefinitions`, inflación, Cash de los
  modelos reales y la deuda modelada de mayor interés) y no lee ningún ajuste de Strategy. Las
  rentabilidades configuradas por el usuario no se modifican. Las nuevas escrituras no incluyen rentabilidades en `investmentMix`.
- **Achievements:** `status` explícito obligatorio; la ausencia no equivale a conseguido.
- **`valueSource`:** explícito en todo modelo controlador; la lectura rechaza ausente o desconocido.
  Solo la creación aplica el default `model`.
- **Scripts de transición** (`normalize-expense-model`, `reset-expense-tracker`) retirados; se
  conservan `cleanup-users-workspaces` y `seed-demo`.
- **Se mantienen:** `financialYears` históricos v1 y su `source` por subcategoría (periodos
  cerrados), `necessity: null` en gastos no editados y los validadores que rechazan contratos
  obsoletos. Retirados tras borrar el demo antiguo (2026-12-07): `legacyMix` y la lectura de
  `valueSource` ausente; véase [`plans/completed/post-refactor-cleanup.md`](plans/completed/post-refactor-cleanup.md).

### Demo — Retirada de la instancia, conservación de la infraestructura y nuevo demo

- **Estado:** instancia antigua borrada de producción (2026-12-07). El 2026-12-15 se regenera el
  demo desde cero y `DEMO_ACCESS_ENABLED` pasa a `true`; el seed en producción queda pendiente de
  autorización explícita.
- **Decisión:** se retira la instancia anterior de `worthward_demo`, no el concepto. No se mantienen
  retrocompatibilidades para el demo antiguo ni se parchean fixtures: el seeder solo acepta
  fixtures canónicos. La infraestructura (ID reservado, guards, Rules, Functions, seeder,
  validadores, onboarding y traducciones) se conserva.
- **Nuevo demo:** workspace compartido de una pareja con cinco años completos (2022–2026), generado
  de forma determinista con los builders y validadores canónicos (`functions/scripts/lib/demo-fixture.mjs`)
  y con la fecha de referencia `2026-12-15`.
- **Consecuencia:** `DEMO_ACCESS_ENABLED` (en `src/domain/access/demo-workspace.js`) es el único
  interruptor de la oferta del demo; véase [`operations/DEMO.md`](operations/DEMO.md).

### Vínculos financieros ALIE — Relationship ≠ Automation

- **Estado:** D1–D6 aprobadas (2026-12-12); Fases 1, 2 y 2.1 implementadas, el resto en
  [`plans/active/alie-financial-links.md`](plans/active/alie-financial-links.md).
- **Decisión:** una única referencia canónica por relación (Property–Rental 1:N con la referencia en
  Income); `portfolioIncomeSync` y `mortgagePaymentSync` separan la automatización; vincular es Free
  y automatizar conserva Pro; desconectar Sheets conserva la relación.
- **Contrato:** [`DATA_MODEL.md`](DATA_MODEL.md#vínculos-financieros),
  [`FINANCIAL_ENGINE.md`](FINANCIAL_ENGINE.md#hipoteca).

### Your Strategy — Monte Carlo sobre el motor determinista

- **Decisión:** la simulación Monte Carlo reutiliza la recurrencia mensual y los criterios Freedom de
  Your Strategy y solo aleatoriza el crecimiento de las inversiones (lognormal independiente por tipo
  de activo y mes). Se calcula bajo demanda en el cliente y solo se persisten las volatilidades del
  escenario.
- **Motivo:** evitar un segundo motor financiero que diverja del determinista.
- **Consecuencia:** un cambio en la recurrencia o en Freedom afecta a ambas vistas; la equivalencia
  con volatilidad cero está fijada en `test/domain/financial/monte-carlo.test.js`. Correlaciones,
  inflación estocástica y fase de retiradas quedan fuera de alcance. Ver
  [`FINANCIAL_ENGINE.md`](FINANCIAL_ENGINE.md#monte-carlo).

### Financial Freedom — Available Wealth bruto

- **Estado:** aprobada (2026-12-24); implementación en curso según
  [`plans/active/unify-freedom-available-wealth.md`](plans/active/unify-freedom-available-wealth.md).
  Hasta que termine la fase 3 de ese plan, el código aún resta pasivos.
- **Decisión:** Freedom deja de usar patrimonio invertible neto. Pasa a
  `Available Wealth = Cash + Investments + Rental property + Land + Other investment real estate` y
  `Financial Freedom (years funded) = Available Wealth / annual Cost of Life`. No se descuenta ningún
  pasivo (hipotecas de inmuebles de inversión, préstamos y tarjetas incluidos). Se mantienen los
  mismos activos elegibles que ya contaba Freedom: la vivienda habitual y Business equity siguen
  fuera, y no se amplían categorías.
- **Motivo:** las cuotas de deuda ya son salidas de caja dentro del Cost of Life y la estrategia ya
  modela su amortización y el destino de las cuotas liberadas (Settings → Debt payments). Restar
  además el saldo mezclaba la deuda descontada con las cuotas presentes en el denominador. El
  usuario no se supone liquidando todos sus pasivos al vivir de sus activos.
- **Cash:** sigue contando (ya lo hacía). Es un activo que da libertad; en una jubilación crece a su
  retorno de Settings, así que una cartera con mucho Cash lo hace visible en el gráfico de
  Retirement. No hay interruptor «incluir cash»: quien lo considere fondo de emergencia sobrescribe
  el Starting portfolio. El mismo Cash cuenta también en Safety, como hasta ahora.
- **Simplificación documentada:** Available Wealth es patrimonio bruto monetizable, no patrimonio
  neto, ni liquidez inmediata ni valor realizable garantizado. No modela la venta de activos no
  líquidos, la cancelación de hipotecas al vender, costes ni impuestos.
- **Retirement Sustainability:** su Starting portfolio vinculado es exactamente el Available Wealth
  nominal que Freedom proyecta en el mes de transición, con el mismo Cost of Life. Los pagos de deuda
  siguen dentro del gasto; no se vuelven a restar del capital.
- **Consecuencia:**
  - Net Worth (assets − liabilities), Debt, pasivos, pagos de deuda, flujos e históricos no cambian.
  - Como Available Wealth = neto + pasivos descontados, es siempre ≥ el valor anterior: ningún logro
    Freedom `achieved` deja de cumplirse ni se borra. Algunos usuarios cruzarán el umbral y recibirán
    un logro `pending` al abrir la app. No se reescriben periodos cerrados ni se persisten
    indicadores derivados, así que no hay migración de datos.
  - La proyección determinista y Monte Carlo leen el mismo Available Wealth bruto de cada mes; el
    ajuste «principal amortizado» desaparece de Freedom. Amortizar principal no aumenta Available
    Wealth; las cuotas liberadas que se ahorran sí, porque van a Cash o inversión.
  - Debt payments: la reducción de Cost of Life en modo `save` sale de las cuotas del modelo de deuda,
    sin comprobar que estuvieran en los gastos registrados. No se reconcilia ni se corrigen datos;
    Settings → Debt payments avisa de la limitación.
  - La copia de la fórmula neta de `demo-fixture.mjs` queda pendiente de actualizar (solo afecta al
    demo).
- **Contrato:** [`FINANCIAL_ENGINE.md`](FINANCIAL_ENGINE.md#métricas-base) y
  [`PRODUCT.md`](PRODUCT.md).

### Quick start — Estructura configurada frente a datos proporcionados

- **Decisión (2026-12-19):** los ceros de plantilla llevan `valuePending: true` en su ítem; guardar el
  ítem lo elimina. El estado del módulo decide el progreso de la guía inicial; Home muestra igualmente
  sus cards a cero mientras la sección sea solo plantilla.
- **Motivo:** el contrato anterior no distingue un cero por defecto de un cero tecleado, y comprobar
  `total > 0` descartaría ceros válidos. La marca vive en el propio ítem: no hay estado de onboarding
  paralelo que desincronizar ni migración (ausente = proporcionado).
- **Consecuencia:** Blank workspace y los workspaces existentes no cambian. Ver
  [DATA_MODEL.md](DATA_MODEL.md).

### Snapshots mensuales autosuficientes

- **Decisión (2026-12-17):** cada mes de `financialYears` registra vínculos, ownership, capital
  original de hipotecas y estado por módulo; ninguna lectura histórica consulta el modelo vigente.
  Contrato en [`DATA_MODEL.md`](DATA_MODEL.md#financialyearsyyyy).
- **Motivo:** vincular, desvincular o reclasificar hoy cambiaba el Financial Freedom de meses
  cerrados.
- **Consecuencia:** sin compatibilidad de lectura. Los datos anteriores se migran una vez con un
  mapeo revisado por el usuario
  ([procedimiento](operations/SNAPSHOT_CONTRACT_MIGRATION.md)). No se persisten indicadores derivados.

### Retirement sustainability — motor determinista basado en necesidades

- **Estado:** aceptada e implementada (fase 2; sustituye al motor de retirada sobre Available Wealth).
- **Decisión:** Retirement Sustainability es una sección independiente de Plan que financia los gastos
  de la jubilación en este orden: ingresos de jubilación → venta de inversiones (proporcional entre
  clases) → cash → Funding Shortfall. Separa la Investment portfolio (stockMarket, fixedIncome, crypto,
  other; sin cash, inmuebles de inversión, vivienda ni negocio), la Cash reserve (retorno propio, nunca
  negativa), los ingresos (dividendos netos, alquileres, pensión del Estado y otros, con inicio, fin
  opcional y crecimiento propios; sin salarios) y los gastos (Cost of Life recurrente más cuotas
  contractuales de deuda, que terminan durante la jubilación). Los parámetros se guardan
  por escenario de Retirement (ver Escenarios guardados), nunca los resultados; cada valor sigue el
  modelo o la proyección salvo que el usuario lo fije, y «Reset» lo vuelve a enlazar.
- **Total Return:** el retorno de cada clase = Net Dividend Yield + Capital Appreciation. El motor paga
  los dividendos como ingreso y solo aplica la apreciación; vender un x % de una clase reduce x % de sus
  dividendos futuros. Dividendo inicial = yield × valor proyectado de la clase a la jubilación
  (opción A). El dividendo por participación crece con su propio **Dividend Growth Rate**, por defecto
  enlazado a la Capital Appreciation de la clase (editable y reseteable): mientras coincidan, el yield
  sobre el valor y el Total Return se mantienen; si difieren, el yield evoluciona y el Total Return es
  solo la hipótesis inicial. Los dividendos sin activo vinculado son un ingreso manual que las ventas
  no reducen y se marcan como no asignados.
- **Dividendos netos y brutos:** el Total Return y el yield son brutos; el dividendo que se cobra es
  neto. El impuesto es el tipo resuelto de Your Strategy (D-017, ver abajo), y el dividendo inicial de
  Retirement es `valor de la clase · yield bruto · (1 − tipo)`. El yield se calcula sobre el valor de
  toda la clase, no de un portfolio.
- **Excedente:** cuando los ingresos superan los gastos, el excedente va a la Cash reserve (por
  defecto) o se reinvierte en la cartera de forma proporcional, a elección del usuario.
- **Fiscalidad y política de retirada (fase 2B):** las ventas tributan con un tipo único sobre la
  plusvalía positiva realizada de cada clase (defecto ilustrativo 25 %, editable, 0 % válido) y el
  Cost Basis es una estimación editable (plusvalía latente por clase por defecto: renta variable 40 %, renta fija 5 %, crypto 60 %, otros 30 %): no hay coste de
  adquisición fiable (los holdings traen coste medio en moneda local y convertirlo al cambio de hoy
  daría una plusvalía engañosa) y el Financial Model no tiene ese campo (añadirlo sería un cambio de
  contrato persistido). Tasa objetivo de retirada (defecto 4 %, 0–10 %): techo flexible de ventas
  brutas; el cash completa la necesidad y, si no basta, se vende por encima del techo.
- **Cost Basis y rentas:** las rentas reinvertidas durante la acumulación se suman a la base (D-017).
- **Monte Carlo de la jubilación (2026-12-26):** reintroducido sobre este motor. Solo es aleatoria la apreciación del
  capital; parte de la posición determinista o manual y no se combina con el Monte Carlo de Your Strategy. Éxito =
  todos los años financiados. El dividendo por participación crece siempre a su ritmo, por lo que se eliminan
  `dividendMode` y `dividendDownsideSensitivityPercent`. Pendientes: simulación conjunta con la acumulación,
  correlaciones, inflación estocástica y retirada dinámica.
- **Redistribución inicial (2026-12-26):** la cartera puede cambiar de composición una sola vez, al empezar la jubilación.
  Es una transformación del estado inicial, no un motor nuevo: las ventas tributan con la regla existente, el impuesto
  sale de la propia cartera y el objetivo se cumple después de impuestos. Los pesos se guardan con las demás
  hipótesis. Quedan fuera los rebalanceos periódicos y el ajuste gradual del riesgo.
- **Escenarios guardados (2026-12-26):** documento propio (`retirementScenarios`), independiente de Your Strategy y con
  sus mismas reglas: Pro, 10 escenarios, guardado inmediato y demo en memoria. Las hipótesis siguen separadas por miembro
  porque sus importes dependen de lo que posee cada scope. La referencia a un escenario de Your Strategy eliminado
  detiene la proyección en lugar de pasar al activo, que cambiaría las cifras sin aviso.
- **Contrato:** `docs/FINANCIAL_ENGINE.md` § Retirement sustainability.

### D-017 — Apreciación e Investment Income Yield en Your Strategy

- **Estado:** sustituida por D-019 (2026-12-26).
- **Hallazgo confirmado en el código:** la capacidad de ahorro es `availableIncome − costOfLife` y
  `availableIncome` suma todos los ingresos × `disposablePercentage`, incluidas las rentas de
  inversión. Esa parte se invertía según la asignación y, además, el retorno de la clase (Total Return)
  ya incluía el yield: se contaba dos veces. La parte reinvertida (`1 − disponible`) nunca estuvo en la
  capacidad de ahorro y solo crece por el retorno, así que no se duplicaba.
- **Decisión:** el motor crece con `Total Return − Yield × Available Share`. Persistencia:
  `investmentReturns` es el Total (ancla). Default total return es un único número sin yield ni
  impuesto; con Financial model return (renta variable y renta fija) el yield procede del modelo de
  Income y se muestra la rentabilidad tras impuestos. Solo se vinculan dividendos con su portfolio y
  alquileres con su inmueble. Interés, distribuciones y rentas sin vínculo no ajustan nada y se avisan.
  Los inmuebles con modelo de valoración no se ajustan.
- **Consecuencia:** las cifras de Your Strategy, Plan, Home, Milestones y Monte Carlo bajan para quien
  tenga rentas disponibles vinculadas; sin ellas no cambian. Un retorno efectivo negativo ya no se
  convierte en cero. Contrato en `docs/FINANCIAL_ENGINE.md` § Contrato de rentabilidad.
- **Impuesto sobre la renta y yield (revisión):** el Total Return se lee bruto; la renta del modelo
  es neta. `dividendTaxPercent` (renta variable y renta fija; 0 por defecto, campo opcional aditivo, solo
  con Financial model return) convierte el yield neto del modelo en bruto (`neto / (1 − tipo)`), la
  apreciación es `Total − yield bruto` y el crecimiento efectivo es `apreciación + yield neto · (1 −
disponible)`. Se elimina el yield manual `investmentYields` (migración de los escenarios guardados,
  sin ejecutar contra producción sin autorización). En Default Retirement parte con yield 0. Se acepta
  el solape residual entre dividendos de Income y el Default total return. Con tipo 0 las cifras de
  modelo no cambian; cambian las de Strategy, Plan, Home, Milestones y Monte Carlo en los escenarios
  que tenían yield manual o por defecto.
- **Tipo leído de las carteras (revisión, 2026-12-26):** sin tipo propio, el impuesto de renta
  variable y renta fija se calcula con los dividendos brutos y netos de las carteras sincronizadas
  vinculadas al tipo (ponderado por bruto y extrapolado al resto de dividendos vinculados del tipo); sin
  cartera, 25 % por defecto. El usuario puede fijar su tipo (0 incluido) y volver al enlazado. Los
  dividendos manuales se tratan como netos. Retirement usa el mismo tipo. Cambia las cifras de los
  escenarios con Financial model return que no tenían tipo propio.
- **Pendiente:** la renta no vinculada puede seguir solapando; la capacidad de ahorro se mantiene
  constante en la acumulación.

### D-018 — Rentas de inversión vinculables a cualquier activo que las pague

- **Estado:** aceptada e implementada (2026-12-26). Amplía los vínculos D1–D6 y su exclusión de
  Cash–Interest.
- **Decisión:** dividendos, intereses, cupones, distribuciones y otras rentas de `investments` se
  vinculan al activo de inversión que las paga; los intereses, también a una cuenta de Cash. Un activo
  puede pagar varias rentas y todas admiten porcentaje de reinversión. Google Sheets sigue
  sincronizando solo dividendos, y un dividendo sincronizado es el único de su portfolio.
- **Motivo:** el límite a dividendos venía de Google Sheets, no de una regla financiera, e impedía saber
  qué capital genera cada renta.
- **Consecuencia:** se reutiliza `portfolioAssetId`, sin migración; la relación del activo pasa de
  `dividendIncomeId` a `investmentIncomeIds`, así que cliente y Functions se despliegan juntos.
  Contrato en [`DATA_MODEL.md`](DATA_MODEL.md#vínculos-financieros).

### D-019 — Un único modelo de flujos para Your Strategy y Retirement

- **Estado:** aceptada, implementada y publicada (2026-12-26), con los escenarios guardados migrados a la versión 3.
- **Decisión:** el ahorro deja de ser un importe fijo y se calcula cada mes desde ingresos, reinversión,
  gastos y cuotas. Un solo contrato de rentabilidad por activo sustituye a Default y Financial model
  return. Reglas y fases en
  [`plans/completed/dynamic-strategy-model.md`](plans/completed/dynamic-strategy-model.md).
- **Consecuencia:** sustituye a D-017 y a la regla de cuotas liberadas al terminar la última deuda. Contrato en
  [`FINANCIAL_ENGINE.md`](FINANCIAL_ENGINE.md#your-strategy).
- **Ajustes aprobados (2026-12-26, posteriores a la publicación):** el impuesto solo se aplica a la renta con bruto
  conocido y no mueve la apreciación; el 25 % estimado queda solo para la apreciación sugerida, de modo que las
  proyecciones sin cartera sincronizada no suben por tener menos datos. En Retirement, los intereses de Cash financian
  los gastos y el Cost of Life manual no puede ser inferior a las cuotas abiertas. Las incidencias se muestran en un
  único contenedor. La línea Current path pasa a llamarse
  Without new contributions, con una explicación junto al gráfico: muestra lo que aporta ahorrar, no una ventaja de la
  estrategia elegida. Sin cambios en el esquema guardado.

## Decisiones pendientes

### D-013 — Owner permanente y retirada de miembros con ownership al owner

- **Estado:** aceptada e implementada (sustituye las propuestas de transferencia de owner y de
  resolución de ownership).
- **Decisión:** el owner es permanente y solo puede eliminar el workspace. Cuando un miembro sale, es
  expulsado o elimina su cuenta, todo su ownership vigente pasa automáticamente al owner; los
  porcentajes de los demás y los importes no cambian, y el histórico cerrado se conserva.
  `formerMembers` solo conserva el nombre para identificar ese histórico.
- **Consecuencia:** una única operación (`removeWorkspaceMember`); sin previsualización, estados
  intermedios ni ownership pendiente. Eliminar la cuenta elimina los workspaces propios, también los
  compartidos.

### D-014 — Límite de elementos del modelo en Free

- **Decisión (2026-12-15):** un workspace Free admite hasta 100 elementos entre activos, pasivos,
  ingresos y gastos; Pro no tiene límite. Perder Pro no borra ni bloquea la edición de lo que exceda.
- **Motivo:** cada elemento es un documento que se lee al abrir la app; el límite acota el uso
  desproporcionado y diferencia Pro. Ver [ACCESS_CONTROL.md](ACCESS_CONTROL.md).

### D-015 — Learn público en la landing

- **Decisión (2026-12-20):** además del Learn contextual de la app, la landing publica una biblioteca
  de educación financiera para adquisición orgánica, con páginas estáticas en `/learn/<slug>/`.
- **Consecuencia:** sus simuladores importan `functions/shared/`; no existen fórmulas propias de la
  landing. Sustituye a la página provisional `/learn/net-worth/`, redirigida a `/learn/`.

### D-016 — Visibilidad de Learn en buscadores y asistentes de IA

- **Decisión (2026-12-20):** Learn se optimiza con HTML prerenderizado, JSON-LD centralizado
  (`Article`, `WebApplication`, `BreadcrumbList`, `CollectionPage`), `sitemap.xml` y `llms.txt`
  generados desde el registro de artículos, y robots.txt abierto a los rastreadores de búsqueda.
- **Límites:** sin fechas, autores, revisores ni métricas inventados (`published`/`updated` solo con
  valores reales); sin FAQ artificial; sin cambios en la política de rastreadores de entrenamiento;
  `llms.txt` es experimental.
- **Operación:** `docs/operations/LEARN_SEO.md`.

### P-001 — Solo lectura de workspaces adicionales o compartidos

- **Implementado:** ciclo de suspensión Pro de D-011, con escritura ordinaria manual permitida.
- **Requisito histórico:** workspaces adicionales y compartidos del owner pasarían a solo lectura.
- **Implicación:** adoptar el requisito histórico exige cambiar capacidades, UX, Rules/Functions y
  tests; no es una corrección documental.
- **Estado:** pendiente de confirmación funcional. Hasta entonces, la documentación operativa refleja
  la implementación.

### P-002 — Gestor de paquetes raíz

- **Estado:** cerrada (2026-12-13). La raíz usa Yarn con `yarn.lock` como único lockfile, igual que
  `src-capacitor/`; `functions/` conserva npm y su `package-lock.json`.
- **Motivo:** npm sincroniza `yarn.lock` al auditar o instalar, por lo que dos lockfiles raíz podían
  divergir sin aviso. Se retiró `package-lock.json` de la raíz.

### P-003 — Roadmap vigente

- **Estado actual:** el documento histórico mezcla fases completadas, propuestas obsoletas y trabajo
  potencial.
- **Decisión pendiente:** identificar compromisos futuros reales antes de crear `ROADMAP.md`.
- **Consecuencia:** el repositorio no presenta propuestas antiguas como roadmap activo.
