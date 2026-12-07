# Technical specification — canonical MVP contract

> **Especificación congelada.** Describe el diseño aprobado del rediseño de Expenses y puede
> mencionar nombres anteriores (`isRemainingEstimate`, `remainingEstimateLevel`, subcategoría
> `Other`, «Remaining estimate»). El contrato vigente está en [`DATA_MODEL.md`](../../DATA_MODEL.md),
> [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`DECISIONS.md`](../../DECISIONS.md)
> («Expenses — Unclassified como concepto único»); ante cualquier diferencia prevalecen esos documentos.

Estado: aprobado para implementación por fases. Existe un único formato soportado. No se crean
colecciones paralelas ni lectores alternativos.

## 1. Invariantes

- `modelExpenses` sigue siendo la fuente editable; `expenseTracking/{YYYY-MM}` conserva observaciones
  y decisiones; `financialYears/{YYYY}` es la vista materializada consumida por la aplicación.
- Toda mutación que cambie modelo y proyección es atómica.
- Todo registro y toda decisión de Tracker referencia un `modelExpenses/{itemId}` existente.
- Los meses anteriores al corriente son snapshots inmutables del modelo de Expenses, tengan o no una
  posición cerrada. Tracker puede actualizar sus valores registrados y aplicados sin reconstruir su
  estimación.
- No se permite doble contabilización ni pérdida de ownership, clasificación, calendario, identidad o
  referencias.
- Demo permanece read-only; membership, roles, entitlement Pro y workspace scope se validan en
  backend.

## 2. Contrato de `modelExpenses`

```js
{
  categoryId,
  subcategoryId,
  itemName,
  notes,
  estimate,
  monthlyAmounts,
  variability,
  recurrence,
  necessity,
  ownership,
  entryMode: 'simple' | 'detailed',
  liabilityId,

  // Opcionales, solo cuando son verdaderos:
  archived: true,
  isRemainingEstimate: true,
  remainingEstimateLevel: 'category' | 'subcategory',
}
```

- `entryMode` es obligatorio. Toda estimación, incluido cero, es numérica.
- El onboarding crea un documento a cero por cada categoría seleccionada.
- Un archivado mantiene todas las propiedades y tiene estimación y doce meses a cero.
- Un residual es detallado, pertenece a Other, conserva el ID simple original y no es elegible para
  nuevos registros.
- Un residual se considera agotado cuando su estimación y todos sus importes mensuales son cero. La
  UI lo oculta del listado habitual mediante esa condición derivada; no se persiste otro estado.

`modelConfig/expenses` conserva `schemaVersion`, `setupCompleted` y `categories`.
`setupCompleted: true` requiere que el onboarding haya creado al menos un ítem, incluso de cero.

La Fase 3 incorpora `configureExpenseTracking` en `mutateFinancialModel`: activa o desactiva una
subcategoría dentro de una transacción. Si falta modelo, crea General detallado y su configuración
y proyección junto con la preferencia. Con ítems elegibles existentes solo modifica preferencias.
`breakdownExpense` acepta `enableSubcategoryId` para confirmar desglose y activación juntos. Las
preferencias también son server-owned; no hay otro escritor cliente ni estados de tracking por ítem.

Los snapshots mensuales distinguen un ítem ausente de un ítem presente con estimación cero, sin
reinterpretar meses anteriores con datos fuente posteriores.

`modelConfig/expenseTracking` conserva únicamente el contrato necesario:

```js
{
  schemaVersion: 2,
  enabledSubcategories: ['groceries', 'fuel_charging'],
  updatedAt,
  updatedBy,
}
```

## 3. Contrato de `expenseTracking`

```js
// workspaces/{workspaceId}/expenseTracking/{YYYY-MM}
{
  schemaVersion: 2,
  entries: [
    {
      id,
      itemId,
      amount,
      date,
      notes,
      ownership,
    },
  ],
  reconciliation: {
    [itemId]: {
      decision: 'model' | 'tracked' | 'combined',
      status: 'reviewed' | 'pending',
      reviewedAt,
      reviewedBy,
    },
  },
  updatedAt,
  updatedBy,
}
```

