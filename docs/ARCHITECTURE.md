# Arquitectura

## Alcance

Referencia de la arquitectura implementada. Los contratos persistidos están en
[DATA_MODEL.md](DATA_MODEL.md), las fórmulas en [FINANCIAL_ENGINE.md](FINANCIAL_ENGINE.md) y la
autorización en [ACCESS_CONTROL.md](ACCESS_CONTROL.md).

## Vista general

```text
Vue page/component
        |
        v
Pinia store / composable
        |
        v
Firebase service -----------------> Auth / Firestore / callable
        |                                      |
        v                                      v
src/domain                       functions/features
        \                            /
         +---- functions/shared ----+
```

La SPA, Functions y dominio compartido usan JavaScript ES Modules. `@` resuelve a `src/`.

## Responsabilidades

- **Pages:** ensamblan rutas y coordinan stores; no deberían contener cálculos financieros puros.
- **Components:** encapsulan presentación e interacción local, sin conocer el esquema completo de
  Firestore.
- **Composables:** comportamiento Vue reutilizable sin asumir persistencia global.
- **Stores:** caché, loading/error, listeners y coordinación de servicios.
- **Services:** traducen operaciones de aplicación a Auth, Firestore o callables.
- **Domain:** cálculos deterministas y validación sin Vue ni acceso remoto.
- **Config:** IDs estables, categorías, temas y definiciones compartidas por la UI.
- **Functions features:** límites privilegiados, integración externa, triggers y schedules.
- **Functions shared:** dominio portable sin Firebase, Vue, estado remoto ni IDs de workspace.

`functions/shared/README.md` contiene el contrato local de ese motor.

## Estado y sesión

`services/auth.js` observa Firebase Auth. El router espera a que la sesión se resuelva antes de
proteger `/home`; un redirect local seguro permite regresar a la ruta solicitada.

`AppLayout` coordina el workspace activo, stores y gates de ruta. Los stores de modelo cachean por
workspace/categoría y exponen `reset()`. `financial-years-store` mantiene una suscripción en tiempo
real al workspace/año activo. Las suscripciones al Financial Model (`model-subscriptions.service.js`)
escuchan metadatos para recibir la confirmación del servidor de una caché vacía, aceptan una caché no
vacía (uso offline) y solo reenvían cambios de datos o de estado asentado, de modo que un evento solo
de metadatos no recalcula el plan. Cambiar de workspace debe rebindear o limpiar todo estado dependiente.
El store de workspaces mantiene también una suscripción de membership para que los cambios de
entitlement del owner lleguen a miembros. El reloj de entitlements considera vencimientos de cuenta
y workspace; una ruta Pro renderiza alternativamente su página o el bloqueo, nunca ambos.

## Lecturas y escrituras

### Carga en el cliente

Cada dato se carga y se mantiene con una sola suscripción, y su primer resultado es la carga inicial:

- secciones del modelo: `subscribeModelSection`;
- `financialYears` y el mes del Tracker: `stores/live-document.js`. El store de años pide
  `ensureFinancialYear` solo cuando el servidor confirma que falta el mes abierto;
- workspaces: el listener se abre antes de la consulta inicial, que así lo comparte.

Las suscripciones siguen abiertas al salir a Home o Account. Se cierran al cambiar de workspace o de
usuario y cuando el workspace desaparece de la lista. Recuperar el foco no recarga nada.

Las callables leen solo lo que usan: el Tracker lee un ítem al registrar y ninguno al editar o borrar
(la revisión mensual lee todos), y las mutaciones leen el mes del Tracker del mes abierto, salvo el
borrado de gastos, que comprueba todo el histórico.

### Modelo financiero

Assets, liabilities, income y expenses se leen desde colecciones `model*`. Sus mutaciones pasan por
la callable `mutateFinancialModel`, que valida membership/capacidad y actualiza atómicamente el
documento fuente y el año financiero afectado.

En Expenses también ejecuta `setupExpenses`, `addExpenseCategory`,
`saveExpenseCategoryConfiguration`, `breakdownExpense`, `archiveExpense` y `restoreExpense`.
Onboarding confirma categorías a cero; el configurador confirma el borrador completo de una
categoría, sus breakdowns y la proyección en una transacción. Breakdown comparte cálculo y estado
esperado del preview mediante
`functions/shared/expenses/planning.js`. La taxonomía portable vive en
`functions/shared/expenses/categories.js` y la SPA la reexporta, sin duplicar IDs.

