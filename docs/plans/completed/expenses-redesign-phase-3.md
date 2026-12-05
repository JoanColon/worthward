# Expenses redesign — Entrega de Fase 3: Tracker

## Estado y alcance

Implementación terminada el 5 de diciembre de 2026; entregada para revisión funcional y visual.
No se inicia la Fase 4. Se consultó la especificación Markdown aprobada y las entregas previas;
los prototipos HTML habían sido retirados y no se recrearon. Se preservan los cambios locales de
Planning y del sistema de diseño. Sin commits, migraciones, cargas remotas ni despliegues.

- [x] 3A: activación transaccional y reutilización del breakdown.
- [x] 3B: Manage tracking único desde Expenses, categoría y Tracker.
- [x] 3C: resumen comparable, accesos rápidos y formulario por ítem.
- [x] 3D: registros del periodo, edición y eliminación históricas.
- [x] 3E: integración, copy, pruebas automáticas, responsive y documentación.

## Funcionalidades entregadas

El gate conserva el onboarding obligatorio. El estado sin seguimiento invita a seleccionar solo
los gastos que interesa conocer mejor y ofrece Manage tracking. La configuración prioriza las
subcategorías existentes; la taxonomía completa aparece solo durante un alta guiada.

Una subcategoría con ítems elegibles se activa directamente. Si falta categoría/subcategoría, la
ficha común crea General con estimación conocida, cero explícito o desconocida. General se crea con
ese nombre; después puede refinarse como ítem ordinario desde Planning. En una categoría simple se
reutiliza el breakdown y su preview financiero. Si existe Other pendiente se ofrece continuar el
desglose o añadir un importe independiente, sin redistribución automática.

Desactivar solo modifica preferencias: impide altas nuevas y conserva modelo, snapshots, registros
y decisiones. El histórico incluye ítems archivados y subcategorías desactivadas. Corregir conserva
el `itemId`; si había revisión, mantiene la decisión, aplica el importe corregido y marca pending
en el backend, con aviso antes y feedback después de guardar.

El resumen muestra Recorded/Estimated/Difference del mismo periodo y conjunto de ítems, incluyendo
histórico con registros, con ownership por scope. No suma todo Planning contra un subconjunto
registrado. Un desconocido no es cero confirmado: suprime Difference numérica y muestra ayuda
compacta. No presenta saldo disponible ni modifica el motor financiero.

El formulario abre con foco en Amount y teclado decimal solicitado. Un solo ítem se selecciona sin
selector; varios ofrecen selección. No admite archivados/residuales ni ítems ausentes del snapshot
del periodo para altas nuevas. Mantiene fecha dentro del mes, importes rápidos, ownership y notas
plegables. Guardado bloquea dobles envíos; se usan la respuesta confirmada y el listener anual,
sin una segunda lectura del documento mensual tras confirmar el commit.

## Arquitectura, operaciones y persistencia

- `configureExpenseTracking` amplía `mutateFinancialModel`; no añade callable ni colección.
- La transacción lee preferencias y modelo: activa aditivamente, sin perder selecciones concurrentes.
  Creación de General, configuración, proyección y activación se escriben juntas. Si el modelo ya
  es elegible, activar/desactivar escribe únicamente preferencias.
- `breakdownExpense` acepta `enableSubcategoryId`: conversión y activación son una sola confirmación
  atómica. Conserva el control existente de preview obsoleto y protección de meses anteriores.
- Rules hace server-owned también `modelConfig/expenseTracking`. Se elimina el antiguo escritor
  cliente de preferencias y los toggles independientes de Planning. `enabledSubcategories` sigue
  siendo la única configuración; elegibilidad por ítem es derivada.
- El snapshot de cada ítem añade `estimateStatus`, para que el resumen no reinterprete desconocidos
  históricos usando estimaciones fuente posteriores. Los agregados, fórmulas, IDs y esquema v2 no
  cambian. El validador del seeder exige este metadato en los snapshots de fixtures nuevos.
- El callable transporta las fechas de entradas/revisiones como ISO UTC; el servicio las hidrata a
  Timestamp. Firestore conserva Timestamp. Se adapta el contrato de transporte interno, no las
  fórmulas ni los contratos numéricos de los demás módulos.
- El reconciliador compartido existente continúa siendo la única implementación financiera.
  No se añaden triggers, estados legacy, gates Pro ni una segunda implementación de Review.

## Componentes y código

Nuevos:

- `src/components/expenses/ExpenseTrackingManager.vue`.
- `src/components/expenses/ExpenseRecentEntries.vue`.
- `functions/shared/expenses/tracker-ux.js`.
- `test/domain/financial/expense-tracker-ux.test.js` y este informe (plan activo trasladado al cierre).

Modificados por esta fase:

- UI: `ExpenseTrackerPage.vue`, `ExpensesPage.vue`, `ExpenseCategoryPage.vue`, `ExpenseTrackingPanel.vue`,
  `ExpenseTrackingEntryDialog.vue`, `ExpenseForm.vue`, `ExpenseBreakdownDialog.vue` e i18n en-US.
