# Financial Model y FinancialYears — desacoplamiento

## Estado

- **Fase 0** (auditoría, contrato y plan): completada el 8 de diciembre de 2026 sobre `34cf661` y
  aprobada.
- **Fase 1** (extraer y consolidar cálculos): **implementada y validada el 8 de diciembre de 2026**
  (sin commit). Sin cambios en consumidores, stores, persistencia, Rules, índices, comportamiento ni
  UX. Ver [§6, Fase 1](#fase-1--extraer-y-consolidar-cálculos-reutilizables).
- **Fase 2** (modelo y planificación anual independientes): **implementada y validada el 8 de
  diciembre de 2026** (sin commit). Ninguna página, UX, persistencia, Rules ni índice modificados; ningún
  consumidor usa todavía el nuevo contexto. Ver [§6, Fase 2](#fase-2--financial-model-y-planificación-anual-independientes).
- **Fase 3** (desacoplar consumidores): **implementada y validada el 8 de diciembre de 2026** (sin
  commit). Ver [§6, Fase 3](#fase-3--dashboard-plan-what-if-strategy-milestones-y-lectura-de-progress).
  Los documentos canónicos siguen describiendo la arquitectura actual hasta la fase indicada en
  [§9](#9-documentación-canónica-a-actualizar-por-fase).
- **Fase 4** (Tracker y sincronización del mes abierto): **implementada y validada el 8 de diciembre
  de 2026** (sin commit). Ver [§6, Fase 4](#fase-4--tracker-y-sincronización-del-mes-abierto).

- **Fase 5** (ciclo de vida de FinancialYears y cierre mensual): **implementada y validada el 8 de
  diciembre de 2026** (sin commit). D-5 aprobada. Ver [§6, Fase 5](#fase-5--ciclo-de-vida-de-financialyears-y-cierre-mensual).

- **Fase 6** (edición histórica manual): **implementada y validada el 8 de diciembre de 2026** (sin
  commit). Ver [§6, Fase 6](#fase-6--edición-histórica-manual).

- **Fase 7B** (limpieza final de código y contratos): **implementada y validada el 8 de diciembre de 2026**
  (sin commit, sin tocar datos ni desplegar). Ver [§6, Fase 7B](#fase-7b--limpieza-final-de-código-y-contratos).
- **Fase 7** se divide en **7A** (auditoría de datos persistidos, solo lectura), **7B** (limpieza final de
  código y contratos) y **7C** (transición controlada de datos y validación final). **7A: completada el 8 de
  diciembre de 2026**, sin escrituras en producción. Ver [§6, Fase 7A](#fase-7a--auditoría-de-datos-persistidos-solo-lectura-d-6).

Decisiones tomadas tras la revisión de Fase 0: D-1 y D-3 aprobadas; D-4 resuelta (§7.1); se mantiene
`schemaVersion: 2`. Tras la revisión de Fase 1: se aprueba `onSnapshot` en los stores existentes para
conservar el tiempo real entre miembros (el requisito es evitar listeners **redundantes**, no
eliminarlos); D-9 se aprueba al autorizar la Fase 3 (§7); D-5 se aprueba al autorizar la Fase 5.

Validación vigente (8 de diciembre de 2026, tras la Fase 2; línea base de Fase 0 en §8.4):

| Check                | Resultado                                                                      |
| -------------------- | ------------------------------------------------------------------------------ |
| `npm run lint:check` | exit 0, sin avisos                                                             |
| `npm test`           | exit 0 — 84 ficheros pasan, 1 omitido; 743 tests pasan, 14 omitidos            |
| `npm run build`      | exit 0; único aviso: umbral de tamaño de chunk de Vite (preexistente)          |
| `npm run test:rules` | **no ejecutado** (la Fase 2 no toca Rules, índices ni demo; requiere emulador) |

## Objetivo

Que el Financial Model sea la única fuente de la situación actual y de la planificación anual, y que
`financialYears` sea exclusivamente el registro histórico (meses cerrados) y del mes abierto: sin
meses futuros, sin ser fuente de lectura de Dashboard, Plan, What If, Strategy ni de la situación
actual de Milestones, y sin reconstrucciones del ejercicio completo en cada mutación.

## 1. Contrato funcional aprobado

Transcrito del encargo; no se reabre.

**Financial Model**

- Fuente de verdad de la situación actual y de la planificación anual (y de sus fuentes dinámicas).
- Assets, Liabilities, Income y Expenses se calculan desde el modelo; la planificación anual
  completa se obtiene exclusivamente de él.
- Valoraciones y dividendos de Investments usan las fuentes actualizadas del portfolio.
- Debe funcionar sin que exista FinancialYears. Dashboard, Plan, What If, Your Strategy y la situación
  actual de Milestones no dependen de FinancialYears.

**FinancialYears**

- Solo meses pasados y mes en curso; nunca futuros. Mes en curso = abierto; pasados = cerrados.
- Los cambios ordinarios del modelo pueden actualizar el mes abierto, nunca meses pasados.
- Los meses cerrados son independientes del modelo actual pero no inmutables: el usuario puede
  corregirlos explícitamente y la corrección nunca modifica el modelo.
- Se preservan datos históricos, ownership, IDs, categorías y referencias por ítem.

**Expense Tracker**

- Requiere que exista el mes en FinancialYears. Mantiene tracking, reconciliación y atomicidad
  `expenseTracking` + `financialYears`.
- Los cambios ordinarios del modelo preservan registros y decisiones del mes abierto.
- Se puede reconciliar cualquier mes pasado; solo se actualizan los gastos afectados y sus
  agregados. Nunca se reconstruye un mes cerrado con el modelo actual.

**Edición histórica manual**

- Assets, Liabilities, Income y Expenses históricos son corregibles. Los gastos reconciliados se
  corrigen en el Tracker; el resto, probablemente desde Progress → View details (ubicación
  pendiente).
- Se corrigen valores financieros de origen, no KPIs derivados; se recalculan los agregados
  afectados; frontera de escritura backend autorizada.

**Progress y métricas anuales**

- Año anterior completo: solo FinancialYears.
- Año en curso: en memoria, meses cerrados de FinancialYears + mes en curso y futuros del modelo.
  Aplica a Income, Expenses, Cost of Life y derivados, con un comentario explicativo visible.
- Sin rolling 12 months ni anualización artificial. Dashboard y Financial Model muestran valores
  anuales del modelo actual sin mezclar histórico.

**Cierre mensual** (`close-month.schedule.js`): cierra el mes anterior, preserva históricos y
reconciliaciones, inicializa el mes nuevo desde el modelo, mantiene la sincronización de fuentes
dinámicas, es idempotente y tolerante a fallos/reintentos, no genera futuros. Un cierre tardío
preserva los valores del mes; una mutación ordinaria nunca modifica un mes pasado aunque el schedule
no se haya ejecutado.

## 2. Diagnóstico de la arquitectura actual

### 2.1 Cómo funciona hoy

1. `financialYears/{año}` (v2) materializa **doce meses** de Assets, Liabilities, Income y Expenses
   por categoría/subcategoría/ítem/miembro. Es la fuente de lectura de casi toda la SPA.
2. Cada mutación del modelo (`mutateFinancialModel`, `mutateExpensePlanning`), cada sincronización de
   portfolio, cada escritura de `modelConfig/{assets,liabilities,income,expenses}` (trigger
   `onModelConfigWritten`) y cada apertura de la app (`ensureFinancialYear`) recalcula con
   `updateFinancialYearProjection` los meses **≥ mes actual** (flujos) o **≥ mes de observación**
   (posiciones) hasta diciembre, y reescribe el documento completo.
3. La protección del pasado es **dispar**: los flujos se protegen por mes calendario
   (`expenseFromMonth`/`incomeFromMonth`), pero las posiciones solo por `positionStatus === 'closed'`
   y por `positionStartMonth`. La primera inicialización de assets/liabilities rellena **enero–diciembre**
   (`positionStartMonth` devuelve `'01'`); la ausencia de `positionStatus` en esos meses se compensa
   leyendo `projectionState.*InitializedMonth` en `history.js`.
4. La SPA lee el año vía `financial-years-store` (listener `onSnapshot` + `getDoc`) y el histórico
   completo vía `getFinancialHistory` (todos los documentos `financialYears` ordenados por `year`).
5. Los selectores canónicos (`functions/shared/positions/annual-projection.js`) operan sobre la
   **forma del documento** (`months.{MM}.{section}.categories…`), no sobre la persistencia.

### 2.2 Hallazgos

| #   | Hallazgo                                                                                                                                                                                                                                                                                                                                                                        | Impacto                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| H1  | `projection.js` y `position-calculations.js` son **puros** (solo importan `functions/shared/`), pero viven en `functions/features/`, por lo que la SPA no puede reutilizarlos. Son el motor que construye cada mes.                                                                                                                                                             | Habilita el desacople sin segundo motor (§4.1).                                                 |
| H2  | La forma del documento anual es la interfaz de todos los selectores. Si el modelo produce un documento de esa misma forma en memoria, **los selectores, `overview-metrics`, `strategy-simulation`, `investable-wealth`, `milestones` y `history` funcionan sin reescribirse**.                                                                                                  | Reduce Fase 3 a cambiar el origen del dato.                                                     |
| H3  | `synchronizeFinancialYearPositions` (llamada en cada apertura) y `closePreviousFinancialPositionMonth` **fabrican** posiciones cerradas de meses no observados con el modelo _actual_ (`asOfDate` = fin de mes, pero fuentes de hoy). Si el schedule falla, el cierre tardío reconstruye con el modelo vigente. Si falta el mes, `rebuildFinancialYear` regenera el año entero. | Contradice el contrato de cierre tardío; se elimina (Fase 5).                                   |
| H4  | La protección de meses pasados en posiciones depende de `positionStatus`, no del calendario. Un cierre fallido deja el mes expuesto a reescritura en la primera inicialización.                                                                                                                                                                                                 | El contrato exige protección por calendario (§4.5).                                             |
| H5  | `refreshModeledPositions` (en `ensureFinancialYear`) **persiste** en los documentos fuente el valor vigente de inmuebles/hipotecas modelados cada vez que se abre la app. `expensesUpdated` es siempre 0 (código muerto).                                                                                                                                                       | El valor "actual" lo calcula el backend y lo guarda; el cliente debe poder calcularlo (Fase 2). |
| H6  | `mutateFinancialModel` y `mutateExpensePlanning` lanzan error si el año actual no existe; Tracker lanza si falta el mes. Un workspace nuevo o un schedule fallido bloquea escrituras hasta que `ensureFinancialYear` se ejecuta desde el cliente.                                                                                                                               | Creación fiable del mes abierto dentro de las transacciones (§4.4).                             |
| H7  | `modelConfig/{assets,liabilities,income}` lo escribe **el cliente directamente** (`position-model.service.js`: onboarding, selección de categorías, valor/ownership de categorías simples). El trigger `onModelConfigWritten` es la única forma de reflejarlo en `financialYears`: no atómico con la fuente.                                                                    | Se mantiene el trigger, reducido al mes abierto (Fase 4).                                       |
| H8  | Portfolio: tras la transacción de fuentes se llama `rebuildFinancialYear` fuera de ella, con un protocolo `financialProjectionDirty`/`pendingSections` + `operationId` para reintentos. Existe porque fuente y proyección no son atómicas.                                                                                                                                      | Pasa a ser atómico en la misma transacción; el protocolo dirty desaparece (Fase 4).             |
| H9  | `AppLayout.synchronizeWorkspace` bloquea sobre `financialYearsStore.load` y cada página espera a `financialYearsStore.loading`; `ensureFinancialYear` se dispara en segundo plano en cada carga. El Dashboard puede mostrar ceros si el documento aún no existe.                                                                                                                | Sustituir por carga completa del modelo con estado `ready` explícito (§4.3).                    |
| H10 | El Dashboard mezcla situación actual (KPIs) con **consulta histórica** (tendencia de net worth, variación a 12 meses, `progressData`) vía `milestones-store.historyDocuments`.                                                                                                                                                                                                  | Contradicción aparente con el contrato — ver D-1.                                               |
| H11 | `buildProgressSeries` usa el documento anual completo para `costOfLife`/`income` en **cada** punto mensual del año. Con meses futuros ausentes, el año en curso quedaría en YTD: Progress debe componer el año antes de dejar de escribir futuros.                                                                                                                              | Fija el orden de fases (§5).                                                                    |
| H12 | Los flujos efectivos de FinancialYears incluyen tracking/reconciliación; Dashboard hoy muestra Cost of Life efectivo (mezcla). El contrato pide valores del modelo sin histórico.                                                                                                                                                                                               | **Cambio visible de números** en Dashboard/Plan (D-3).                                          |
| H13 | `firestore.indexes.json` mantiene exenciones para `financialYears.months` y `financialYears.totals`; `totals` no existe en el esquema.                                                                                                                                                                                                                                          | Limpieza menor en Fase 7.                                                                       |
| H14 | `portfolioValuationMetadata` (`valuation.{source,observedAt,status}`) se escribe en cada posición pero no hay consumidor en `src/`.                                                                                                                                                                                                                                             | Se conserva solo en el snapshot histórico; no se calcula en el plan en memoria (Fase 2).        |
| H15 | Real-time: hoy los cambios de otro miembro llegan al Dashboard por el listener de `financialYears`. Los stores del modelo son de lectura puntual (sin listeners).                                                                                                                                                                                                               | Regresión aceptable a decidir (R-6).                                                            |

### 2.3 Qué ya es reutilizable

| Cálculo                                                                                                                                                                   | Ubicación actual                                              | Estado                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Cuotas de income/expenses por mes, ownership, dinero, hipoteca, inmueble, cash                                                                                            | `functions/shared/{income,expenses,core,assets,liabilities}`  | Reutilizable tal cual                                                                             |
| Reconciliación (`reconcileExpenseItems`), review, tracker-ux                                                                                                              | `functions/shared/expenses/`                                  | Reutilizable; **no se toca**                                                                      |
| Selectores sobre documento anual, métricas, strategy, what-if, milestones                                                                                                 | `functions/shared/{positions,plan,milestones,progress}`       | Reutilizables sobre cualquier doc con esa forma                                                   |
| Posiciones efectivas a una fecha (`calculatePositionsAt`, `isLiabilityPaymentDueInMonth`)                                                                                 | `functions/features/financial-years/position-calculations.js` | Puro, **mal ubicado** → mover a shared                                                            |
| Constructores de mes (`buildPositionMonth`, `buildIncomeMonth`, `buildExpenseMonth`, `effectiveExpenseMonth`, `portfolioValuationMetadata`, helpers `allocate`/`addMaps`) | `functions/features/financial-years/projection.js`            | Puros, **acoplados al merge persistente** en el mismo fichero                                     |
| Merge persistente (`updateFinancialYearProjection`: preserva `months` previos, `positionStatus`, `projectionState`, límites `*FromMonth`)                                 | `projection.js`                                               | Acoplado a la persistencia → reemplazar                                                           |
| `applyTrackingMonth`                                                                                                                                                      | `projection.js`                                               | Puro y correcto; se conserva (se mueve junto con los constructores o queda en `financial-years/`) |

## 3. Inventario de dependencias

Categorías: **1** situación actual · **2** planificación anual · **3** proyección/simulación ·
**4** consulta histórica · **5** mes abierto · **6** tracking/reconciliación · **7** cierre mensual ·
**8** mantenimiento de fuentes dinámicas · **9** inicialización/sincronización/infraestructura obsoleta.
"Fase" = fase en que se modifica.

### 3.1 Backend (`functions/`)

| Fichero / función                                                                                                                                 | Cat.     | Comportamiento actual                                                                                             | Objetivo                                                                                                                  | Fase  |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| `financial-years/position-calculations.js` · `calculatePositionsAt`, `isLiabilityPaymentDueInMonth`                                               | 1, 8     | Valor efectivo de inmueble/hipoteca a una fecha; usado por service, financial-model                               | Mover a `functions/shared/positions/`; consumido también por la SPA                                                       | 1     |
| `financial-years/projection.js` · `buildPositionMonth`, `buildIncomeMonth`, `buildExpenseMonth`, `effectiveExpenseMonth`, helpers                 | 2, 5     | Construyen un mes desde fuentes; mezclados con el merge persistente                                               | Extraer a `functions/shared/positions/month-builders.js`; una sola implementación para plan y snapshot                    | 1     |
| `projection.js` · `updateFinancialYearProjection`                                                                                                 | 5, 9     | Reconstruye meses ≥ límite hasta diciembre preservando previos; mantiene `projectionState`                        | Sustituir por `applyModelToOpenMonth` (un mes); eliminar                                                                  | 4 → 7 |
| `projection.js` · `applyTrackingMonth`                                                                                                            | 6        | Corrige solo ítems afectados de un mes existente                                                                  | Conservar; admite cualquier mes existente (abierto o pasado)                                                              | 4     |
| `financial-years/service.js` · `rebuildFinancialYear`                                                                                             | 2, 5, 9  | Transacción que lee todo el modelo + tracking del año y reescribe secciones; crea el año con Income en doce meses | Eliminar; reemplazar por `ensureOpenMonth` / `applyModelToOpenMonth`                                                      | 4 → 7 |
| `service.js` · `writeFinancialYearPositionMonth`                                                                                                  | 7        | Recalcula posiciones de un mes con el modelo **actual** y las marca `closed`/`current`                            | Cierre = congelar el mes; refrescar fuentes dinámicas solo si el cierre es puntual (D-4)                                  | 5     |
| `service.js` · `synchronizeFinancialYearPositions`                                                                                                | 9        | En cada apertura rellena y cierra meses entre la primera posición observada y hoy con el modelo actual            | **Eliminar** (fabrica historia)                                                                                           | 5     |
| `service.js` · `closePreviousFinancialPositionMonth`, `previousFinancialPositionMonthIsClosed`                                                    | 7        | Cierra el mes anterior; si falta, regenera el año entero                                                          | `rolloverFinancialMonth` + catch-up de meses sin cerrar; nunca regenera                                                   | 5     |
| `service.js` · `refreshModeledPositions`                                                                                                          | 8        | Persiste `currentValue`/`balance` de inmuebles/hipotecas en cada apertura; `expensesUpdated` muerto               | Cálculo en memoria (SPA, Fase 2); persistencia solo en el rollover (D-5)                                                  | 2 / 5 |
| `service.js` · `positionStartMonth`, `madridToday`, `currentMonth`, `currentYear`                                                                 | 9 / util | Reutilizadas por financial-model, tracking                                                                        | `positionStartMonth` desaparece; utilidades de calendario → `shared/core/calendar-months.js`                              | 4 / 7 |
| `financial-years/callable.js` · `ensureFinancialYear`                                                                                             | 9        | En cada carga: refresca modelados, reconstruye secciones, sincroniza posiciones                                   | `ensureOpenMonth` (idempotente, crea mes abierto si falta); mismo nombre durante la transición                            | 4     |
| `financial-years/triggers.js` · `onModelConfigWritten`                                                                                            | 8        | Reconstruye secciones del año actual al cambiar `modelConfig` (escritura directa del cliente)                     | Conservar, aplicando solo `applyModelToOpenMonth`                                                                         | 4     |
| `financial-years/close-month.schedule.js`                                                                                                         | 7        | Sync portfolios → cierre del mes anterior; omite meses ya cerrados                                                | Sync → rollover atómico (cierra M, abre M+1) + catch-up                                                                   | 5     |
| `financial-model/service.js` · `mutateFinancialModel` (≈L122–170, L516–550)                                                                       | 5, 8     | Exige año existente; reconstruye sección y meses ≥ actual; `positionFromMonths`                                   | Misma transacción de fuente; escribe solo el mes abierto; lo crea si falta; sin `*FromMonth`                              | 4     |
| `financial-model/service.js` · `mutateExpensePlanning` (≈L1442–1770)                                                                              | 5, 6     | Igual para Expenses (`expenseFromMonth: month`) con `trackingMonths` del año                                      | Solo el mes abierto; solo su documento de tracking                                                                        | 4     |
| `expense-tracking/service.js` · `mutateExpenseTracking`                                                                                           | 6        | Exige mes existente; `applyTrackingMonth` por `affectedItemIds`; rechaza futuros                                  | Igual; si el mes es el **abierto** y falta, se crea (único caso); pasados nunca se crean                                  | 4     |
| `investment-portfolios/service.js` (≈L225–335, `rebuildFinancialYearImpl`, `financialProjectionDirty`)                                            | 8        | Actualiza fuentes en transacción; después reconstruye `assets`/`income` del año y limpia `dirty`                  | Actualizar fuente **y** mes abierto en la misma transacción; eliminar `dirty`/`pendingSections` y la inyección de rebuild | 4     |
| `functions/index.js`                                                                                                                              | 9        | Exporta `ensureFinancialYear`, `closeMonthlyFinancialPositions`, `onModelConfigWritten`                           | + nuevo callable de corrección histórica (Fase 6); `test/functions/exports.test.js`                                       | 4–6   |
| `shared/positions/annual-projection.js` (selectores `financialYear*`, `currentFinancial*`)                                                        | 2, 3, 4  | Lee documento con forma anual                                                                                     | Sin cambios de fórmula; añadir `composeCurrentYear` (Fase 3); renombrado de prefijo opcional (Fase 7)                     | 1 / 3 |
| `shared/positions/overview-metrics.js`, `shared/plan/strategy-simulation.js` (`findLatestObservedPositionMonth`, `buildStrategyStartingPosition`) | 1, 3     | Selectores sobre el doc anual; el "último mes observado" busca el mes más reciente disponible                     | Sin cambios de fórmula; el mes de posición pasa a ser siempre el mes actual del plan                                      | 3     |
| `shared/expenses/review.js` (`expenseReviewItems`), `tracker-ux.js`                                                                               | 6        | Leen el snapshot mensual                                                                                          | Sin cambios                                                                                                               | —     |
| `shared/expenses/fixture-validation.js`, `shared/workspaces/demo.js` (`financialYearForWorkspace`)                                                | 9        | Validan el snapshot del mes del Tracker en fixtures; fijan año/mes del demo                                       | Revisar al cambiar el contrato del fixture (sin meses futuros)                                                            | 7     |
| `firestore.rules` (`financialYears`: read miembros/demo, write false)                                                                             | —        | Sin validación de esquema                                                                                         | **Sin cambios** (la frontera de escritura es Admin SDK)                                                                   | —     |
| `firestore.indexes.json` (exenciones `months`, `totals`)                                                                                          | 9        | `totals` obsoleto                                                                                                 | Eliminar `totals`; mantener `months`                                                                                      | 7     |

### 3.2 Frontend (`src/`)

Todos leen la forma del documento anual a través de `financialYearsStore.get(...)` salvo indicación.

| Fichero                                                                                                                                                  | Cat.       | Uso actual                                                                                                                 | Objetivo                                                                                     | Fase  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----- |
| `stores/financial-years-store.js`                                                                                                                        | 4, 5, 6, 9 | Listener + `getDoc` + `ensureFinancialYear` en cada carga                                                                  | Reducir a Tracker/Progress/histórico; ensure sin bloquear                                    | 3 / 4 |
| `services/firebase/financial-years.service.js`, `history.service.js`                                                                                     | 4          | `getDoc`/`onSnapshot`/callable; todos los años ordenados por `year`                                                        | Sin cambio de contrato; el servicio de histórico pasa a pedir solo años necesarios           | 3 / 6 |
| `layouts/AppLayout.vue` (`synchronizeWorkspace`, `resetApplicationState`)                                                                                | 9          | Carga bloqueante del año; reset                                                                                            | Carga del modelo completo; FY en segundo plano                                               | 3     |
| `pages/WorkspaceDashboardPage.vue`                                                                                                                       | 1, 2, 4    | KPIs desde `financialYear`; tendencia y progreso desde `historyDocuments`                                                  | KPIs desde el modelo; widgets históricos aislados (D-1)                                      | 3     |
| `pages/PlanPage.vue`, `pages/WhatIfPage.vue`, `pages/WhatIfStrategyPage.vue`                                                                             | 2, 3       | Income, Cost of Life, discrecional, posición inicial y liabilities desde `financialYear`                                   | Origen = plan del modelo; `positionMonth` = mes actual                                       | 3     |
| `pages/AssetsPage.vue`, `AssetCategoryPage.vue`, `LiabilitiesPage.vue`, `LiabilityCategoryPage.vue`, `RealEstateModelPage.vue`, `MortgageDetailPage.vue` | 1          | Totales y conteos por categoría del mes actual; las dos últimas solo cargan el año                                         | Totales desde el modelo; eliminar cargas innecesarias                                        | 3     |
| `pages/IncomePage.vue`, `IncomeCategoryPage.vue`                                                                                                         | 2          | Anual de income y por ítem (`financialYearIncomeModelItemValue`); `months['01']`                                           | Plan del modelo                                                                              | 3     |
| `pages/ExpensesPage.vue`, `ExpenseCategoryPage.vue`                                                                                                      | 9          | Recargan el año tras mutar (`load(..., true)`)                                                                             | Eliminar la recarga                                                                          | 3     |
| `pages/HomePage.vue`                                                                                                                                     | 9          | `clearWorkspace` al borrar un workspace                                                                                    | Conservar mientras exista el store                                                           | —     |
| `stores/milestones-store.js`, `domain/milestones/calculations.js`, `components/milestones/AchievementsPanel.vue`                                         | 1, 4       | `financialYear` + `historyDocuments` (todos los años) alimentan progreso y logros; el año actual se inyecta en la historia | Situación actual desde el modelo; historia desde FY (meses cerrados) + mes actual del modelo | 3     |
| `domain/financial/history.js`, `calculation-context.js`, `investable-wealth.js`                                                                          | 3, 4       | Series y contexto de Strategy sobre documentos anuales                                                                     | Mismo formato; `withCurrentPosition` toma el mes actual del modelo                           | 3 / 6 |
| `pages/ProgressPage.vue`                                                                                                                                 | 4          | `progressDocuments` = histórico + año actual de FY; `buildAnnualFlowSeries` marca el actual como `projected`               | `composeCurrentYear` + comentario explicativo; entrada a edición histórica                   | 3 / 6 |
| `pages/ExpenseTrackerPage.vue`, `components/expenses/ExpenseTrackingManager.vue`, `domain/financial/expense-tracker-cards.js`                            | 6          | Cargan el año seleccionado; snapshot del mes para planned/ítems históricos                                                 | Sin cambio funcional; el mes abierto siempre existe tras `ensureOpenMonth`                   | 4     |
| `components/what-if/StrategyProjectionChart.vue`, `domain/access/demo-workspace.js`                                                                      | 9          | Solo utilidades de calendario / año del demo                                                                               | Sin cambio (calendario → shared en Fase 7)                                                   | —     |

### 3.3 Tests, demo y operaciones

| Elemento                                                                                                                           | Observación                                                                                                                                                                                      | Fase    |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| `test/functions/{financial-year,financial-years-service,close-month-schedule,position-calculations-management}.test.js`            | Cubren builders, rebuild, cierre y posiciones. Ver §8.2.                                                                                                                                         | 1, 4, 5 |
| `test/functions/{financial-model-service,expense-planning-service,expense-tracking-service,investment-portfolios-service}.test.js` | Afirman proyección anual de las mutaciones                                                                                                                                                       | 4       |
| `test/stores/{financial-years-store,milestones-store}.test.js`, `test/domain/{milestones,financial/*}.test.js`                     | Fixtures con documentos anuales                                                                                                                                                                  | 2, 3    |
| `test/security/firestore-demo.rules.test.js`                                                                                       | `financialYears` read-only para miembros/demo; sin cambio (requiere emulador, `skipIf`)                                                                                                          | —       |
| `docs/operations/DEMO.md`, `functions/scripts/seed-demo.mjs`, fixture del demo                                                     | El fixture exige `financialYears` v2; el demo usa `DEMO_FINANCIAL_YEAR=2026`, `DEMO_OBSERVED_MONTH='11'`, `DEMO_REFERENCE_DATE='2026-11-26'` como reloj. La instancia está borrada (2026-12-07). | 3, 7    |
| `functions/scripts/cleanup-users-workspaces.mjs`                                                                                   | Borra workspaces completos; sin dependencia de esquema                                                                                                                                           | —       |

## 4. Arquitectura técnica objetivo

### 4.1 Un único motor, tres usos

```text
modelo (model* + modelConfig + entitlement + asOfDate)
        │
        ▼
shared/positions/position-calculations.js     (valores efectivos a una fecha)
shared/positions/month-builders.js            (buildPositionMonth / IncomeMonth / ExpenseMonth)
        │
        ├─► shared/positions/annual-plan.js · buildAnnualPlan(...)   → doc anual EN MEMORIA (12 meses, sin tracking)
        │        └─ SPA: Dashboard, Plan, What If, Strategy, Milestones, Progress (año en curso)
        │
        └─► (Functions) mes abierto/cierre = months[MM] de un build con tracking del mes
                 └─ applyModelToOpenMonth · rolloverFinancialMonth
```

- `buildAnnualPlan({ year, asOfDate, config, assets, liabilities, income, expenses, entitlement })`
  devuelve un documento **con la misma forma** que `financialYears/{año}` (de modo que todos los
  selectores, `overview-metrics`, `strategy-simulation`, `investable-wealth` y `milestones` se
  reutilicen sin tocar fórmulas). No persiste nada, no recibe tracking: es la "planificación del
  modelo". Las posiciones se repiten en los doce meses (como hoy) para conservar la semántica de los
  selectores; representan la posición observada actual, no una proyección (Strategy proyecta aparte).
- El snapshot de un mes es `buildAnnualPlan(...).months[MM]` pasando además el `trackingMonth` de ese
  mes a `buildExpenseMonth` (que ya aplica `reconcileExpenseItems`). Esto garantiza por construcción
  (y test) que el plan y el mes abierto coinciden salvo por tracking.
- No hay segundo motor: se mueven y recombinan funciones existentes; no se modifica ninguna fórmula.
- Posiciones dinámicas: la SPA aplica `calculatePositionsAt` en memoria con `workspace.entitlement`
  y `asOfDate` = hoy (demo: `DEMO_REFERENCE_DATE`), de modo que el valor actual no depende de que el
  backend haya persistido nada.

### 4.2 Contrato de `financialYears` (cambio mínimo)

- **Esquema:** se mantiene `schemaVersion: 2`. El cambio es **restrictivo** (un invariante), no de
  forma: `months` contiene solo meses ≤ mes actual (Europe/Madrid). Todos los lectores ya iteran
  sobre `Object.keys(months)` y toleran ausencias. **No se incrementa la versión**: no hay lector que
  deba distinguir versiones y los documentos v1/v2 existentes siguen siendo válidos. Reevaluar solo
  si Fase 6 decide persistir metadatos de corrección (D-7).
- **Cierre derivado del calendario:** un mes es pasado ⇔ `periodo < mes actual`; es abierto ⇔ igual.
  `positionStatus: 'closed'|'current'` y `positionAsOf`/`positionCalculatedAt` se conservan como
  metadatos de procedencia (cuándo se congeló el mes), **nunca como guarda de mutación ordinaria**.
- `projectionState.{assets,liabilities}InitializedMonth` se conserva como metadato de lectura para
  documentos existentes (`history.js` filtra los meses previos a la primera observación). Los
  escritores nuevos no lo mantienen salvo en la creación del primer mes con posiciones (lo mínimo para
  seguir distinguiendo "sin datos" de "cero").
- Los meses pasados faltantes (workspace creado a mitad de año, hueco por inactividad) **no se
  fabrican**: son ausencia de datos (D-2).
- Ownership, IDs de ítem, categorías, `estimated/actual/effective` + mapas por miembro y `source` por
  ítem no cambian.

### 4.3 Carga del modelo en la SPA

- Un composable `useFinancialModel(workspaceId)` (no un store nuevo) que lee los cuatro stores
  existentes + `workspace-store` y deriva el plan con `buildAnnualPlan`. Estado explícito
  `status: 'loading' | 'ready' | 'error'`; los selectores devuelven `null` hasta `ready` (sin ceros
  provisionales ni modelos parciales).
- Cada store del modelo recibe `loadAll(workspaceId, force)`: config + **una** consulta por colección
  (en lugar de una por categoría) que puebla `*ByCategory` y marca todas las categorías cargadas
  (reutilizable por las páginas de categoría; comparten caché y `replaceCategory`). `expenses` necesita
  además `liabilities` (pagos de hipoteca vinculados), que ya carga su store.
- `AppLayout.synchronizeWorkspace` carga el modelo completo (no bloquea sobre FY). FY se carga bajo
  demanda (Tracker, Progress, widgets históricos).
- `ensureFinancialYear`/`ensureOpenMonth` se lanza en segundo plano; ninguna página depende de él
  salvo Tracker.
- Frescura: **requisito aprobado** — se conserva la actualización en tiempo real entre miembros. El
  mecanismo se estudia y valida en la Fase 2 (§6, Fase 2); la recarga puntual con revalidación al
  volver a primer plano (`revalidateMilestonesOnResume`) es solo el respaldo, no la solución.

### 4.4 Mes abierto: creación fiable y escrituras mínimas

Operación única `applyModelToOpenMonth(transaction, { workspace, year, month, sections, model, tracking })`
(Functions), invocada dentro de la misma transacción que la fuente:

1. Lee el documento `financialYears/{año}` (puede no existir) y el tracking del mes.
2. Si el mes ya está **cerrado** (`positionStatus === 'closed'`) pero el calendario aún lo considera
   actual (carrera en la medianoche), recalcula `today` y reintenta sobre el mes nuevo.
3. Si el mes no existe, **lo crea completo** desde el modelo (las cuatro secciones); si existe,
   reemplaza solo las secciones afectadas conservando `positionStatus/positionAsOf` y las decisiones
   de tracking vía `trackingMonths[YYYY-MM]`.
4. Nunca toca otros meses (salvo `applyTrackingMonth` sobre un mes concreto) ni genera futuros.

Con esto, `mutateFinancialModel`, `mutateExpensePlanning`, la sincronización de portfolio, el trigger
de config, `ensureOpenMonth` y el rollover comparten una única primitiva.

### 4.5 Ciclo de vida mensual

`rolloverFinancialMonth(firestore, workspaceId, today)` — una transacción por workspace:

1. **Catch-up:** todo mes existente `< mes actual` sin `positionStatus: 'closed'` (hasta dos años: el
   actual y el anterior) se marca cerrado **conservando sus valores**; nunca se recalcula con el
   modelo actual.
2. **Cierre puntual:** el mes anterior inmediato, si el schedule se ejecuta el día 1 (Europe/Madrid),
   puede refrescar posiciones dinámicas a fin de mes (`calculatePositionsAt(asOf = último día)`),
   incluyendo la valoración de portfolio recién sincronizada. Si el cierre es **tardío** (cualquier
   otro día), se congela tal cual (D-4).
3. **Apertura:** si falta el mes actual, se crea desde el modelo; si existe, no se toca.
4. Si falta el mes anterior completo → no se fabrica (D-2); se registra y se continúa.
5. Idempotente: segunda ejecución = `existing`. Fallo aislado por workspace; el schedule mantiene
   `retryCount: 3`, concurrencia 3 y excepción final para reintento.

Orden del schedule: (a) sincronizar portfolios (no bloquea; los fallos se registran y se usa el
último valor efectivo con `valuation.status: 'stale'`, D-012) → (b) `rolloverFinancialMonth`.
Cambio de año: el rollover toca dos documentos (diciembre del año previo y enero del nuevo) en la
misma transacción.

`ensureOpenMonth` (callable, cada apertura de la app) llama a la misma primitiva de apertura: cubre
workspaces nuevos, año nuevo y fallos del schedule sin esperar al día 1.

### 4.6 Concurrencia

| Pareja                                                                | Mecanismo                                                                                                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mutación del modelo ↔ Tracker ↔ sync de portfolio ↔ trigger de config | Todas leen y escriben el mismo documento `financialYears/{año}` en transacción: Firestore las serializa y reintenta ante contención. La fuente y la proyección siguen siendo atómicas.     |
| Mutación ↔ rollover                                                   | Rollover y mutación comparten documento; la mutación recalcula `today` dentro de la transacción y aplica la guarda del §4.4.2. El mes nuevo ya existente prevalece (apertura idempotente). |
| Sync de portfolio ↔ cierre                                            | La sync (fuera de transacción) precede al rollover; si la sync se retrasa, escribe el mes abierto de ese momento. Un mes ya congelado no se toca.                                          |
| Trigger de config (no atómico) ↔ rollover                             | El trigger aplica `applyModelToOpenMonth` con el mes que dicte el reloj al ejecutarse; nunca escribe en un mes cerrado.                                                                    |
| Correcciones históricas ↔ Tracker                                     | Ambas transacciones sobre el mismo documento; la corrección rechaza ítems con tracking/decisiones (se corrigen en el Tracker).                                                             |

Límite de tamaño: un documento anual sin meses futuros siempre es ≤ al actual; el techo de 1 MiB no
empeora (R-5).

### 4.7 Corrección histórica (Fase 6)

Nuevo callable `correctFinancialHistory` (frontera Admin SDK; membership + capacidad de escritura; demo
rechazado). Request: `{ workspaceId, period, section, categoryId, subcategoryId, itemId?, value | ownership }`.

- Solo meses **pasados existentes**; el mes abierto se edita desde el modelo.
- Edita valores **de origen**: `total` de ítem/subcategoría en assets, liabilities, income;
  `estimated` en expenses sin registros ni decisiones. Los ítems con tracking/reconciliación se
  rechazan y se corrigen desde el Tracker.
- Recalcula `memberValues` con la utilidad canónica de ownership y los agregados de subcategoría; no
  toca otros ítems, meses ni el modelo.
- Hereda las invariantes: ownership suma 100 %, `memberIds` actuales, importes no negativos.
- Auditoría mínima en el documento (`updatedAt`/`updatedBy`); metadatos por corrección solo si D-7 lo
  aprueba.

### 4.8 Progress (año en curso)

`composeCurrentYear({ closedFinancialYear, plan, month })` (shared, puro): meses `< month` de FY; meses
`≥ month` del plan. Se aplica a Income, Expenses, Cost of Life, savings y derivados
(`buildAnnualFlowSeries`, `buildProgressSeries`). Años anteriores completos: solo FY. El último punto
del año en curso mantiene `projected: true`; se añade el texto explicativo ("combina datos históricos
de los meses cerrados con estimaciones del modelo para los restantes") en i18n `en-US` y `es`.

## 5. Estrategia de transición

Principios: el comportamiento actual permanece operativo en cada fase; cada fase es desplegable y
reversible por separado; no hay doble escritura permanente.

1. **Fases 1–3 (solo lectura/SPA):** FY se sigue escribiendo exactamente como hoy (incluidos futuros);
   se introducen el plan en memoria y se migran consumidores. Una prueba de equivalencia compara
   `buildAnnualPlan` con el FY actual (sin tracking) para detectar regresiones.
2. **Orden impuesto por H11:** la composición del año en curso de Progress y de los widgets históricos
   del Dashboard (lectura de FY) **debe entrar en Fase 3**, antes de que Fase 4 deje de escribir meses
   futuros. Por eso la parte de lectura de la antigua Fase 6 se adelanta a Fase 3; la edición manual
   queda en Fase 6.
3. **Fase 4:** el backend deja de escribir futuros; los futuros ya persistidos son inertes (ningún
   lector los usa). El selector `monthsThrough(today)` protege cualquier lector residual hasta Fase 7.
4. **Fase 5:** rollover, catch-up y eliminación de la fabricación de historia.
5. **Fase 7 — eliminación de futuros persistidos:** script one-off `functions/scripts/prune-future-months.mjs`
   (patrón de `seed-demo`: `--dry-run` por defecto, `--project` explícito, rechazo de producción sin
   `--allow-production` + confirmación de proyecto exacto). Por workspace, en transacción: elimina
   `months.{MM}` con `periodo > mes actual` solo del año en curso y borra documentos de años futuros
   si existieran (informando); no toca meses ≤ actual; informe previo con recuentos; idempotente.
   Precondición: Fases 3–5 desplegadas y un informe en seco que confirme que ningún lector necesita
   meses futuros. No se ejecuta sobre datos reales sin autorización.
6. **Datos históricos:** sin migración de forma. Los meses previos a la primera observación (rellenados
   en la inicialización antigua) se conservan y siguen filtrados por `projectionState`; podarlos es
   opcional y se decide tras una auditoría de solo lectura (D-6).
7. **Documentos v1** (agregado por subcategoría, `source` por subcategoría): lectura conservada; la
   corrección histórica (Fase 6) los debe rechazar o tratar explícitamente tras la auditoría (D-6).
8. **Demo:** el fixture debe dejar de incluir meses futuros y el plan del demo se calcula desde el
   modelo del fixture con `DEMO_REFERENCE_DATE` como `asOfDate`. La instancia no existe en producción
   (`DEMO_ACCESS_ENABLED = false`), por lo que no hay migración de datos reales.

## 6. Plan de implementación por fases

Ajustes respecto al orden propuesto: (i) la **lectura** de Progress (composición del año en curso)
se mueve de Fase 6 a Fase 3 por H11; (ii) la **nueva primitiva `applyModelToOpenMonth`** se introduce
en Fase 4 junto con el recorte de escrituras (no antes) para no mantener dos caminos de escritura;
(iii) la eliminación de `synchronizeFinancialYearPositions` se agrupa con el rollover (Fase 5), no
antes, para no dejar sin cierre a los workspaces durante la transición.

### Fase 0 — Auditoría, contrato y plan ✔

Este documento.

### Fase 1 — Extraer y consolidar cálculos reutilizables ✔

**Implementada el 8 de diciembre de 2026.** Mover y recombinar, sin modificar ninguna fórmula.

- **Objetivo:** que el motor sea importable por la SPA y Functions sin cambiar comportamiento.
- **Hecho:**
  - `functions/shared/positions/position-calculations.js` (movido): `calculatePositionsAt`,
    `isLiabilityPaymentDueInMonth`. `functions/features/financial-years/position-calculations.js`
    queda como **re-export temporal**.
  - `functions/shared/positions/month-builders.js` (nuevo): `buildPositionMonth`,
    `buildIncomeMonth`, `buildExpenseMonth`, `effectiveExpenseMonth` y los helpers
    `allocate`, `addMaps`, `groupBy`, `assertTrackingReferences` (más internos:
    `portfolioValuationMetadata`, `madridDate`, `disposablePercentage`, `expenseMonth`,
    `incomeMonth`). Código trasladado literalmente de `projection.js`.
  - `functions/shared/positions/annual-plan.js` (nuevo): `buildAnnualPlan({ year, asOfDate, config,
assets, liabilities, income, expenses, workspaceEntitlement })` → `{ schemaVersion: 2, year, months }`
    en memoria; aplica `calculatePositionsAt` y compone los constructores de mes. No recibe tracking,
    reconciliaciones ni correcciones, no persiste y no añade metadatos (`positionStatus`,
    `projectionState`, `status`…).
  - `projection.js` conserva solo la parte acoplada a la persistencia (`updateFinancialYearProjection`,
    `applyTrackingMonth`, metadatos y límites `*FromMonth`) e importa los constructores de shared;
    sigue exportando `buildPositionMonth` (consumido por `service.js`). Reutiliza
    `CALENDAR_MONTH_IDS` en lugar de su lista propia de meses.
  - `functions/shared/README.md` documenta los nuevos módulos.
- **No hecho (por diseño):** ningún consumidor, store, servicio, persistencia, Rules, índice, i18n ni
  UX modificado; no se ha tocado `src/`.
- **Tests añadidos** (`test/domain/financial/annual-plan.test.js`, 9 tests): equivalencia mes a mes
  (`months` idénticos) con el motor actual — el mismo camino que `rebuildFinancialYear`:
  `calculatePositionsAt` + `updateFinancialYearProjection` — con Pro y con Free tras Pro, sobre un
  fixture con ownership compartido (60/40) e individual, categoría simple, portfolio, inmueble y
  amortización modelados, hipoteca con gasto vinculado (calendario de pagos), salario y dividendos,
  gastos mensuales y trimestrales; igualdad por todos los selectores (`all`, `member-a`, `member-b`);
  el plan **ignora tracking y decisiones** (el motor con tracking cambia `effective`/`actual`, el plan
  no; `estimated` y los demás meses coinciden); composición exacta de los constructores y ausencia de
  metadatos de persistencia; pureza/determinismo (no muta la entrada); modelo vacío y año inválido;
  los re-exports apuntan a la implementación compartida. Los 264 tests existentes de `test/functions`
  siguen pasando sin modificarlos (incluidos los de `projection`, `service` y `position-calculations`).
- **Dependencias:** ninguna.
- **Riesgos residuales:** la equivalencia protege el camino de **creación** del año; el camino de
  actualización parcial (`*FromMonth`, `closed`) sigue siendo exclusivo de `projection.js` hasta la
  Fase 4. `valuation` (metadatos de portfolio) sale con `status: 'unknown'` en el plan, igual que en
  el motor actual cuando no se le pasa `asOfDate`.
- **Aceptación:** cumplida (lint, tests y build verdes; equivalencia demostrada; sin duplicación de
  fórmulas).
- **Eliminable en fases posteriores:** el re-export de `features/financial-years/position-calculations.js`
  (cuando `service.js` y `financial-model/service.js` importen de shared; Fase 4).

### Fase 2 — Financial Model y planificación anual independientes ✔

**Implementada el 8 de diciembre de 2026.** Aditiva: nadie consume todavía el contexto; el
comportamiento de las páginas existentes no cambia.

- **Objetivo:** el modelo produce la situación actual y el plan anual completo sin FY, y se mantiene
  actualizado en tiempo real.
- **Arquitectura implementada:**
  - `src/services/firebase/model-subscriptions.service.js` (nuevo): `subscribeModelSection(workspaceId,
section, handlers)` abre **dos** `onSnapshot` por sección —el documento `modelConfig/{sección}` y la
    colección `model*` completa— y devuelve un único `unsubscribe`. Informa `settled`: un snapshot vacío
    servido solo desde la caché local (Capacitor usa `persistentLocalCache`) **no** cuenta como cargado,
    porque no distingue "sin documentos" de "no descargado".
  - `src/stores/model-watch.js` (nuevo, ~60 líneas): `createModelWatch(section)` garantiza una
    suscripción por sección y workspace, descarta eventos de suscripciones sustituidas (token por
    entrada) y llama a `apply({ config, items })` cuando config y colección están ambos asentados;
    `groupModelItems` agrupa por categoría conservando las categorías configuradas vacías. No guarda
    estado.
  - `assets|liabilities|income|expenses-store.js`: nuevos `watchModel(workspaceId, force)`,
    `stopModelWatch()`, `modelStatus` (`idle|loading|ready|error`), `watchedWorkspaceId` y `allItems`
    (computed sobre el estado existente, no una copia). `loadConfig`/`loadCategory` **reutilizan** el
    modelo ya observado (devuelven la promesa de carga o no hacen nada, también con `force`; el listener
    ya lo mantiene al día) y, si se pide otro workspace, detienen la suscripción anterior. `reset()` la
    cancela (logout y cambio de workspace ya lo invocan). Una carga legada sigue funcionando sin cambios
    si nadie llama a `watchModel`.
  - `assets-store` guarda los documentos **tal como están persistidos**; la valoración efectiva del
    inmueble modelado (`effectiveRealEstateValue`) pasa de aplicarse al cargar en `getCategoryAssets` a
    aplicarse al leer en `itemsForCategory` (mismo valor para los consumidores actuales). Así el plan
    recibe el `currentValue` persistido y `calculatePositionsAt` decide con el entitlement (manual,
    pausado o activo). Sin esto, un inmueble manual/pausado habría entrado al plan ya sobrescrito.
  - `src/composables/useFinancialModel.js` (nuevo): contexto **compartido** (un `effectScope` único) con
    `status`, `error`, `workspaceId`, `asOfDate`, `year`, `plan`, `ensureLoaded(id, { force })` y
    `stop()`. `plan` es un único `computed` que llama a `buildAnnualPlan` con `allItems` y `config` de los
    cuatro stores, `workspace.entitlement` y el reloj (`entitlementsStore.now`, o `DEMO_REFERENCE_DATE`
    para el demo). Es `null` salvo que las cuatro secciones del mismo workspace estén `ready` **y** el
    workspace (y su entitlement) esté en `workspace-store`: nunca hay ceros provisionales ni modelos
    parciales. Un modelo vacío cargado produce ceros. Cambios de Investments (valoración del activo y
    dividendos del income vinculado), de otros miembros, del entitlement o del reloj recalculan el plan
    una sola vez para todos los consumidores.
  - `model-config.service.js`: `defaultModelConfig` extraído de `getModelConfig` (sin cambio de
    comportamiento).
- **Estrategia de carga y suscripciones:** una única llamada `ensureLoaded(workspaceId)` abre **4
  secciones × 2 listeners = 8 listeners**; el snapshot inicial **es** la carga (no hay `loadAll` +
  `onSnapshot`). Las páginas de categoría y detalle reutilizan los mismos datos (`itemsForCategory`,
  `config`) sin consultas propias. Navegar no abre listeners nuevos; cambiar de workspace cancela los
  anteriores y limpia el estado; logout (`reset`) los cancela; un error de un listener marca la sección
  como `error`, libera sus listeners y `ensureLoaded(..., { force: true })` reintenta.
- **Impacto previsto sobre lecturas Firestore (estimación estructural; no medida contra Firestore):**
  - _Hoy_ (Dashboard): `financialYears/{año}` 2 veces (`getDoc` + `onSnapshot`; documento de tamaño
    máximo) + **todos** los años (`getFinancialHistory`) + por sección 1 `getDoc` de config y 1 consulta
    por categoría visitada; además `refreshLoadedCategories` **vuelve a consultar** cada categoría
    cargada en cada sincronización de workspace, y cada página fuerza `financialYearsStore.load(…, true)`.
  - _Fase 2_ (cuando se consuma): 4 configs + los documentos de las 4 colecciones **una vez** (N =
    tamaño del modelo) y después solo los documentos modificados. Incrementos inevitables: se leen
    también las categorías no visitadas (acotado por el tamaño del modelo) y se mantienen 8 listeners en
    lugar de 1. Una reconexión tras más de 30 minutos sin conexión vuelve a cobrar los documentos de
    cada listener. Se eliminan las relecturas por `refreshLoadedCategories`/`force`.
  - La comparación real (documentos del workspace de producción) queda para la Fase 3, con el contexto ya
    consumido; no se ha accedido a producción.
- **Tests añadidos (16; total 743 pasan):**
  - `test/stores/financial-model-context.test.js` (13): idle/loading/ready; plan `null` hasta que las
    cuatro secciones y el workspace están listos (sin ceros); snapshot vacío solo de caché ignorado;
    modelo vacío ⇒ ceros; plan idéntico a `buildAnnualPlan` con los mismos datos y **sin** lecturas de
    FY ni lecturas legadas; **mismo modelo y distinto histórico ⇒ resultados idénticos**; el plan no
    incorpora tracking, reconciliaciones ni correcciones; Free/Pro (valor de inmueble distinto) y reloj
    del demo (`2026-11-26`); propagación de cambios ajenos y de una sincronización de Investments
    (activo + dividendos) con el plan recalculado una vez y compartido (`useFinancialModel()` único);
    una suscripción por sección/workspace (llamadas repetidas y `loadConfig/loadCategory/force/refresh`
    no abren ni leen de más); documentos persistidos en bruto con valoración efectiva solo al leer;
    cancelación en `stop`, `reset` y cambio de workspace con eventos tardíos ignorados; error ⇒ `error`,
    sin plan, listeners liberados y reintento; espera del entitlement del workspace.
    Comprobado que el test de eventos tardíos **falla** si se elimina la guarda de suscripción activa.
  - `test/services/model-subscriptions.test.js` (3): dos listeners por sección y cancelación conjunta;
    IDs, defaults de config ausente y semántica de `settled`; sección inválida.
  - Los 96 tests de stores existentes y los de `test/functions` siguen pasando sin modificarlos.
- **Cuestiones abiertas / riesgos pendientes:**
  1. **Carrera inicial de eventos locales:** una mutación propia aplica su respuesta al estado y el
     snapshot posterior confirma; si el snapshot llegara antes de la respuesta de la callable el estado
     queda igual tras ambos (se reemplaza por el snapshot). No se ha observado incoherencia, pero no hay
     test contra Firestore real.
  2. **Valor de inmuebles/hipotecas modelados:** el plan los calcula en memoria con
     `calculatePositionsAt`; `refreshModeledPositions` sigue persistiéndolos (D-5, Fase 5). Para la
     hipoteca con gasto vinculado el plan usa el calendario de pagos igual que el motor actual.
  3. **Offline sin caché:** una sección vacía nunca asentada permanece `loading`. Aceptado; se revisará
     con los consumidores en Fase 3 (¿timeout con estado `error`?).
  4. **`useFinancialModel` global:** el contexto compartido asume una instancia de Pinia por aplicación;
     `disposeFinancialModel()` existe para tests.
  5. **Quién llama a `ensureLoaded`:** se decide en la Fase 3 (`AppLayout.synchronizeWorkspace`).
     Mientras tanto la carga legada y `watchModel` no deben mezclarse sobre un mismo workspace en
     producción: el diseño lo tolera (la carga legada se convierte en no-op), pero no está en uso.
- **Dependencias:** Fase 1. **Aceptación:** cumplida (lint, tests y build verdes; el módulo funciona con
  FY vacío e inaccesible; no se modificó ninguna página).
- **Eliminable en fases posteriores:** `refreshLoadedCategories` y las cargas `force` tras mutaciones
  (Fase 3); `getCategory*` por categoría cuando ya no haya consumidores (Fase 3/7).

### Fase 3 — Dashboard, Plan, What If, Strategy, Milestones y lectura de Progress

- **Objetivo:** ningún consumidor de situación actual/plan lee FY; Progress compone el año en curso.
- **Archivos:** `WorkspaceDashboardPage`, `PlanPage`, `WhatIfPage`, `WhatIfStrategyPage`, `AssetsPage`,
  `AssetCategoryPage`, `LiabilitiesPage`, `LiabilityCategoryPage`, `IncomePage`, `IncomeCategoryPage`,
  `RealEstateModelPage`, `MortgageDetailPage`, `ExpensesPage`, `ExpenseCategoryPage`, `AppLayout`,
  `milestones-store`, `domain/milestones/calculations.js`, `domain/financial/history.js`,
  `calculation-context.js`, `ProgressPage`, `shared/positions/annual-projection.js` (`composeCurrentYear`),
  i18n (comentario de Progress).
- **Cambios concretos:** sustituir `financialYearsStore.get` por el plan del modelo; `positionMonth`
  = mes actual; quitar `load(..., true)` tras mutaciones; histórico = FY (meses cerrados) +
  mes actual del modelo; widgets históricos del Dashboard aislados con estado propio (D-1);
  Progress usa `composeCurrentYear` y muestra el comentario explicativo.
- **Dependencias:** Fase 2. **Riesgos:** cambio visible de cifras (D-3); regresión de tiempo real
  (R-6); páginas que dependían de `financialYearsStore.loading`. **Tests:** adaptar
  `calculation-context`, `what-if-financial-year`, `overview-metrics`, `strategy-simulation`,
  `milestones`, `history`, `milestones-store`, `financial-years-store`; nuevos: Dashboard/Plan/What If
  con `financialYearsStore` sin datos, `composeCurrentYear` (años anteriores solo FY; año actual
  cerrado + plan; sin Rolling 12), huecos históricos. Verificación visual desktop/móvil y
  `/design-system` no cambia.
- **Aceptación:** `grep` de `financialYearsStore` en páginas de Dashboard/Plan/What If/Strategy/Assets/
  Liabilities/Income/Expenses = vacío; dos workspaces con mismo modelo y distinto histórico ⇒ mismos
  números en Dashboard/Plan/What If/Strategy.
- **Eliminable:** `load(..., true)` tras mutaciones, cargas de FY en `RealEstateModelPage`,
  `MortgageDetailPage`, `ExpensesPage`, `ExpenseCategoryPage`; bloqueo de `AppLayout` sobre FY.

**Implementación (8 de diciembre de 2026).**

- **Contexto compartido:** `AppLayout.synchronizeWorkspace` llama a `useFinancialModel().ensureLoaded` y
  a `financialYearsStore.ensureCurrentPeriod` (materialización de backend sin lectura ni listener,
  no bloqueante); `financialModel.stop()` en reset y cambio de ruta. Desaparece la carga bloqueante
  de FY. El modelo falla con estado `error` a los 20 s si una sección no se completa (offline sin
  caché), reutilizando los estados de error/reintento existentes.
- **Consumidores migrados (orden aprobado):** (1) Assets, Liabilities, Income y sus páginas de
  categoría/detalle, `RealEstateModelPage` y `MortgageDetailPage`; (2) `ExpensesPage` y
  `ExpenseCategoryPage` (solo se eliminó la recarga forzada de FY); (3) `PlanPage`, `WhatIfPage`,
  `WhatIfStrategyPage` (`positionMonth` = mes actual del plan); (4) KPIs del Dashboard, que ya no
  esperan al histórico ni a los logros; (5) `milestones-store` (situación actual desde el plan, FY
  solo como histórico); (6) Progress y el Dashboard comparten `progressDocuments` del store, que usa
  `composeCurrentYear` (`shared/positions/annual-plan.js`); (7) widgets históricos del Dashboard
  (tendencia de net worth, progreso) leen FY de forma aislada y no bloqueante (D-1).
- **Limpieza:** eliminados `refreshLoadedCategories` (assets, liabilities), las recargas forzadas de
  FY tras mutaciones, los estados `financialYearsStore.loading/errorFor` en estas páginas y los
  imports de año actual. Los cálculos de dominio (`calculation-context`, `history`, `milestones`,
  selectores) **no cambian**: reciben el plan con la misma forma que un FY.
- **Siguen leyendo FY (por diseño):** `ExpenseTrackerPage`, `ExpenseTrackingManager` (Tracker, Fase 4),
  `HomePage` (solo `clearWorkspace`) y el histórico de Progress/Dashboard/Milestones
  (`getFinancialHistory`).
- **Tests nuevos/adaptados:** `composeCurrentYear` (3), `model-watch` (3: timeout, sin timeout tras
  settle, evento obsoleto), `ensureCurrentPeriod` (2), `milestones-store` (modelo mockeado, sin lectura
  de FY), `financial-model-context` (el modelo nunca lee FY).
- **Lecturas de Firestore (estimación estructural, no medida):** no se han medido en el emulador. Por
  sección hay 2 `onSnapshot` (config + colección completa) y 1 lectura histórica
  (`getFinancialHistory`) en lugar de `getDocs` por categoría más lectura/listener de FY. Medición en
  emulador pendiente.
- **Riesgos abiertos:** (i) tras una mutación hay un breve intervalo hasta que llega el snapshot
  (formularios conservan los valores guardados); (ii) el año en curso de Progress usa los meses
  registrados leídos al cargar el histórico, no en tiempo real, hasta la Fase 4; (iii) la
  materialización de FY sigue escribiendo meses futuros hasta la Fase 4/7.
- **Resultado:** `lint:check`, `npm test` (749 pasados, 14 omitidos) y `npm run build` correctos.

**Estabilización de la Fase 3 (8 de diciembre de 2026).**

- **Dependencias residuales eliminadas:** todas las páginas (`ExpensesPage`, `ExpenseCategoryPage`,
  `InvestmentPortfolioPage`, `CashModelPage`, `PlanPage`, `WhatIfPage`, `WhatIfStrategyPage`,
  `ExpenseTrackerPage`, `ExpenseTrackingManager`) cargan con `useFinancialModel().ensureLoaded`. Se
  eliminaron de los cuatro stores `loadConfig`, `loadCategory`, `categoryLoading` y todo su estado de
  peticiones; de los servicios `getAssetsConfig`, `getCategory*` y sus helpers en `position-model`.
  Se conserva `loading` (estado de la suscripción) y `loadedWorkspaceId` (guarda de mutaciones).
- **Defecto corregido:** una suscripción sustituida (cambio de workspace) dejaba sin resolver la
  promesa de `ensureLoaded` del workspace anterior; `stop()` la resuelve ahora.
- **Tests:** `financial-category-stores` y `expenses-store` reescritos sobre la suscripción;
  `progress-composition` (Use model / Use tracked / Add both, futuros persistidos ignorados, meses
  ausentes, ejercicios anteriores, series derivadas); `model-realtime.emulator` (9 escenarios contra
  Firestore del emulador con SDK real: carga sin FY, tiempo real entre miembros, valor de Investments
  y renta actualizados fuera de la página, scope por miembro, modelo vacío, cambio de workspace sin
  contaminación, error de permisos y recuperación, mismos resultados con distinto histórico, Free).
- **Validado con emulador:** Firestore en puerto aislado (el emulador del usuario no se tocó).
- **No realizado (queda pendiente, no superado):** comprobación manual en navegador de las páginas
  (carga, errores, navegación, tras mutaciones): no hay Auth/Functions emulados en marcha ni acceso a
  navegador en esta sesión; el orden «respuesta de mutación frente a snapshot» solo está cubierto por
  tests unitarios con mocks, no con callables reales; lecturas de Firestore sin medir; `test:rules`
  no se ejecutó (Rules sin cambios); demo y Tracker solo cubiertos por tests unitarios.
- **Criterio obligatorio de Fase 4:** Progress debe actualizarse tras reconciliar un gasto (hoy el año
  en curso usa los meses registrados leídos al cargar el histórico).
- **Resultado:** `lint:check`, `npm test` (744 pasados, 23 omitidos: 14 previos + 9 de emulador) y
  `npm run build` correctos.

### Fase 4 — Tracker y sincronización del mes abierto

- **Objetivo:** el backend escribe únicamente el mes abierto, y lo crea si falta.
- **Archivos:** `functions/features/financial-years/{open-month.js (nuevo), callable.js, triggers.js, service.js}`,
  `financial-model/service.js`, `expense-tracking/service.js`, `investment-portfolios/service.js`,
  `functions/index.js`, `financial-years-store` (llamada a ensure).
- **Cambios concretos:** `applyModelToOpenMonth` (§4.4); `mutateFinancialModel` y
  `mutateExpensePlanning` dejan de lanzar si falta el año y escriben un mes; `ensureFinancialYear`
  → `ensureOpenMonth` (sin `refreshModeledPositions`/`synchronize…`); portfolio actualiza fuente y mes
  abierto en una transacción y elimina `financialProjectionDirty`/`pendingSections`/`rebuildFinancialYearImpl`;
  Tracker crea el mes abierto si falta y mantiene el rechazo de futuros; trigger de config reducido.
  La guarda calendario → mes cerrado. No se crean futuros.
- **Dependencias:** Fase 3 (nadie lee futuros). **Riesgos:** contención del documento anual; carrera de
  medianoche; portfolio: respuestas externas obsoletas (se conservan `operationId`, versión y URL);
  Free/Pro y demo. **Tests:** reescribir `financial-model-service`, `expense-planning-service`,
  `expense-tracking-service`, `investment-portfolios-service`, `exports`; nuevos: mutación no modifica
  meses pasados (aunque el schedule no se haya ejecutado), no se persisten futuros, preserva
  registros y decisiones del mes abierto, creación del mes en workspace nuevo y en cambio de año,
  carrera de medianoche, portfolio atómico (fallo ⇒ ni fuente ni mes).
- **Aceptación:** tras cualquier mutación `months` solo contiene ≤ mes actual y los meses pasados son
  byte-idénticos a antes; las pruebas de Tracker (§8.3) pasan.
  **Implementación (8 de diciembre de 2026).**

- **Primitiva única:** `applyModelToOpenMonth` (pura, en `financial-years/projection.js`, reutiliza los
  constructores compartidos de la Fase 1) más `syncOpenMonth` y `readOpenMonthSources`
  (`financial-years/service.js`). El mes modificable lo fija el calendario (`today` Europe/Madrid), no
  `positionStatus`: la función rechaza un mes distinto del actual, devuelve `closed` sin escribir si
  el mes ya está congelado (y `syncOpenMonth` reintenta con el mes nuevo si el reloj avanzó) y deja
  todos los demás meses **por referencia**. Si el mes falta lo crea completo; si existe, refresca solo
  las secciones afectadas conservando metadatos de posición y recalculando expenses desde el
  documento de tracking del mes (registros y decisiones sobreviven). No se rellenan meses históricos
  ausentes ni se generan futuros.
- **Rutas migradas:** `mutateFinancialModel` y `mutateExpensePlanning` (ya no lanzan si falta el año;
  crean el mes con las lecturas previas a cualquier escritura), `ensureFinancialYear` (callable;
  `createOnly` si nada cambió), trigger `onModelConfigWritten` (solo `syncOpenMonth`), Tracker
  (crea el mes abierto si falta; un mes pasado nunca registrado se sigue rechazando; futuros
  rechazados) y sincronización de portfolio (activo, dividendos y mes abierto en **una** transacción,
  con `overrides`). `rebuildFinancialYear`, `positionStartMonth`, el re-export de Fase 1 y el reintento
  fuera de transacción de portfolio desaparecen; `closePreviousFinancialPositionMonth` ya no fabrica
  un mes ausente (devuelve `missing`).
- **Recuperación equivalente:** `financialProjectionDirty`/`pendingSections` ya no se escriben; un
  documento heredado con el flag se resuelve en su siguiente sincronización (se aplican sus secciones
  al mes abierto y el flag desaparece). Las lecturas heredadas (`portfolioCacheIsFresh` y cliente) se
  retiran en la Fase 7.
- **Progress (criterio obligatorio):** el año en curso se compone con el registro **vivo** del
  `financialYearsStore` (listener del Tracker y del backend) y solo cae al histórico leído si aún no
  está; la carga es en segundo plano y no bloquea KPIs. Una conciliación en el Tracker se refleja en
  Progress/Dashboard sin recargar.
- **Tests:** `financial-years-service` (frontera del mes abierto: solo un mes, futuros persistidos por
  referencia, mes cerrado, mes pasado sin cerrar, año/mes nuevos, decisiones del Tracker, metadatos,
  `createOnly`, borrado pendiente), `financial-model-service` (mes creado sin año; resto de meses por
  referencia; mes congelado), `expense-planning-service`, `expense-tracking-service` (creación del
  mes abierto; mes pasado ausente rechazado), `investment-portfolios-service` (fuente y mes en la
  misma transacción, sin escritura si falla el mes, flag heredado), `milestones-store` (registro
  vivo). Con emulador y SDK reales: `test/security` (14) y `test/integration` (9) pasan; se ejecutan
  **por separado** porque la suite de Rules limpia Firestore.
- **No verificado:** carrera real de medianoche (solo con reloj simulado), contención de transacciones
  sobre el documento anual con carga concurrente, callable/trigger desplegados y medición de lecturas
  y escrituras de Firestore (sin medir). Los datos reales conservan meses futuros hasta la Fase 7.
- **Documentación canónica:** `FINANCIAL_ENGINE.md`, `DATA_MODEL.md` y `ARCHITECTURE.md` actualizados
  al contrato de la Fase 4. `DATA_MODEL.md` aún describe el cierre mensual y D-5 como hoy (Fase 5).
- **Resultado:** `lint:check`, `npm test` (755 pasados, 23 omitidos) y `npm run build` correctos.

- **Eliminable:** `updateFinancialYearProjection` (salvo hasta Fase 7 si algún test lo usa),
  `positionFromMonths`/`expenseFromMonth`/`incomeFromMonth`/`positionObservedMonth`, `positionStartMonth`,
  `rebuildFinancialYear` (callers), `financialProjectionDirty`, `pendingSections`, `rebuildFinancialYearImpl`,
  el re-export temporal de Fase 1.

### Fase 5 — Ciclo de vida de FinancialYears y cierre mensual

- **Objetivo:** cierre idempotente y tolerante a fallos sin fabricar historia.
- **Archivos:** `close-month.schedule.js`, `financial-years/service.js` (`rolloverFinancialMonth`),
  eliminación de `synchronizeFinancialYearPositions`, `previousFinancialPositionMonthIsClosed`,
  `closePreviousFinancialPositionMonth`, `writeFinancialYearPositionMonth` (refactor) y de
  `refreshModeledPositions` (persistencia solo en el rollover, D-5).
- **Cambios concretos:** §4.5 completo; catch-up de meses sin cerrar; cierre tardío = congelar; cruce de
  año en una transacción; logging por workspace (sin cambios de política D-012).
- **Dependencias:** Fase 4. **Riesgos:** dos documentos en una transacción; schedules solapados;
  decisión D-4 (qué se refresca en cierre puntual). **Tests:** reescribir `close-month-schedule` y
  `financial-years-service`: completo, **idempotente**, reintento tras fallo parcial, fallo de
  Google Sheets no bloquea, cierre tardío preserva valores, catch-up de varios meses, sin mes previo
  no se fabrica, cambio de año, demo excluido, `deletionPendingAt`.
- **Aceptación:** matriz de fallos §8.3 verde; ningún camino reconstruye un mes pasado con el modelo.
- **Eliminable:** ver arriba; `refreshModeledPositions` (si D-5 lo aprueba).

**Implementación (8 de diciembre de 2026, sin commit).**

- `rolloverFinancialMonth(firestore, workspaceId, today)` en `financial-years/service.js`, una
  transacción: cierra los meses `positionStatus: 'current'` anteriores al mes del calendario (años
  `active` incluidos, vía consulta de igualdad sin índice nuevo) conservando valores y
  reconciliaciones, con `positionClosure` `scheduled` (día 1) o `recovery` (tardío) y
  `positionClosedAt`; cierra el año anterior si no quedan meses `current`; crea el mes actual con
  `applyModelToOpenMonth` solo si falta. Idempotente: el reintento no escribe. No fabrica meses, no
  convierte proyecciones antiguas sin `positionStatus`, no toca meses futuros persistidos (Fase 7).
- `close-month.schedule.js` (misma función programada; concurrencia 3, reintentos, demo y
  `deletionPendingAt` excluidos): rollover primero, portfolios después sobre el mes nuevo; la
  sincronización de portfolios se reintenta aunque el rollover ya estuviera aplicado. D-4: el cierre
  ordinario no refresca posiciones; una valoración posterior nunca entra en el mes cerrado.
- `applyModelToOpenMonth` marca el mes abierto con `positionStatus: 'current'` y `positionAsOf`.
- **`refreshModeledPositions` eliminada.** Responsabilidades: (a) persistir valor de inmueble/saldo de
  hipoteca → eliminada, se derivan en memoria con `calculatePositionsAt` (activo, pausado con corte,
  manual); los mutadores y `setValueSource` ya escriben el valor efectivo en cada transición, que es
  lo único que el estado pausado sin corte o manual necesita; (b) marcar `valueSource: 'model'` →
  innecesario, `resolveModelManagement` lo trata como defecto; (c) lista de secciones cambiadas para
  `ensureFinancialYear` → el callable solo abre o refresca el mes abierto. Para no dejar lecturas
  obsoletas, `itemsForCategory` de `assets-store` y `liabilities-store` aplican
  `src/domain/financial/effective-positions.js` (motor compartido con entitlement y fecha de
  referencia); se retira `effectiveRealEstateValue` del cliente.
- Eliminado: `synchronizeFinancialYearPositions`, `writeFinancialYearPositionMonth`,
  `closePreviousFinancialPositionMonth`, `previousFinancialPositionMonthIsClosed`,
  `firstObservedPositionMonth`, `periodsBetween`, `lastDateOfPeriod` y el retorno
  `modeledPositions/financialPosition` del callable (`ensureFinancialYear` conserva el nombre, D-10).
- Pendiente para Fase 7: `updateFinancialYearProjection` (solo fixtures), `projectionState` (lo usa
  `history.js`), flag legado `financialProjectionDirty` de portfolios, poda de futuros.
- Tests: `financial-years-service` (rollover: cierre completo, año nuevo, idempotencia, recuperación
  tardía, no fabricación, proyecciones antiguas, mes abierto previo, workspace nuevo, demo,
  `deletionPendingAt`, modelos dinámicos activo/pausado/manual sin escrituras en fuentes),
  `close-month-schedule`, `effective-positions`, y
  `test/integration/monthly-rollover.emulator.test.js` (Admin SDK real).

### Fase 6 — Edición histórica manual

- **Objetivo:** corregir valores históricos de assets, liabilities, income y expenses no reconciliados.
- **Archivos:** nuevo `functions/features/financial-years/history-correction.{callable,service}.js`,
  `functions/shared/…` (validación y recálculo de agregados reutilizando `allocateMoneyByOwnership` y la
  suma de `applyTrackingMonth`), `services/firebase/financial-history.service.js`, UI en Progress →
  View details (ubicación a confirmar), i18n, `functions/index.js`.
- **Dependencias:** Fases 3 y 5. **Riesgos:** documentos v1; doble contabilización con Tracker;
  ownership; autorización (frontera Admin SDK, demo, Free/Pro: no es una capacidad Pro). **Tests:**
  la corrección no modifica el modelo ni otros ítems/meses; recalcula agregados y `memberValues`;
  rechaza ítems con tracking; rechaza mes abierto/futuro/inexistente; permisos; Rules sin cambios.
- **Aceptación:** criterios §8.3 de corrección manual; revisión visual de la UI.
- **Eliminable:** nada.

**Implementación (8 de diciembre de 2026, sin commit).**

- Backend: callable `correctFinancialHistoryValue` (`history-correction.callable.js`) →
  `correctFinancialHistory` (`history-correction.service.js`), una transacción que lee workspace, año y
  (gastos) el documento de Tracker del mes y actualiza solo `months.{MM}.{sección}` y `updatedAt`.
  Validaciones: autenticación, `canWrite`, demo rechazado, membership, periodo anterior al mes del
  calendario, mes existente con `positionStatus: 'closed'`, ítem existente y único, importe
  `typeof number` no negativo (`normalizeNonNegativeMoneyOrNull`). Nunca lee el modelo.
- Cálculo puro compartido: `functions/shared/positions/history-correction.js`. Reparto por miembro con
  `allocateMoneyByOwnership` sobre la proporción de los `memberValues` históricos del ítem; agregados de
  subcategoría recalculados con `addMaps`. Gastos: solo `source: 'model'` y `actual == null`, y sin
  entradas ni decisión `tracked`/`combined` en el Tracker; se cambian `estimated`, `effective` y los
  mapas de miembros. No se usa `positionClosure` (conserva su significado); la traza es `updatedAt`.
- Frontend: no existía «View details» por ítem en Progress; se añadió `HistoricalRecordsCard.vue` bajo la
  vista Evolution (sustituido después por la pestaña History de Progress, `HistoryExplorer.vue`) (mes cerrado → sección → ítems, diálogo con `AppFormDialog`, aviso «no afecta al
  Financial Model»). Gastos reconciliados muestran «Reconciled in Tracker» y enlazan al Tracker del mes
  (`?period=`). Oculto en el demo. Tras guardar, `milestonesStore.refreshHistory()` relee el historial
  compartido (Progress, Dashboard histórico y Milestones); el plan y los KPIs actuales no se recargan.
- Limitaciones: solo meses `closed` (los meses antiguos sin `positionStatus` no se ofrecen hasta la
  auditoría D-6 de la Fase 7); ítems recogidos en cero con varios miembros no se pueden corregir
  (ownership no inferible); Dashboard/Progress de años anteriores se actualizan al releer el historial
  (el año en curso conserva la suscripción en vivo); sin pruebas en navegador.
- Tests: `history-correction-service` (17), `history-records`, `milestones-store` (refresh) y
  `test/integration/history-correction.emulator.test.js` (Admin SDK real, concurrencia con el Tracker).

### Fase 7A — Auditoría de datos persistidos (solo lectura, D-6)

**Método.** Dos scripts temporales fuera del repositorio (`/private/tmp/claude-501/s/402750411876/scratchpad/audit-d6*.mjs`) que
solo emiten peticiones HTTP `GET` a la API REST de Firestore con la sesión de Firebase CLI ya iniciada (una única
función de red con `method: 'GET'`; ningún callable, trigger, sincronización ni escritura). El informe contiene
solo recuentos y metadatos de estructura: sin importes, nombres, correos ni identificadores. Sin cambios en
código, Rules ni índices. Total: 4 + 12 peticiones de lectura.

**Alcance real de producción (8 dic 2026).** 1 workspace (sin `deletionPendingAt`); el workspace
`worthward_demo` **no existe** en producción (su cobertura sigue siendo la del emulador/seeder). 1 documento
`financialYears` (2026): `schemaVersion: 2`, `status: 'active'`, claves de primer nivel esperadas
(`year`, `schemaVersion`, `status`, `months`, `projectionState`, `generatedAt`, `updatedAt`). Ningún documento de
años anteriores o futuros; ningún mes futuro. `expenseTracking`: **0 documentos** (sin entradas ni reconciliaciones).
Fuentes: 10 assets (4 de categoría `investment`), 1 liability, 3 income, 46 expenses, 13 achievements.

| Mes (2026) | `positionStatus` | `positionAsOf` | `positionCalculatedAt`  | `positionClosure` | Clasificación                                                                                                                                                |
| ---------- | ---------------- | -------------- | ----------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01–09      | —                | —              | —                       | —                 | Proyección **nunca observada** (anterior a `projectionState.*InitializedMonth = '10'`); con posiciones (10 assets, 1 liability), ingresos y gastos completos |
| 10         | `closed`         | 2026-10-31     | 2026-11-06              | —                 | Cierre **tardío heredado**: se calculó 6 días después del fin de mes (backfill de `synchronizeFinancialYearPositions`), sin `valuation`                      |
| 11         | `closed`         | 2026-11-30     | 2026-12-01 00:05 Madrid | —                 | Cierre puntual del schedule (válido), con `valuation`                                                                                                        |
| 12         | `current`        | 2026-12-07     | 2026-12-07              | —                 | Mes abierto (válido)                                                                                                                                         |

Otros hallazgos: ningún mes con `positionClosure` (todos los cierres son anteriores a la Fase 5); ningún `current`
fuera del periodo; los 470 ítems de gasto son `source: 'model'`, `actual: null` y con forma actual
(`estimatedMemberValues`, `effective`); ninguna reconciliación que proteger. `projectionState` existe
(`assetsInitializedMonth = liabilitiesInitializedMonth = '10'`). Flags heredados: **un** asset de portfolio conserva
`detail.portfolio.sync.financialProjectionDirty = false` y `pendingSections = []` (junto a metadatos de sync
vigentes). `firestore.indexes.json` mantiene exenciones para `financialYears.months` y `totals`; `totals` no
existe en el documento.

**Qué es histórico válido.** Sin usar el modelo actual: 11 (válido por evidencia de cierre puntual) y 12 (abierto).
El mes 10 es histórico _probable_ pero no inequívoco: cerrado por el mecanismo antiguo seis días tarde; sus
valores dinámicos son calculables a fin de mes pero los manuales pueden reflejar el 6 de noviembre, y no hay
evidencia de Tracker. Los meses 01–09 **no** son historia: no tienen estado, instante de observación ni
reconciliaciones, y su evidencia persistida (`projectionState`) los sitúa antes de la primera observación.

**Dependencia funcional crítica.** `src/domain/financial/history.js` (`isHistoricalPositionMonth`) usa
`projectionState` como frontera para excluir 01–09 de las series de posiciones (patrimonio). Retirar
`projectionState` sin decidir qué hacer con esos meses los convertiría en historia válida. Además, los flujos
(ingresos/gastos) de 01–09 son estimaciones del modelo que hoy se suman a los totales anuales de 2026 como
registros; borrarlos o excluirlos cambia esos totales en Progress.

**Clasificación y actuación propuesta.**

| Dato                                                                               | Actuación recomendada                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meses 11 y 12, `schemaVersion: 2`, estructura de ítems, ownership y `memberValues` | Conservar sin cambios                                                                                                                                                                                             |
| Mes 10                                                                             | Conservar por incertidumbre (editable con la Fase 6); decidir si se acepta como histórico válido (D-11)                                                                                                           |
| Meses 01–09                                                                        | **Requiere decisión funcional (D-12):** (a) eliminar los meses nunca observados tras copia de seguridad, (b) conservarlos y sustituir `projectionState` por un marcador explícito, o (c) conservarlos sin cambios |
| Meses futuros                                                                      | No hay ninguno: nada que eliminar                                                                                                                                                                                 |
| `projectionState`                                                                  | Eliminar solo tras D-12; hasta entonces es funcional                                                                                                                                                              |
| `financialProjectionDirty` / `pendingSections` (1 asset)                           | Eliminar el campo tras retirar sus lectores (7B); valor actual `false`/`[]`, sin pérdida                                                                                                                          |
| `positionClosure` en cierres antiguos                                              | Normalizar **no**: no hay evidencia para distinguir `scheduled`/`recovery` de forma fiable; el mes 11 podría marcarse `scheduled` por su `positionCalculatedAt`, aunque es opcional                               |
| Exención `totals` en `firestore.indexes.json`                                      | Eliminar (7B, sin impacto de datos)                                                                                                                                                                               |
| Reconciliaciones, ownership, referencias                                           | Sin riesgo actual: ningún documento de Tracker; todos los ítems son `model`                                                                                                                                       |

`schemaVersion: 2` puede mantenerse: ningún documento es v1 ni tiene una forma que obligue a versionar; la transición
solo elimina meses/campos, no cambia la estructura de los conservados.

**Procedimiento de transición (7C, no implementado; requiere autorización expresa).** Script en
`functions/scripts/` con dry-run por defecto, `--apply` explícito y restringido al proyecto indicado.

1. **Orden seguro.** (a) Desplegar primero el código 7B: lee los datos antiguos sin cambios (meses 01–09 sin
   estado quedan fuera de histórico y flujos; `projectionState` y los flags se ignoran) y conserva el callable
   `ensureFinancialYear` y el schedule `closeMonthlyFinancialPositions`, por lo que los clientes Android ya
   instalados siguen funcionando antes y después de la limpieza. (b) Verificar el despliegue con lecturas.
   (c) Solo entonces ejecutar la transición de datos. Nunca a la inversa.
2. **Dry-run.** Clasifica cada mes (01–09 sin `positionStatus`, 10/11 `closed`, 12 `current`) y lista exactamente
   qué se borraría; aborta ante cualquier documento fuera de lo esperado (otra versión, mes futuro con estado,
   `closed` con Tracker incoherente, año distinto de 2026, workspaces no previstos). No escribe nada.
3. **Copia verificable.** JSON local de los documentos afectados con `updateTime` y hash SHA-256 por
   documento, releído y comparado antes de continuar; más export gestionado/PITR si está habilitado (no
   verificado en 7A). Sin copia verificada no se aplica.
4. **Alcance exclusivo del borrado.** Solo `months.01`–`months.09` de 2026 y los campos heredados autorizados
   (`projectionState`, `financialProjectionDirty`, `pendingSections`). Octubre, noviembre y diciembre no se
   tocan. Escritura por documento en transacción con precondición `updateTime`, `FieldValue.delete()` sobre
   rutas explícitas (nunca reescribir el documento) e idempotente.
5. **Postvalidación.** Meses 10/11/12 iguales campo a campo a la copia; 01–09 y campos heredados ausentes;
   Progress/Dashboard coinciden con lo esperado; reejecución sin cambios.
6. **Restauración segura.** `--restore` (también con dry-run) restaura solo las rutas borradas, por documento,
   comparando el estado actual con el posterior a la transición: si un campo cambió después de la copia
   (cierre del schedule, corrección histórica, mutación del mes abierto) no se sobrescribe y se informa. Nunca
   se restaura el documento completo.

**Inventario de código heredado → alcance de 7B (sin eliminar nada todavía).**

- `projection.js`: `updateFinancialYearProjection` (+ `assertExpenseBoundary`, `positionFromMonths`,
  `expenseFromMonth`, `incomeFromMonth`, `positionObservedMonth`) no tiene consumidores de producción; solo 10
  ficheros de test lo usan como fixture → sustituir por un builder de test y eliminar.
- `projectionState` (escritura en `applyModelToOpenMonth`, `hasPositionValue`, lectura en `history.js`) → depende
  de D-12.
- `financialProjectionDirty` / `pendingSections`: lectores en `functions/.../investment-portfolios/service.js`
  (líneas ~275 y ~687) y `src/services/firebase/investment-portfolios.service.js` (~68), más sus tests.
- `financial-years/service.js`: `currentMonth()` sin uso; `madridToday`/`currentYear` duplican
  `dateInFinancialTimeZone`; cabecera del módulo desfasada.
- Nombres: `ensureFinancialYear` (callable; D-10: se conserva hasta 7B por clientes Capacitor instalados),
  `ensureCurrentPeriod`/`refreshCurrentPeriod` (7 referencias) → `ensureOpenMonth`; `close-month.schedule.js`,
  `closeMonthlyFinancialPositions`/`closeWorkspaceFinancialPosition` describen ahora el rollover; prefijo
  `financialYear*` de los selectores (opcional).
- Tests/fixtures: `financial-year.test.js`, `financial-years-service.test.js`, `annual-plan.test.js`,
  `progress-composition.test.js`, `history.test.js`, `expense-*`/`financial-model-service` y los integration/security
  que construyen años con el builder antiguo.
- Índices: eliminar `totals`; justificar o retirar `months`. Documentación: `DEMO.md`, referencias a
  `projectionState` y a la arquitectura anual en `DATA_MODEL.md`/`ARCHITECTURE.md`, y el cierre del plan.
- Demo: el seeder construye `financialYears` desde el export; verificar en el emulador que el demo no depende de
  `projectionState` ni de meses futuros antes de eliminarlos.

**Decisiones nuevas.** D-11: ¿se acepta el mes 10 (cierre tardío heredado) como histórico válido? Recomendado: sí,
conservarlo (el usuario puede corregirlo). D-12: tratamiento de los meses 01–09 (opciones arriba). Recomendado: (a)
eliminarlos tras copia de seguridad, previa confirmación de que el usuario acepta que los totales anuales de 2026
dejen de incluir esas estimaciones; es la única opción que permite retirar `projectionState` sin convertir
proyecciones en historia.

### Fase 7B — Limpieza final de código y contratos

D-11 y D-12 aprobadas: se conservan octubre, noviembre y diciembre de 2026; enero–septiembre se eliminarán solo
en la 7C, previa copia de seguridad. `schemaVersion: 2` se mantiene y se elimina la compatibilidad con la
arquitectura anterior.

**Implementación (8 de diciembre de 2026, sin commit; sin escrituras en producción ni despliegue).**

- Contrato de estado de mes (sustituye a `projectionState`): `closed`/`current` = registro; `projected` = estimación
  solo en memoria; sin estado = nunca observado. `history.js` solo trata como histórico de posiciones `closed` y
  `current`; los flujos anuales usan `closed`, `current` y `projected`; `isIncompleteYear`/`flowMonthsOf` y los
  campos `incomplete`/`recordedMonths` de cada punto anual. `composeCurrentYear` solo toma como registro los meses
  `closed`/`current` hasta el mes abierto, marca el plan futuro como `projected` y el mes abierto de respaldo
  como `current`; no promociona meses sin estado. `milestones/calculations.js` marca el mes abierto como `current`.
- Eliminado: `updateFinancialYearProjection` y sus parámetros de frontera (`positionFromMonths`,
  `expenseFromMonth`, `incomeFromMonth`, `positionObservedMonth`), `hasPositionValue`, `assertExpenseBoundary`,
  toda lectura/escritura de `projectionState`, los lectores de `financialProjectionDirty`/`pendingSections`
  (servidor y cliente), `currentMonth`/`currentYear` y el `madridToday` duplicado de `financial-model/service.js`
  (ahora `dateInFinancialTimeZone`), y la exención `totals` de `firestore.indexes.json`.
- Renombrados: `ensureCurrentPeriod`/`refreshCurrentPeriod` → `ensureOpenMonth`/`refreshOpenMonth`;
  `closeWorkspaceFinancialPosition` → `rolloverWorkspace`. Se conservan el callable `ensureFinancialYear` y las
  funciones desplegadas (`closeMonthlyFinancialPositions`) por compatibilidad con clientes instalados y para no
  recrear el schedule; se renombrarán con un despliegue coordinado si se decide.
- Progress: nota «Incomplete years» en la perspectiva Cost of Life & savings (reutiliza `coverage-note`).
- Seeder del demo: `validateFinancialYearFixture` rechaza meses sin `closed`/`current` y `projectionState`;
  `DEMO.md` actualizado. Fixtures de test: `test/support/financial-year-fixture.js` (solo tests).
- Interacción con los datos actuales (sin migrar): en producción, los meses 01–09 no tienen estado, por lo que
  ya quedan fuera del histórico y de los flujos sin depender de `projectionState`; el borrado sigue siendo 7C.
- Tests: ajustados history, annual-plan, progress-composition, milestones, stores, investment-portfolios
  (flags heredados ignorados), seed-demo y fixtures; nuevos: años incompletos y meses sin estado.
- Validación: `lint:check`, `npm test` (776 pasan, 31 omitidos), `build`, Rules 14/14 y integración 17/17 (aparte).
  Corregido un import de `currentYear` en el test de Rules que `npm test` no ejecuta (se detectó al lanzar el
  emulador). Sin validación en navegador (requiere autenticación).
- Pendiente para 7C: ejecución real contra producción (copia, borrado 01–09, descarte de `projectionState` y flags
  residuales), con autorización expresa.

### Fase 7C — Preparación (punto de control, sin despliegue ni escrituras en producción)

- **Script de transición:** `functions/scripts/transition-financial-history.mjs` (+ `lib/`), documentado en
  `docs/operations/FINANCIAL_HISTORY_TRANSITION.md`. Probado en emulador (13 tests: plan sin escrituras,
  aplicación, preservación de 10/11/12 campo a campo, copia verificable con `updateTime`/SHA-256, idempotencia,
  6 bloqueos, rechazo de borrado si los datos difieren de la copia, restauración selectiva sin sobrescribir
  cambios posteriores y CLI de extremo a extremo).
- **Dry-run en producción (8 dic 2026, solo lecturas):** sin bloqueos; coincide con D-6: 9 meses heredados
  (01–09), `projectionState`, 2 flags de portfolio y 3 meses preservados; sin documentos de Tracker.
- **PITR/exportaciones:** `POINT_IN_TIME_RECOVERY_DISABLED`, sin programaciones de backup. La única copia es el
  JSON del script; un export gestionado exigiría activar un servicio de pago (no activado, requiere autorización).
- **Validación funcional en emulador (Auth + Firestore + Functions reales):** workspace nuevo, apertura sin
  `financialYears` previo (solo el mes abierto), creación de assets/income/liabilities mediante
  `mutateFinancialModel`, el mes abierto refleja el modelo, rechazo de no miembros, rechazo de corrección del mes
  abierto y demo de solo lectura. El resto del alcance funcional queda cubierto por tests de dominio/stores/
  integración; la comprobación visual y de interacción (desktop/mobile, loading/error, tiempo real entre
  miembros, Tracker, Progress, Plan, What If, Strategy, Milestones, cambio de workspace, Free/Pro) **queda
  pendiente de verificación manual** (no hay navegador en esta sesión).
- **Compatibilidad Android (hallazgo relevante):** los nombres públicos (`ensureFinancialYear`,
  `closeMonthlyFinancialPositions`, `mutateFinancialModel`…) se conservan y el callable no devuelve nada que el
  cliente antiguo lea. Pero el cliente antiguo (APK/versionCode 13 con la app empaquetada; no existe mínimo de
  versión) calcula los totales anuales sumando los doce meses persistidos de `financialYears`
  (`financialYearFlowValue`: coste de vida anual, ingresos, años financiados, Plan). Con el nuevo contrato, esos
  totales dejan de ser anuales en dos momentos: (1) **1 ene 2027**, el documento 2027 solo tendrá enero, con o sin la
  transición de datos; (2) al **borrar 01–09 de 2026**, el 2026 sumará solo oct–dic. Los estados de loading y las
  posiciones del mes actual siguen funcionando. Además, el backend ya no persiste los valores calculables en los
  documentos fuente (D-5), que un cliente antiguo podría mostrar desactualizados. **Decisión del propietario (resuelta):** no se requiere compatibilidad con versiones
  anteriores de Android; se publicará una versión nueva. No se añade ninguna capa de compatibilidad.
- **Secuencia propuesta:** (1) checks y commits aprobados; (2) `firebase deploy --only functions` (incluye el nuevo
  callable `correctFinancialHistoryValue`) y verificación con lecturas; (3) `firebase deploy --only hosting:app` y
  `firestore:indexes` (solo cambia la exención `totals`; Rules sin cambios, no se despliegan); landing sin cambios,
  no se despliega; (4) dry-run; (5) `--apply` con copia verificada fuera del repo; (6) postvalidación y
  verificación de que 01–09 no reaparecen tras el siguiente `ensureFinancialYear`; (7) nueva build Android.
- **Test inestable de rollover (resuelto):** causa raíz determinista, no una carrera del producto. El fixture
  guardaba el importe a nivel de categoría (`cash.total`), una forma que ningún mes real tiene (los totales de
  categoría se derivan; los importes viven en subcategorías). `syncOpenMonth` sobre un mes aún abierto
  recanonicaliza las secciones no solicitadas (`canonicalSection` conserva solo `subcategories`), por lo que el
  `total` se perdía únicamente cuando esa escritura ganaba la carrera frente al cierre. Reproducido en ambos
  órdenes con el fixture antiguo (se pierde solo si la escritura va primero) y comprobado que con la forma canónica el
  resultado es idéntico en ambos. Corregido el fixture (sin reintentos ni timeouts); 6 ejecuciones seguidas del
  suite de integración completo, 30/30. Una prueba de estrés de 180 escenarios concurrentes tampoco halló fallos
  del código de producción.
- **Revisión del diff:** sin credenciales, logs ni `console.*`/TODO en código de producción; sin referencias
  restantes a las funciones eliminadas (`updateFinancialYearProjection`, `refreshModeledPositions`,
  `synchronizeFinancialYearPositions`, `ensureCurrentPeriod`, `closeWorkspaceFinancialPosition`…); la única mención
  de `projectionState` en código es el validador del seeder que lo rechaza. Retirado código muerto
  (`CORRECTABLE_SECTIONS`) y exportaciones innecesarias (`effectiveExpenseMonth`, `groupBy`,
  `HISTORY_CORRECTION_SECTIONS`, `MODEL_LOAD_TIMEOUT_MS`). `firestore-debug.log` está versionado y modificado por los
  emuladores: no debe incluirse en los commits.
- **Script de transición:** añadido un bloqueo previo (`backup-roundtrip-unstable`) que impide escribir si la
  copia JSON no restaura exactamente los tipos reales del documento; comprobado con los datos reales de
  producción en el dry-run (sin bloqueos).

#### Correcciones posteriores al punto de control (defectos confirmados y resueltos)

- **Cierre mensual y valoraciones deterministas.** Un mes abierto no se actualizaba entre su última
  mutación y el cierre, así que una hipoteca o un inmueble con modelo activo se cerraba con el valor de la
  última sincronización. Ahora un cierre ordinario (`scheduled`) llama a `applyClosingValuations`
  (`functions/shared/positions/close-valuation.js`, motor compartido `calculateManagedValuesAt`) dentro de la
  misma transacción: parchea solo los ítems gestionados por un modelo activo, con la distribución histórica
  de ownership, y solo si (a) el documento fuente no se escribió desde las 00:00 de Madrid del día
  siguiente al fin de mes (`updatedAt`, escrito por todas las mutaciones; ausente = se conserva el valor) y
  (b) el modelo vigente reproduce el valor registrado en su fecha (prueba de que parámetros y Pro no
  cambiaron). Un cierre `recovery` no recalcula. Sin colecciones nuevas ni persistencia periódica (D-5).
  Limitación: una edición manual de un valor entre las 00:00 y el schedule se atribuye al mes anterior
  (los manuales no se tocan, solo los deterministas).
- **Progress.** Las posiciones del mes en curso son las vivas del modelo (`withCurrentPosition`, que ahora
  conserva flujos, reconciliaciones y `flowBasis`); `financialYears` aporta el histórico y los flujos
  efectivos. El patrimonio actual coincide con el del Dashboard para la misma fecha y scope.
- **Suscripciones.** `includeMetadataChanges: true` en las dos suscripciones; solo se reenvían cambios de
  datos o de estado asentado (un evento solo de metadatos no recalcula el plan). Reproducido con el SDK real:
  sin la opción, una colección vacía con caché vacía o caliente nunca se asentaba y el watch fallaba a los 20 s.
  Se mantiene la aceptación de caché no vacía (offline); una caché parcial se corrige con el snapshot del servidor.
- **Tests:** `closing-valuation.test.js` (14), cierre en `financial-years-service.test.js`, `monthly-rollover`
  (emulador, escenario de la hipoteca), coherencia Progress/Dashboard, `model-subscriptions.test.js` y
  `model-subscriptions.emulator.test.js` (SDK real).

#### Operaciones pendientes (las realiza el propietario)

No se implementan PITR, copias programadas ni servicios adicionales: la única copia es el JSON temporal del
script. Commits, pushes, builds, despliegues y publicaciones web/Android los ejecuta el propietario.

1. Commits (sin `firestore-debug.log`), builds y despliegue del backend (`functions`, incluido
   `correctFinancialHistoryValue`), `hosting:app` y `firestore:indexes`. Rules y landing no cambian.
2. **Después** del despliegue del backend (hasta entonces el backend antiguo reescribe `projectionState` y los
   meses 01–09), ejecutar la transición según `docs/operations/FINANCIAL_HISTORY_TRANSITION.md`: dry-run, `--apply`,
   segundo dry-run (debe quedar sin documentos) y conservar el JSON hasta validar la aplicación.
3. Verificar que 01–09 no reaparecen tras una apertura del workspace, y la comprobación manual de la interfaz
   (desktop/mobile, Tracker, Progress, tiempo real, Free/Pro).
4. Publicar la nueva versión Android antes del 1 ene 2027 (el cliente antiguo suma doce meses persistidos).
5. Archivar el plan (`docs/plans/completed/`) y marcar la Fase 7C como completada con los resultados reales.

### Fase 7 — Limpieza, transición de datos y documentación

- **Objetivo:** eliminar herencia y cerrar la documentación. Se ejecuta en tres subfases: **7A** auditoría
  (completada), **7B** limpieza de código y contratos, **7C** transición de datos y validación final.
- **Cambios:** script `prune-future-months.mjs` (§5.5; ejecución real solo con autorización);
  eliminar `updateFinancialYearProjection`, `refreshModeledPositions`, cualquier selector
  `monthsThrough` temporal, `totals` de `firestore.indexes.json`, utilidades duplicadas de calendario;
  decidir el renombrado de los selectores `financialYear*` (opcional); actualizar `DEMO.md` y fixtures;
  documentación canónica (§9); mover este plan a `completed/` con resultados reales.
- **Aceptación:** `lint:check`, `test`, `build`, `test:rules` (si cambiaron Rules/índices o demo);
  grep sin referencias a APIs eliminadas.

## 7. Cuestiones de decisión y riesgos pendientes

### 7.1 Decisiones técnicas/funcionales pendientes

| ID   | Cuestión                                                                                                                                                  | Recomendación                                                                                                                                                                                                                                                                                                                                                              |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1  | El Dashboard muestra, además de KPIs actuales, tendencia de net worth y variación a 12 meses (consulta histórica). ¿Se mantienen como widgets históricos? | **Aprobada:** widgets estrictamente históricos, independientes y no bloqueantes, que pueden consumir FinancialYears (Fase 3).                                                                                                                                                                                                                                              |
| D-2  | Meses pasados inexistentes (workspace creado a mitad de año, inactividad): ¿se tratan como ausencia o se rellenan?                                        | Ausencia (0 en flujos, sin punto en la serie); coherente con "no reconstruir historia".                                                                                                                                                                                                                                                                                    |
| D-3  | Dashboard/Plan pasan de Cost of Life **efectivo** (con tracking) a **plan del modelo** (§H12).                                                            | **Aprobada:** el cambio a valores exclusivamente del Financial Model es intencionado.                                                                                                                                                                                                                                                                                      |
| D-4  | Cierre tardío: ¿se refrescan posiciones dinámicas (inmueble, hipoteca, portfolio) a fin de mes?                                                           | **Resuelta:** un cierre tardío preserva los últimos valores persistidos del mes, sin reconstruirlo desde el modelo actual. Refrescar posiciones dinámicas solo es admisible en un cierre puntual (día 1, modelo aún coherente con el mes); la lógica de actualización de modelos dinámicos se mantiene desacoplada de la reconstrucción anual.                             |
| D-5  | `refreshModeledPositions` persiste valores en documentos fuente. ¿Se conserva?                                                                            | **Aprobada (Fase 5):** eliminada; se calcula en memoria y se persiste solo lo manual, congelado, externo e histórico. Propuesta original: calcular en memoria para lectura; persistir solo en el rollover mensual (o eliminar si Fase 2 demuestra que ningún lector necesita el campo persistido). Verificar `setValueSource` (materializa el valor efectivo) y portfolio. |
| D-6  | Auditoría de datos reales (solo lectura) antes de Fase 6/7: docs v1, meses previos a la primera observación, años futuros, tamaño de documentos.          | Script de informe en seco; requiere autorización para ejecutarse contra producción.                                                                                                                                                                                                                                                                                        |
| D-7  | ¿La corrección manual deja rastro por ítem (p. ej. `corrected`)?                                                                                          | No: auditoría de documento (`updatedAt/By`) y `logger`; evita una representación persistida nueva.                                                                                                                                                                                                                                                                         |
| D-8  | Ubicación de la UI de edición histórica (Progress → View details, "probablemente").                                                                       | Decidir al iniciar Fase 6; no bloquea fases 1–5.                                                                                                                                                                                                                                                                                                                           |
| D-9  | Progress del año en curso: ¿qué origen tiene el mes abierto?                                                                                              | **Aprobada (Fase 3):** meses pasados y mes abierto desde FY (valores efectivos, incluidas las reconciliaciones del Tracker), meses futuros desde el plan del modelo (`composeCurrentYear`). Años anteriores solo FY. Sin Rolling 12 ni anualización. Comentario: «Based on financial records through the current month and model estimates for the remaining months.»      |
| D-11 | ¿El mes 10 (cierre tardío heredado) se acepta como histórico válido?                                                                                      | **Aprobada:** se conservan octubre, noviembre y diciembre.                                                                                                                                                                                                                                                                                                                 |
| D-12 | Tratamiento de los meses 01–09 nunca observados.                                                                                                          | **Aprobada:** eliminar enero–septiembre solo en la 7C, previa copia de seguridad.                                                                                                                                                                                                                                                                                          |
| D-10 | ¿`ensureFinancialYear` conserva su nombre durante la transición?                                                                                          | Sí hasta Fase 7 (compatibilidad con clientes Capacitor ya instalados); renombrar con la limpieza.                                                                                                                                                                                                                                                                          |

### 7.2 Riesgos

| ID  | Riesgo                                                                                                                                                           | Mitigación                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| R-1 | Divergencia entre plan en memoria y snapshot del mes abierto                                                                                                     | Un único conjunto de constructores + test de equivalencia en CI                                                |
| R-2 | Clientes Capacitor antiguos llaman a callables/lectores que cambian                                                                                              | Mantener nombres y forma de respuesta de `ensureFinancialYear`; sin cambios de Rules                           |
| R-3 | Cambio visible de cifras (D-3) y de Dashboard (D-1)                                                                                                              | Decisión explícita; notas de versión; comparación manual en el demo local                                      |
| R-4 | Carrera de medianoche / cierre tardío                                                                                                                            | Calendario como guarda + recalcular `today` en transacción + catch-up idempotente                              |
| R-5 | Tamaño del documento anual (1 MiB) con histórico por ítem y miembro                                                                                              | No empeora al eliminar futuros; revisar tamaño real en D-6                                                     |
| R-6 | ~~Pérdida de propagación en tiempo real entre miembros~~ Resuelto en Fase 2 con `onSnapshot` en los stores; riesgo residual: coste de 8 listeners y reconexiones | **Requisito:** no se acepta perderla; estudio y propuesta en la Fase 2 (§6).                                   |
| R-7 | Fixtures de tests construidos con documentos anuales completos                                                                                                   | Helper de fixtures que produce el plan del modelo; migración incremental por suite                             |
| R-8 | Planes activos solapados (`pro-lifecycle-model-suspension`, `expenses-planning-simplification`, `preproduction-stabilization`)                                   | Esos contratos (valueSource, `lastProEndedAt`, Unclassified) se respetan; revisar su estado antes de cada fase |
| R-9 | Demo desactivado (`DEMO_ACCESS_ENABLED = false`): su fixture puede quedar obsoleto sin que nadie lo note                                                         | Test del seeder + validar el fixture mínimo en Fase 3/7                                                        |

## 8. Estrategia de testing

### 8.1 Criterios mínimos de aceptación (trazables a fases)

| Criterio                                                                                               | Fase             |
| ------------------------------------------------------------------------------------------------------ | ---------------- |
| Financial Model funciona sin FinancialYears                                                            | 2                |
| Dashboard y simulaciones actuales funcionan sin FinancialYears                                         | 3                |
| Dos workspaces con idéntico modelo y distinto histórico ⇒ idénticos resultados actuales y planificados | 2, 3             |
| Actualizar Investments actualiza Assets e Income sin leer FY                                           | 2, 4             |
| El Tracker funciona con el mes abierto                                                                 | 4                |
| Las mutaciones ordinarias no modifican meses pasados (incluso sin cierre previo)                       | 4                |
| La reconciliación histórica modifica solo los valores correspondientes                                 | 4 (regresión), 6 |
| Las correcciones manuales históricas no modifican el modelo                                            | 6                |
| El cierre mensual es completo, idempotente y tolerante a fallos                                        | 5                |
| No se generan ni persisten meses futuros                                                               | 4, 5, 7          |
| Progress combina histórico y planificación anual                                                       | 3                |
| Se preservan ownership, relaciones financieras, Free/Pro y demo                                        | todas            |
| No hay dobles contabilizaciones ni motores duplicados                                                  | todas            |

### 8.2 Disposición de los tests existentes

| Suite                                                                                                                                         | Acción                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `financial-year.test.js` (21)                                                                                                                 | **Dividir:** builders/posiciones → `month-builders`/`annual-plan` (Fase 1); `applyTrackingMonth` se conserva; los de límites `*FromMonth`, `closed` y futuros se reescriben o eliminan con justificación (Fase 4) |
| `financial-years-service.test.js` (16)                                                                                                        | **Reescribir** (rebuild, cierre y refresh → rollover/ensure); conservar casos de demo, `deletionPendingAt` y Free/Pro                                                                                             |
| `close-month-schedule.test.js` (4)                                                                                                            | **Adaptar** y ampliar (idempotencia, fallos, catch-up)                                                                                                                                                            |
| `position-calculations-management.test.js` (3)                                                                                                | **Conservar** (mover con el módulo)                                                                                                                                                                               |
| `financial-model-service.test.js` (26), `expense-planning-service.test.js` (38)                                                               | **Adaptar** aserciones de proyección a "solo mes abierto"; **conservar** validaciones de contrato y atomicidad                                                                                                    |
| `expense-tracking-service.test.js` (16)                                                                                                       | **Conservar** + casos de mes abierto inexistente y de meses pasados                                                                                                                                               |
| `investment-portfolios-service.test.js`                                                                                                       | **Adaptar** (sin `rebuildFinancialYearImpl`/`dirty`); **conservar** operationId, versión, URL, Pro/manual                                                                                                         |
| `exports.test.js`, `demo-workspace.test.js`, `expense-fixture.test.js`, `seed-demo.test.js`                                                   | **Adaptar** exports y fixtures                                                                                                                                                                                    |
| `financial-years-store.test.js` (9), `milestones-store.test.js` (5)                                                                           | **Adaptar** (rol reducido del store; milestones lee el modelo)                                                                                                                                                    |
| `calculation-context`, `what-if-financial-year`, `overview-metrics`, `strategy-simulation`, `expense-classification`, `milestones`, `history` | **Adaptar** fixtures a documentos producidos por `buildAnnualPlan`; **conservar** todas las aserciones financieras (las fórmulas no cambian)                                                                      |
| `firestore-demo.rules.test.js`                                                                                                                | **Conservar** sin cambios (FY read-only, demo); ejecutar con emulador si se tocan Rules/índices                                                                                                                   |

**Nuevos:** equivalencia plan/snapshot; independencia del histórico; composable del modelo; `composeCurrentYear`;
rollover (matriz §8.3); corrección histórica; script de poda (en seco y con fixtures); invariantes
globales ("`months` nunca contiene periodos futuros" aplicado a todas las rutas de escritura).

### 8.3 Matriz de fallos del cierre y del mes abierto

Schedule no ejecutado ⇒ mutaciones solo en mes actual · schedule ejecutado dos veces ⇒ `existing` ·
fallo tras cerrar M y antes de abrir M+1 (no ocurre: una transacción) · sync de Sheets falla ⇒ cierre
con último valor y `stale` · workspace nuevo sin documento anual ⇒ primera mutación crea el mes ·
1 de enero ⇒ dos documentos · cierre tardío varios meses ⇒ catch-up sin recalcular · mes previo
inexistente ⇒ no se fabrica · mutación a las 23:59:59 con commit tras la medianoche ⇒ guarda y reintento ·
workspace demo, `deletionPendingAt` y no miembro ⇒ rechazo/omisión.

### 8.4 Línea base

Ejecutada el 8 de diciembre de 2026, rama `main`, árbol limpio (`34cf661`):

- `npm run lint:check` → exit 0, sin avisos.
- `npm test` → exit 0; Vitest 5.0.3: 81 ficheros pasados + 1 omitido (82); 718 tests pasados + 14
  omitidos (732). El fichero omitido es `test/security/firestore-demo.rules.test.js`
  (`describe.skipIf(!hasEmulator)`: sin emulador de Firestore).
- `npm run build` → exit 0; único aviso: tamaño de chunk (umbral `build.chunkSizeWarningLimit`).
- No hay incidencias preexistentes de lint/test/build que corregir. `npm run test:rules` **no se
  ejecutó** en esta fase.

## 9. Documentación canónica a actualizar por fase

| Fase | Documento                                                                                                                                                                                                  | Contrato a actualizar                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1    | `functions/shared/README.md`, `ARCHITECTURE.md` (navegación)                                                                                                                                               | Nuevos módulos de shared; sin cambio de comportamiento                                                              |
| 2    | `ARCHITECTURE.md`, `FINANCIAL_ENGINE.md`                                                                                                                                                                   | Plan anual del modelo; carga completa y estado `ready`                                                              |
| 3    | `FINANCIAL_ENGINE.md` (§Posiciones y año financiero, Progress), `PRODUCT.md` (§Datos fuente y derivados), `DESIGN_SYSTEM.md` si cambia el widget de Progress                                               | Dashboard/Plan/What If/Strategy desde el modelo; Progress compone el año; comentario explicativo; D-1/D-3 resueltos |
| 4    | `DATA_MODEL.md` (§`financialYears`, Tracking), `ARCHITECTURE.md` (Proyección anual, Operaciones privilegiadas), `FINANCIAL_ENGINE.md` (portfolio y dividendos, Expense Tracker)                            | FY contiene solo meses ≤ actual; escrituras limitadas al mes abierto; portfolio atómico; guarda de calendario       |
| 5    | `DATA_MODEL.md`, `ARCHITECTURE.md` (cierre mensual), `DECISIONS.md` (D-004, D-012), `ACCESS_CONTROL.md` si cambian funciones/capacidades                                                                   | Rollover, catch-up y cierre tardío; retirada de la reconstrucción                                                   |
| 6    | `DATA_MODEL.md`, `ACCESS_CONTROL.md` (nuevo callable), `PRODUCT.md` (§Experiencia), `DECISIONS.md`, `TESTING.md`                                                                                           | Corrección histórica y su frontera de escritura; decisión D-8                                                       |
| 7    | `DECISIONS.md` (nueva decisión consolidada, retirar la frase "toda edición… Expenses e Income de meses anteriores se conservan incluso sin cierre"), `TESTING.md`, `operations/DEMO.md`, `plans/README.md` | Cierre del plan, retirada de compatibilidades, procedimiento del script de poda                                     |

Cada actualización se hace en la fase que implementa el contrato, nunca antes.

## 10. Checklist de seguimiento

- [x] Fase 0 — Auditoría, inventario, línea base y plan (este documento)
- [x] D-1, D-3, D-4, D-5 y D-9 decididas
- [x] Fase 1 — Extraer y consolidar cálculos reutilizables (8 dic 2026; sin commit)
- [x] Fase 2 — Modelo y planificación anual independientes (8 dic 2026; sin commit)
- [x] Fase 3 — Dashboard, Plan, What If, Strategy, Milestones y lectura de Progress (8 dic 2026; sin commit)
- [x] Fase 4 — Tracker y mes abierto (escrituras mínimas) (8 dic 2026; sin commit)
- [x] Fase 5 — Ciclo de vida de FinancialYears y cierre mensual (8 dic 2026; sin commit)
- [x] Fase 6 — Edición histórica manual (8 dic 2026; sin commit)
- [x] Fase 7A — Auditoría de datos persistidos, solo lectura (8 dic 2026)
- [x] Fase 7B — Limpieza final de código y contratos (8 dic 2026; sin commit)
- [ ] Fase 7C — Transición controlada de datos y validación final
- [x] Auditoría de datos reales en solo lectura (D-6), con autorización (7A)

## Siguiente paso

Autorización expresa para la Fase 7C (transición controlada de datos; requiere copia de seguridad).

Recomendaciones para la Fase 3:

1. Llamar a `useFinancialModel().ensureLoaded(workspaceId)` desde `AppLayout.synchronizeWorkspace` (en
   lugar de bloquear sobre `financialYearsStore.load`) y a `stop()` junto con `resetApplicationState`.
   Las páginas esperan `status === 'ready'`, muestran su estado de carga/error existente y nunca
   `plan === null` como cero.
2. Migrar en este orden, validando cada paso: páginas de Assets/Liabilities/Income (totales y conteos) →
   Plan/What If/Strategy (`positionMonth` = mes actual, un solo `buildStrategyStartingPosition`) →
   Dashboard (KPIs) → Milestones (situación actual) → Progress (`composeCurrentYear`) → widgets históricos
   del Dashboard aislados.
3. Retirar `refreshLoadedCategories`, las cargas `force` tras mutaciones y las cargas de FY en
   `RealEstateModelPage`, `MortgageDetailPage`, `ExpensesPage` y `ExpenseCategoryPage`.
4. Medir lecturas reales en el emulador (documentos por workspace de prueba) antes y después, y decidir
   el tratamiento de una sección que no se asienta offline (cuestión 3).
5. Mantener los tests de equivalencia: Dashboard/Plan/What If/Strategy con `financialYearsStore` sin
   datos y con dos históricos distintos.