La misma callable ejecuta la transición limitada de autoridad `model`/`manual`. La resolución
portable vive en `functions/shared/billing/model-management.js`; Functions lee siempre el
entitlement del workspace. Billing y trial proyectan `lastProEndedAt` para que cálculos y rebuilds
usen una fecha de suspensión autoritativa sin escribir masivamente cada modelo.

### Creación de workspace

`createWorkspace` acepta `initialization`: `blank` (por defecto) o `quick_start`. La plantilla vive en
`functions/shared/workspaces/quick-start.js` y `functions/features/workspaces/quick-start.js` la
escribe en la misma transacción que el workspace (ítems, `modelConfig`, `expenseTracking` y el mes
abierto), con los validadores y la proyección de las mutaciones ordinarias. Después es un workspace
normal.

### Proyección anual

`mutateFinancialModel`, la planificación de Expenses y la sincronización de portfolios comparten una
única primitiva, `applyModelToOpenMonth` (`financial-years/projection.js`, con `readOpenMonthSources`
en `financial-years/service.js`): crea el mes abierto si falta y refresca solo las secciones
afectadas, en la misma transacción que la fuente. No hay triggers de Firestore. `ensureOpenMonth`
(callable `ensureFinancialYear`) solo crea el mes cuando falta y nunca modifica uno existente.
La sincronización de un portfolio
actualiza activo, ingreso de dividendos y mes abierto atómicamente (`financialProjectionDirty` y
`pendingSections` ya no se leen; un documento antiguo los conserva hasta que una sincronización real los
descarta o la transición de datos los elimina). `mutateExpenseTracking` actualiza fuente mensual y proyección en una
transacción, usando el mismo reconciliador puro que el builder anual; ya no hay trigger de Tracker.
Cada operación pasa sus `affectedItemIds` a `applyTrackingMonth`, que corrige solo esos ítems del
snapshot mensual. Ningún código de producción materializa un año completo; los tests usan
`test/support/financial-year-fixture.js`.
El schedule mensual cierra posiciones observadas. Los clientes solo leen `financialYears`.

Monthly Summary usa `functions/shared/expenses/review.js` para seleccionar ítems relevantes y adaptar
snapshots al reconciliador canónico, sin otra fórmula financiera; `src/domain/financial/expense-summary.js`
solo traduce Planned/Tracked a la decisión persistida y agrega totales de presentación.
La pestaña History de `ProgressPage` (`components/progress/HistoryExplorer.vue`, con
`HistoryChartCard`, `HistoryMonthChart`, `HistoryBreakdownCard` y `HistoryItemsDialog` (corrección en línea)) lee
`milestonesStore.recordedHistory` (historial leído más el registro vivo del año actual, sin
estimaciones del modelo). `src/domain/financial/history-explorer.js` construye el modelo de lectura
(estados de mes, KPI, filas, registro del ítem) con los lectores canónicos de `annual-projection.js` y
agrupa por IDs históricos estables; la presentación solo resuelve etiquetas e iconos. Las
correcciones usan `correctFinancialHistoryValue` y `refreshHistory()`.
La pestaña Record de `ExpenseTrackerPage` presenta, por subcategoría, lo registrado frente a lo planificado
con `src/domain/financial/expense-tracker-cards.js`, que agrupa `expenseTrackerSummary` (planned del
snapshot mensual de `financialYears`, recorded de los registros, ámbito de miembro) sin fórmulas
propias. Las tarjetas incluyen las subcategorías activas y las que tienen registros en el mes; el
historial se abre en `ExpenseTrackingRecordsDialog`, que muestra las entradas que recibe (otro punto
de entrada podría filtrarlas por subcategoría o ítem) y se oculta mientras se edita o elimina un
registro en lugar de apilar diálogos.
Home resume el mes actual en `ExpenseTrackerSummaryCard` con `trackerMonthOverview`
(`expense-tracker-cards.js`): solo subcategorías con tracking activo, vía `expenseTrackerSummary`; sin
registros no se muestra un cero confirmado. `enabledTrackingSubcategoryIds` es la única definición de
«activo y elegible» para Tracker y Home. «Record expense» navega a Tracker con `?record=<subcategoría>`,
que abre el diálogo de registro existente; en demo no se ofrece.
`ExpenseSummaryPanel` edita un borrador local (propiedad de `ExpenseTrackerPage`, solo con las
decisiones distintas de las persistidas) y lo guarda con una única llamada a `setReconciliation`
(varias decisiones y valores esperados, comparados dentro de la transacción de fuente y proyección).
Los valores esperados proceden siempre del estado persistido, nunca del borrador, y
`expenseReviewState` solo incluye el mes persistido y los ítems relevantes derivados, de modo que
cliente y backend coinciden aunque carguen el modelo o las preferencias de forma distinta. Un fallo
conserva el borrador; un conflicto real (`stale-review-preview`) avisa y ofrece recargar el mes sin
perder las selecciones, sin versiones persistidas. Los
registros se corrigen en la vista Record, no en una segunda vía de escritura.

