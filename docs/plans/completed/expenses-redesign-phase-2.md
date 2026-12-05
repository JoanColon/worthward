# Expenses redesign — Fase 2

## Estado

Implementación terminada el 5 de diciembre de 2026. Entregada para revisión funcional y visual.
Fase 3 no iniciada. Este informe describe la entrega; la normativa vive en la documentación canónica.

## Objetivo y alcance

Implementar Planning según [la especificación aprobada](../../redesign/expenses/README.md).
Conservar los cambios locales de UI. No adelantar Tracker/Review ni ejecutar operaciones remotas.

## Fases implementadas

- [x] 2A: onboarding parcial, blanco/cero y configuración atómica.
- [x] 2B: navegación progresiva y ficha común Overview / Monthly / Settings.
- [x] 2C: breakdown compartido cliente/servidor, preview concurrente e ítems inline.
- [x] 2D: archive, restore y delete protegido.
- [x] 2E: copy contextual, comprobación responsive, regresión automatizada y entrega.

### Resultado funcional

- Onboarding exige una estimación, admite cero y no crea documentos para campos en blanco.
  Configuración, modelo y proyección se confirman juntos. Tracker conserva su gate de onboarding.
- Las categorías simples abren su ficha; las detalladas abren un ítem directamente o expanden
  varios inline. Add category, Add subcategory y Add item tienen contextos distintos.
- ExpenseForm conserva frecuencias, calendarios personalizados, clasificación, ownership, notas y
  relaciones financieras, organizado en Overview / Monthly / Settings. Monthly muestra Model,
  Actual y Applied; las hipotecas mantienen autoridad sobre los importes gestionados.
- Breakdown y Continue breakdown comparten operación. El ID original y sus notas quedan en Other;
  la diferencia se calcula por mes sin valores negativos. El preview incluye calendarios, total
  anual, total de categoría, impacto corriente/futuro y confirmación de incrementos. Un preview
  obsoleto no se confirma. El residual agotado se oculta sin eliminarse.
- General es ordinario. Añadir ítems no redistribuye nada y muestra el riesgo de doble conteo y el
  nuevo total en el contexto adecuado.
- Archive pone estimación y doce meses a cero, mantiene identidad y referencias y excluye nuevas
  entradas. Restore retira el flag y mantiene cero. Delete sigue comprobando referencias en backend.

### Decisiones técnicas y UX

- Se amplía la callable existente, no se crea otra frontera de escritura.
- Configuración de Expenses server-owned; se retiran sus escritores directos del cliente.
- Taxonomía compartida entre navegador y Functions, conservando todos los IDs existentes.
- `planning.js` calcula tanto el preview como el resultado confirmado; la transacción compara datos
  esperados sin marcadores persistidos de versión.
- El calendario explícito es autoritativo. El importe orientativo del residual mantiene frecuencia
  y se deriva de la suma restante; no sustituye ni aproxima los doce importes.
- Planning distingue estimación vigente de Applied this year. Esto evita presentar una estimación
  mensual de diciembre como si fuera el promedio de los doce meses históricos. Los consumidores de
  `financialYears` mantienen sus contratos y resultados.
- Se respetan los cambios locales posteriores del sistema de diseño y de los selectores de periodo;
  no se revierten ni se incluyen como trabajo financiero de esta entrega.

### Archivos de implementación

Backend y dominio:

- `functions/features/financial-model/service.js`
- nuevos `functions/shared/expenses/categories.js` y `planning.js`
- `firestore.rules`

Cliente:

- `src/config/expense-categories.js` — reexporta la taxonomía común.
- `src/services/firebase/financial-model-mutations.service.js`
- `src/services/firebase/expenses.service.js`
- `src/stores/expenses-store.js`
- `src/pages/ExpensesPage.vue` y `ExpenseCategoryPage.vue`
- `src/components/expenses/ExpenseForm.vue`
- nuevos `ExpensePlanSetup.vue` y `ExpenseBreakdownDialog.vue`
- `src/i18n/en-US/index.js`