- El periodo está en el ID. No se persisten `year`, `month`, total mensual ni totales por grupo.
- `entries` siempre contiene `itemId`; categoría y subcategoría se derivan del modelo.
- La ausencia de reconciliación aplica `model` y significa no revisado.
- `tracked + reviewed` sin entradas es cero confirmado.
- `model + reviewed` sin entradas conserva la estimación y confirma la revisión.
- Alta, edición o borrado de una entrada reconciliada conserva `decision`, aplica el actual corregido
  y cambia `status` a `pending` en la misma transacción.
- Eliminar la última entrada no elimina la reconciliación.
- Las acciones agrupadas guardan una entrada de reconciliación por cada `itemId` afectado.

## 4. Mutaciones de Tracker e integridad referencial

Las escrituras directas del cliente sobre `expenseTracking` dejan de estar permitidas. Un callable y
servicio backend ejecutan create/update/delete entry y set reconciliation dentro de transacciones.
Cada mutación escribe atómicamente el documento mensual y el mes correspondiente de
`financialYears`; no deja una ventana en la que fuente y proyección discrepen.

Para un registro nuevo el backend debe leer el documento de modelo y comprobar:

- existencia e identidad del ítem;
- `entryMode: detailed`;
- no archivado y no residual;
- subcategoría activada;
- ownership, periodo, importe y fecha válidos;
- membership, capacidad comercial y workspace no demo.

Una corrección histórica puede mantener un ítem archivado o una subcategoría desactivada, pero solo
si modifica una entrada ya existente y conserva su `itemId`. Cambiar el destino se trata como alta
nueva y aplica la elegibilidad completa. Crear una decisión también exige que el ítem exista.

Delete de modelo se ejecuta en backend. La transacción lee el ítem, vínculos y todos los documentos
mensuales de Tracker; solo borra si no encuentra entradas ni reconciliación. Las mutaciones de Tracker
leen ese mismo ítem antes de escribir. La serialización de Firestore hace que una carrera Delete vs
Tracker reintente una de las operaciones: después del reintento, o el registro existe y Delete falla,
o el ítem ya no existe y Tracker falla. No se confía en filtros de UI.

Esta lectura completa de documentos mensuales es aceptable para MVP y evita un índice de referencias
o una colección adicional. Antes de aproximarse a límites de transacción o volumen deberá evaluarse
un índice server-owned; no forma parte de este rediseño.

## 5. Reconciliación financiera canónica

`functions/shared/expenses/reconciliation.js` contiene una única función pura, conceptualmente:

```js
reconcileExpenseItems({ modelItems, entries, reconciliation })
```

Devuelve por ítem y agregado:

- `estimated`, `actual`, `effective` y `source` exclusivamente por ítem;
- `estimatedMemberValues`, `actualMemberValues` y `memberValues`;
- totales de subcategoría y categoría.

`buildExpenseMonth` y `applyTrackingMonth` delegan en ella. Stores, componentes y callables no
reimplementan la fórmula. El cálculo distingue ausencia de actual de cero confirmado y usa ownership
del modelo para estimación y ownership de cada registro para actual.

## 6. Contrato de `financialYears`

Se mantienen jerarquía, IDs y estos campos consumidos transversalmente:

- `estimated`, `actual`, `effective`;
- `memberValues`, `estimatedMemberValues`, `actualMemberValues`;
- `items` indexado por ID de modelo;
- categorías y subcategorías.

`source` permanece en cada ítem y se elimina del agregado de subcategoría, donde ya no existe una
fuente única. Los selectores agregados usan siempre `effective`. El contrato resultante se formaliza
como `financialYears.schemaVersion: 2`; solo existe lector v2.

La búsqueda global encontró estos consumidores que deben adaptarse en la misma Fase 1:

- `functions/features/financial-years/projection.js`, que lo construye;
- `src/domain/financial/history.js`, que deriva cobertura mensual/anual desde fuentes agregadas;
- tests de proyección e history;
- la UI actual de review en `ExpenseTrackerPage.vue`, que todavía trabaja con una decisión agregada
  por subcategoría aunque no lea directamente el campo materializado.