### Proyección de Your Strategy

`useDynamicStrategy({ scenario })` es la única entrada de Your Strategy, Plan, Home y Retirement: lee el Financial Model
con `buildDynamicStrategy` (`src/domain/financial/strategy-opening.js`) y lo proyecta con `projectStrategy`
(`functions/shared/plan/strategy-engine.js`). Las páginas solo presentan sus salidas, con `strategy-view.js` y
`debt-payoff.js`. `simulation-issues.js` decide las incidencias de Your Strategy y Retirement, que muestra `SimulationIssues`, y `YearlyBreakdown`, compartido con Retirement, el
desglose anual. Reglas en FINANCIAL_ENGINE § Your Strategy.

Monte Carlo se ejecuta en el cliente, en un Web Worker (`src/workers/monte-carlo.worker.js`), sin Cloud Functions ni
APIs externas. `functions/shared/plan/monte-carlo.js` recorre la misma recurrencia (`walkStrategy`) con la misma
entrada. `useMonteCarloSimulation` gestiona ejecución bajo demanda, cancelación y reutilización en memoria, con
workspace y miembro dentro de la clave de invalidación. `StrategyMonteCarloDialog` se
carga de forma diferida. Comparte con Retirement los componentes `MonteCarlo*` de `src/components/financial/` y
`src/domain/financial/monte-carlo-view.js`, que solo selecciona, formatea y convierte salidas de los motores.

### Retirement Sustainability

Página propia (`RetirementPage`, ruta `what-if-retirement`, `requiresPro`) con componentes en
`src/components/retirement/`. `useRetirementPlan()` ensambla el plan (proyección del
escenario con `useDynamicStrategy`, referencias del modelo con `buildRetirementReference`, hipótesis del
escenario de Retirement activo y `buildRetirementPlan`); Plan lo reutiliza para su card. `useRetirementScenarios`
gestiona los escenarios guardados (`retirement-scenarios-store`, `retirement-scenarios.service` y el contrato de
`src/domain/financial/retirement-scenarios.js`) y `useRetirementPlanState` sus ediciones. Los stores de What If y de
Retirement comparten `src/stores/workspace-config.js` (carga por workspace, guardado optimista en cola, demo en
memoria): de varias ediciones seguidas del mismo documento solo se escribe la última. El motor puro está en
`functions/shared/plan/retirement-engine.js`, `retirement-start.js` (con `projectedCostBasis`) y
`retirement-allocation.js` (redistribución inicial opcional), sin dependencia de la UI; `RetirementDetails` (`RetirementTotals`, `RetirementYearlyBreakdown` y
`DetailedResults`) solo muestra salidas del motor. Su
Monte Carlo (`retirement-monte-carlo.js`) usa el mismo worker (`kind: 'retirement'`) y `useMonteCarloSimulation`; lo
muestra `RetirementMonteCarloDialog`, de carga diferida y solo con un plan `ready`. Editar una hipótesis descarta el
resultado y no recalcula hasta pedirlo.

### Escrituras directas controladas por Rules

- `modelConfig/whatIf`: miembros, incluido Free;
- `modelConfig/whatIfStrategies` y `modelConfig/retirementScenarios`: miembros con entitlement Pro vigente;
- `achievements` y `milestoneTracking`: miembros de un workspace activo;
- preferencias del usuario: exclusivamente el propio usuario y campos permitidos.

Las escrituras directas validan IDs y envelopes en Rules. Los documentos de Tracker son
server-owned y solo admiten el contrato canónico v2.

`ExpenseTrackingManager` es la única configuración UI de Tracker y solo activa o desactiva gastos
que ya existen en Planning; crear gastos o desglosarlos ocurre únicamente en Planning.
`configureExpenseTracking` solo escribe preferencias dentro de la frontera existente de Planning.
`enabledSubcategories` no se escribe desde el cliente. Tras registrar, el cliente recibe el resultado
por las suscripciones al mes del Tracker y a `financialYears`, sin recargar la página.
`functions/shared/expenses/tracker-ux.js` reúne elegibilidad y comparación mensual de presentación;
no sustituye el reconciliador financiero.