- Cliente: `src/services/firebase/expense-tracking.service.js`,
  `src/stores/expense-tracking-store.js`.
- Backend: `functions/features/financial-model/service.js`,
  `functions/features/expense-tracking/{service,callable}.js`,
  `functions/features/financial-years/projection.js`,
  `functions/shared/expenses/fixture-validation.js` y `firestore.rules`.
- Tests: planning/tracking service, fixture, transporte cliente, tracking store y Rules.
- Documentación: PRODUCT, ARCHITECTURE, DATA_MODEL, FINANCIAL_ENGINE, ACCESS_CONTROL, DECISIONS y
  README/TECHNICAL_SPEC/IMPLEMENTATION_PLAN de Expenses.

Se reutilizan `ExpensePlanSetup`, `ExpenseForm`, `ExpenseBreakdownDialog`, `expensePlanningPreviewState`,
`calculateExpenseBreakdown`, la operación transaccional de Planning, ownership, `AppFormDialog`,
`AppCard`, `AppPageHeader`, confirmaciones y selectores existentes. No se eliminan archivos productivos;
se retiran funciones/estado sustituidos. El resto del diff local preexistente no pertenece a esta fase.

## Validación automática ejecutada

- `npm test`: **582 aprobados**, 12 omitidos de Rules al no definir emulador en esa ejecución;
  74 archivos aprobados y uno omitido. Una ejecución anterior tuvo timeout aislado en
  `milestones-store` (5000 ms); la repetición completa pasó sin cambiar ese código.
- Rules: **12 aprobados**, ejecutados con
  `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run test/security/firestore-demo.rules.test.js`
  contra el emulador existente y proyecto exclusivo `worthward-rules-test`. Incluye activaciones
  concurrentes iguales/distintas, rechazo de preferencias directas, onboarding, demo y Delete/Tracker.
  El primer intento fue bloqueado por EPERM del sandbox; se repitió con autorización local.
- ESLint completo de `src*` y `npm --prefix functions run lint`: correctos.
- `npm run build`: correcto; aviso existente de chunks mayores de 500 kB.
- `npm run lint:check`: no pasa únicamente por formato preexistente de `src/pages/PlanPage.vue`.
  No se modifica esa página ajena al alcance. Los archivos editados se formatean explícitamente.
- `git diff --check -- src functions test docs firestore.rules`: correcto.

La cobertura añadida comprueba General conocido/desconocido a cero; activación existente sin tocar
snapshots; breakdown+activación; alta independiente sin redistribución; rollback de validaciones;
resumen por snapshot/scope; fechas; desactivación; corrección archivada/inactiva para las tres
decisiones; identidad inmutable; hidratación de transporte sin segunda lectura; doble envío y reset
con mutación pendiente. La suite existente conserva regresiones de Planning y consumidores financieros.

## Validación manual comprobada

Chrome local `localhost:9001`, emuladores `worthward-local`, workspace ficticio `planning-preview`:

- Acceso a Manage tracking desde Expenses y Tracker.
- Estado sin tracking y activación directa de Groceries existente.
- Alta de Transportation / Fuel con General y estimación desconocida; activación conjunta.
- Registro rápido sin selector redundante, fecha del periodo y actualización inmediata del histórico.
- Desactivación de Groceries: desaparece su tile, pero conserva el registro y permite editarlo.
- Registro desde viewport móvil; footer anclado, autofocus, importes rápidos y notas plegables.
- Monthly Review existente: decisión tracked; corrección posterior desde histórico y aviso de
  decisión conservada/importe corregido.
- Layouts observados a 360, 390, 768 y 1440 px, más ventana desktop aproximada de 1024 px.
- `/design-system` observado a 1440 y 390 px. Se corrigió solape de configuración con el título y se
  sacó la ayuda de desconocidos fuera de las columnas de cifras.

Se capturaron/inspeccionaron screenshots en la sesión de herramientas; no se añadieron PNG al repo.
No se usó la pestaña del entorno con datos reales ni se regeneró demo remoto.

## Limitaciones y siguiente paso

La emulación no valida teclado virtual ni teclado/viewport de Capacitor en un dispositivo Android
real. Esa comprobación sigue pendiente. Los casos de múltiples ítems, archivo, calendario
personalizado, fallo/stale y propiedad compartida tienen cobertura automática de dominio/backend;
no se afirma una pasada manual exhaustiva de todas sus combinaciones. No hay suite de regresión
visual ni se promete equivalencia pixel-perfect. Las capturas son de datos locales, no de producción.

Los snapshots locales creados antes de añadir `estimateStatus` pueden mostrar Difference no disponible
hasta construir datos de prueba canónicos; no se ejecutó una migración ni se sobrescribió su histórico.
Los fixtures de demo nuevos deben incluir dicho campo; no se cargó un fixture remoto.

La fase queda preparada para revisión funcional/visual de Tracker. Monthly Review sigue operativo,
pero su rediseño requiere autorización explícita de Fase 4. No hay una decisión arquitectónica nueva
que bloquee esa revisión.