Componentes reutilizados: AppPageHeader, AppFormDialog, AppConfirmDialog, los overviews financieros,
OwnershipEditor y primitivas Quasar. Se elimina el antiguo `ExpenseCategorySetup.vue`, sustituido
por onboarding de importes y altas contextuales; no se mantienen dos flujos de configuración.

Tests específicos:

- nuevo `test/functions/expense-planning-service.test.js` — 18 escenarios.
- nuevo `test/domain/financial/expense-planning.test.js` — seis escenarios.
- `test/stores/expenses-store.test.js` — onboarding y carreras de caché/reset.
- `test/security/firestore-demo.rules.test.js` — onboarding server-owned y carreras reales de setup y
  breakdown; conserva carreras Delete/Tracker y demo.

Documentación canónica actualizada: PRODUCT, ARCHITECTURE, DATA_MODEL, FINANCIAL_ENGINE,
ACCESS_CONTROL, DECISIONS y estado del plan de Expenses.

## Riesgos y aceptación

Preservar snapshots anteriores, IDs, calendarios exactos, ownership y referencias; rechazar
previews obsoletos y relaciones hipotecarias incompatibles. Configuración, fuente y proyección
deben confirmarse en una transacción. No redistribuir al añadir ítems ordinarios.

## Validación

- `npm test`: 560 tests aprobados, 73 archivos aprobados; los 11 tests de Rules se omiten sin emulador
  y se ejecutan separadamente.
- `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run test/security/firestore-demo.rules.test.js`:
  11 aprobados contra el emulador ya abierto, exclusivamente en `worthward-rules-test`.
- `npm run test:rules`: 11 aprobados en la ejecución previa de esta misma fase.
- `npm run build`: correcto; aviso de chunks de más de 500 kB.
- ESLint completo del cliente y `npm --prefix functions run lint`: correctos.
- `npm run lint:check`: solo falla por formato en `src/pages/PlanPage.vue`, fuera de alcance. Los
  otros dos archivos señalados al empezar la fase ya no fallan en el estado local actual.
- `git diff --check` focalizado en archivos de entrega: se verifica al cerrar. El check global
  también detecta whitespace del log generado `firestore-debug.log`, no del código de Planning.

La cobertura comprueba onboarding parcial/cero, ausencia de escrituras tras fallo, residual parcial
y agotado, exceso, calendarios personalizados, ownership, conservación de meses anteriores después
de otra edición, Archive/Restore, referencias, hipotecas, no redistribución, demo y membership.
La suite existente cubre los consumidores financieros y la equivalencia del motor de Fase 1.

### Comprobación visual realizada y límites

Entorno local `worthward-local`, Auth/Firestore/Functions y SPA en puerto 9001, con usuario y
workspace ficticios `planning-preview`; no se usan datos remotos. Se observaron:

- Desktop: onboarding vacío, Tracker bloqueado, vuelta al setup, Food 450 y Housing cero explícito,
  creación parcial, acceso directo a ficha y desglose 120 + Other 330 conservando 5.400 anuales.
- Mobile emulado: categoría a 427 px y 390 px, ficha, pestañas Monthly y Settings, tabla de Model /
  Actual / Applied, scroll/footer y mensaje de confirmación de Archive con impacto de diciembre.
- Se capturaron imágenes durante la revisión en la conversación, no una colección de PNG versionada.

No se afirma una regresión visual exhaustiva de todos los tamaños ni de los cambios CSS locales
realizados después. Quedan para la revisión de producto: teclado de dispositivo Android real,
matriz completa 360/768/1024/1440, `/design-system`, y repetición manual end-to-end de Restore,
Continue breakdown y estados de concurrencia. Sus operaciones sí están cubiertas por tests.
No se ha regenerado el demo remoto; fixtures y seeder canónicos de Fase 1 siguen vigentes.

## Siguiente paso

Revisión funcional y visual conjunta de Fase 2. La implementación está preparada para esa revisión;
Fase 3 requiere autorización posterior. No se han ejecutado migraciones, cargas remotas,
despliegues ni commits por parte de este agente.