El cierre mensual procesa workspaces con concurrencia acotada y registra progreso y fallos por
workspace. Por workspace ejecuta primero `rolloverFinancialMonth` (cierra los meses observados
anteriores y abre el mes actual si falta; idempotente. Un cierre ordinario solo mueve al último día del
mes los valores deterministas de hipotecas e inmuebles con modelo activo, con garantías de validez
temporal; uno de recuperación no recalcula) y después sincroniza
portfolios sobre el mes nuevo sin convertir Google Sheets en requisito del cierre. Un fallo del
rollover relanza el schedule; el reintento no cambia valores ni reconciliaciones ya cerrados.
`ensureFinancialYear` solo abre el mes que falta. Los valores calculables de inmuebles e
hipotecas se derivan en memoria (stores del cliente y `readOpenMonthSources` con el entitlement
vigente); ya no existe persistencia periódica de esos valores.

### Operaciones privilegiadas

Workspaces, invitaciones, borrado recursivo, billing, trial, portfolio externo y mutaciones del
modelo usan callables/Admin SDK. Firestore Rules bloquea el acceso cliente a `workspaceInvites` y
`billingPurchases`.

Las respuestas de Google Sheets se persisten en transacción después de volver a validar entitlement,
membership, fuente, URL y versión del asset. Así, una lectura iniciada antes de una expiración no
puede sobrescribir posteriormente un valor congelado o manual.

## Backend

`functions/index.js` inicializa Admin SDK una vez y exporta:

- modelo: `mutateFinancialModel`;
- años: `ensureFinancialYear`, `correctFinancialHistoryValue` y cierre mensual;
- workspaces: creación, configuración, invitaciones y borrado;
- cuenta: borrado de cuenta;
- billing: verificación y reconciliación de Google Play;
- trial: inicio y confirmación del aviso final;
- portfolios: lectura, actualización y sincronización.

Los wrappers callable convierten errores; la lógica testeable vive en `service.js`. En
`financial-model/`, `service.js` coordina las mutaciones y delega en `canonical.js` (formas canónicas),
`relations.js` (hipoteca, rentas de inversión y alquileres), `access.js` (membership y entitlement),
`documents.js`, `open-month.js` (mes abierto) y `expense-planning.js` (planificación de Expenses). Todas las
Functions usan `europe-west1` y las opciones globales limitan instancias salvo override local.

## Integraciones

- **Firebase Auth:** email/password, Google web y autenticación nativa de Capacitor.
- **Google Play:** compra Android validada en backend; el cliente no concede derechos.
- **Google Sheets/GViz:** lectura de portfolios desde una hoja accesible mediante enlace.
- **Firebase Hosting:** SPA en `dist/spa` y landing en `landing/dist` con targets separados. La landing
  prerenderiza Worthward Learn y empaqueta solo los módulos de `functions/shared/` que importa.

## Navegación y localización de cambios

| Cambio                     | Punto de entrada                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vista o ruta               | `src/pages/`, `src/router/routes.js`                                                                                                    |
| Composición compartida     | `src/components/ui/`, `src/components/layout/`                                                                                          |
| Estado remoto              | `src/stores/`, `src/services/firebase/`                                                                                                 |
| Cálculo financiero         | `functions/shared/`, adaptador en `src/domain/financial/` si hace falta                                                                 |
| Mutación fuente/proyección | `functions/features/financial-model/`                                                                                                   |
| Año e historia             | `functions/features/financial-years/`, `financial-years-store.js`                                                                       |
| Workspace y membership     | `functions/features/workspaces/`                                                                                                        |
| Billing o trial            | `functions/features/billing/`, `trials/`, `functions/shared/billing/`                                                                   |
| Portfolio                  | `functions/features/investment-portfolios/`                                                                                             |
| Autorización cliente       | `firestore.rules` y `test/security/`                                                                                                    |
| Categorías e IDs           | `src/config/` y definiciones compartidas relacionadas                                                                                   |
| Contrato de Expenses       | `functions/shared/expenses/contract.js`; validación autoritativa en Functions, el cliente solo normaliza                                |
| Vínculos financieros       | `functions/shared/financial-links/` (reglas), `useFinancialLinkDraft` y `FinancialLinkedItems` (UI), `mutateFinancialModel` (escritura) |

## Invariantes arquitectónicos

- La UI no es una frontera de seguridad.
- La lógica pura no depende de Firebase o Vue.
- Las mutaciones relacionadas que deben permanecer consistentes son atómicas en backend.
- Los resultados de simulaciones se recomputan; solo se persisten inputs.
- Los periodos cerrados y los IDs persistidos no se reinterpretan retroactivamente.
- El demo se protege en cliente, Rules y Admin SDK.