History derivará cobertura desde `source` de los ítems. La página recibirá una adaptación funcional
mínima al contrato por ítem para no quedar rota; el rediseño visual completo continúa en Fase 4.
También se añade un test de contrato para Dashboard, Plan, Progress, Strategy y milestones.

Implementación de Fase 4: Monthly Review ya usa presentación progresiva y decisiones por ítem.
`functions/shared/expenses/review.js` adapta snapshots al reconciliador canónico para opciones,
resumen y drafts. La relevancia incluye elegibilidad activa y referencias históricas, no todos los
hermanos de una subcategoría con registros. Las acciones agrupadas son un único mapa por itemId;
tracked omite ausencias y nunca confirma cero en bloque.

`setReconciliation` exige `expected` (inputs de snapshot, registros, decisiones y elegibilidad,
normalizados por `expenseReviewState`) y `confirmedZeroItemIds` para tracked sin entradas. Ambos son
datos del request, no campos Firestore ni nuevas versiones. El backend compara dentro de la
transacción y rechaza `stale-review-preview` antes de escribir si cambió el origen. El cliente
recarga y solicita una nueva elección/confirmación. Se mantienen los contratos v2, los snapshots
históricos, membership, ownership, demo y la escritura atómica existentes. El impacto anual mostrado
es solo la variación del mes; no altera estimaciones futuras.

## 7. Protección permanente del histórico

La protección no puede depender solo de la operación Archive ni de `positionStatus`. Se añade a la
API pura de proyección una frontera explícita de flujo, por ejemplo `expenseFromMonth`, que los
orquestadores calculan con la fecha de Madrid y no persisten en el modelo.

Reglas:

1. Toda mutación de `modelExpenses` en el año corriente preserva `previous.expenses` para meses
   anteriores a `expenseFromMonth` y reconstruye desde el mes corriente.
2. Breakdown, Continue breakdown, Archive, Restore y ediciones ordinarias usan la misma frontera.
3. `rebuildFinancialYear` sobre un documento existente aplica la misma regla. Una reconstrucción
   completa no significa borrar snapshots históricos.
4. Para un año anterior existente se conserva toda la sección Expenses. Para un año nuevo se crea la
   proyección desde el modelo vigente.
5. Al cambiar de año, el año anterior queda congelado y el nuevo año se construye con el modelo
   vigente. Enero es la frontera inicial del nuevo documento.
6. La mutación atómica de Tracker modifica únicamente el mes solicitado mediante
   `applyTrackingMonth`. Toma la estimación y los ítems del snapshot materializado de ese mes y
   recalcula actual/effective; no vuelve a derivar su modelo desde `modelExpenses`.
7. El cierre de posiciones continúa protegiendo assets/liabilities y metadata, pero deja de ser la
   única barrera histórica para Expenses.

Ejemplo aprobado: archivar en julio conserva enero-junio; editar otro gasto en agosto vuelve a usar
agosto como frontera y no toca enero-julio. Una corrección de Tracker sobre marzo no sustituye su
estimación preservada.

El trigger actual `onExpenseTrackingWritten` deja de ser necesario cuando Rules cierran la escritura
directa y el callable actualiza fuente y proyección. Se elimina para evitar una segunda escritura
eventual. `refreshFinancialYearTrackingMonth` puede mantenerse como operación interna de
reconstrucción/reparación, siempre delegando en el reconciliador común.

Si un documento `financialYears` histórico se elimina por completo, el modelo actual no puede
reconstruir estimaciones pasadas exactas sin versionado temporal. No se añade versionado para cubrir
una eliminación operativa: backups y recuperación de Firestore son la protección correspondiente.

## 8. Breakdown y concurrencia

Una operación backend dedicada sirve para Breakdown y Continue breakdown:

1. lee el simple/residual, configuración, relaciones y año materializado;
2. valida que el origen siga coincidiendo con los valores usados por el preview;
3. recalcula en servidor los doce importes conocidos, residual y delta;
4. rechaza relaciones hipotecarias o estados no soportados;
5. convierte el ID original en residual Other y crea los ítems ordinarios;
6. actualiza la proyección desde el mes corriente;
7. confirma todos los documentos en una transacción.

El request incluye los valores fuente esperados por el preview, no una versión persistida. Si el
origen o la configuración cambiaron, la operación responde stale preview y exige regenerarlo. Las
transacciones resuelven escrituras concurrentes. El preview muestra cada calendario mensual, total
anual y cualquier incremento sobre la estimación original antes de habilitar confirmación.

Cada mes usa:

```text
remaining(month) = max(0, previousRemaining(month) - newKnown(month))
```

Si `newKnown` supera el residual, la diferencia incrementa el total; nunca se aproxima ni redistribuye
silenciosamente. Se conservan notas originales en el residual, ownership, necesidad, variabilidad,
recurrencia y demás propiedades financieras.

## 9. Archive, Restore y automatizaciones

- Archive exige estimación y doce meses a cero y preserva el resto del documento.
- Restore retira `archived` y mantiene cero.
- Las relaciones hipotecarias controladoras bloquean archive/breakdown; ningún sincronizador puede
  reponer silenciosamente un importe archivado.
- Entradas y decisiones históricas no se borran ni reasignan.
- No se añaden `activeFrom`, `activeUntil`, `archivedAt`, snapshots del importe anterior ni estados de
  residual agotado.

## 10. Archivos previstos para Fase 1

Backend y dominio compartido:

- `functions/shared/expenses/reconciliation.js`;
- `functions/features/financial-years/projection.js`;
- `functions/features/financial-years/service.js`;
- `functions/features/financial-years/triggers.js`;
- `functions/features/financial-model/service.js` y `callable.js`;
- nuevo servicio/callable de mutaciones de Tracker bajo `functions/features/expense-tracking/`;
- `functions/index.js`.

Cliente y persistencia:

- `src/domain/financial/expense-tracking.js`;
- `src/domain/financial/history.js`;
- `src/services/firebase/expense-tracking.service.js`;
- `src/services/firebase/expenses.service.js`;
- `src/services/firebase/financial-years.service.js` si requiere normalización v2;
- `src/stores/expense-tracking-store.js`, `src/stores/expenses-store.js` y, si cambia el selector,
  `src/stores/financial-years-store.js`;
- `src/pages/ExpenseTrackerPage.vue` y sus componentes de review, solo para adaptar el contrato sin
  abordar aún el rediseño visual de Fase 4;
- `firestore.rules`.

Tests:

- `test/domain/financial/expense-tracking.test.js`;
- `test/domain/financial/history.test.js`;
- `test/functions/financial-year.test.js`;
- `test/functions/financial-years-service.test.js`;
- `test/functions/financial-model-service.test.js`;
- nuevos tests del servicio backend de Tracker;
- `test/services/expenses-service.test.js`;
- `test/stores/expense-tracking-store.test.js` y `test/stores/expenses-store.test.js`;
- `test/security/firestore-demo.rules.test.js` y tests Rules específicos de Tracker.

Los nombres de archivos nuevos pueden ajustarse a las convenciones del repositorio durante la fase,
sin alterar estas responsabilidades.

Implementación Fase 1: la estructura y las mutaciones puras de Tracker viven en
`functions/shared/expenses/tracking.js`, reexportadas para la SPA. El backend usa
`functions/features/expense-tracking/{callable,service}.js`. El seeder valida el contrato mediante
`functions/shared/expenses/fixture-validation.js`.

## 11. Datos de desarrollo

Los builders inline de los tests se sustituyen directamente por documentos canónicos; no se mantiene
una carpeta de fixtures con formatos alternativos. El conjunto mínimo cubre onboarding parcial y
cero, detallado, residual junto a Other ordinario, calendario personalizado, archivado,
reviewed/pending, ownership compartido, hipoteca y snapshots de meses anteriores.

`functions/scripts/seed-demo.mjs` seguirá siendo el único mecanismo de carga del demo. Su fixture de
entrada y validación se adaptan para aceptar exclusivamente:

- `modelExpenses` con `entryMode` y residuales con `remainingEstimateLevel`;
- `expenseTracking` plano con decisiones por ítem;
- `financialYears` v2 sin `subcategory.source`.

Primero se valida en dry-run y emulador, incluyendo lectura autenticada y rechazo de escritura. No se
ejecutan migraciones, overwrites ni transformaciones remotas durante estas fases; cualquier
regeneración del workspace demo requiere autorización separada.
