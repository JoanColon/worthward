# Expenses redesign — entrega de Fases 0 y 1

Fecha: 4 de diciembre de 2026.

Estado: implementación del motor y persistencia terminada y preparada para revisión. La Fase 2
requiere autorización separada. Este informe registra la entrega; los contratos normativos viven en
`docs/DATA_MODEL.md`, `docs/FINANCIAL_ENGINE.md` y `docs/redesign/expenses/`.

## Resultado

Expenses adopta un único contrato canónico. Tracker conserva entradas planas y decisiones por ítem;
su callable actualiza el documento mensual y el mes financiero en una transacción. Se comparte la
regla financiera entre construcción completa y actualización incremental. Los meses anteriores al
corriente se conservan permanentemente como snapshots de Expenses.

La UI existente se ha adaptado al contrato individual y muestra reviewed/pending. Planning conserva
su presentación actual; el rediseño completo de las tres vistas corresponde a las fases siguientes.

## Documentación

- Consolidados los ocho documentos de `docs/redesign/expenses/`, con decisiones aprobadas, contratos,
  copy contextual y fases 0–5.
- Actualizados `DATA_MODEL`, `FINANCIAL_ENGINE`, `ARCHITECTURE`, `ACCESS_CONTROL` y `DECISIONS` para
  reflejar los contratos efectivamente implementados.
- Conservado `AUDIT.md` como trazabilidad de los hallazgos iniciales y de la operación breakdown
  pendiente de Fase 2.

## Contratos implementados

- Modelo: `entryMode` y `estimateStatus` obligatorios; `archived` e `isRemainingEstimate` opcionales,
  solo verdaderos. Unknown y archived exigen importes numéricos a cero. Residual pertenece a Other.
- Tracking: `schemaVersion: 2`, `entries`, `reconciliation` y auditoría; desaparecen año, mes, totales
  y categorías anidadas persistidos.
- Revisión: `reconciliation[itemId]` conserva model/tracked/combined, reviewed/pending y auditoría.
  Modificar entradas mantiene la decisión y marca pending. Borrar la última entrada conserva la
  decisión y tracked sigue aplicando cero.
- Proyección: `financialYears.schemaVersion: 2`; `source` solo por ítem. Se mantienen estimated,
  actual, effective, jerarquía, IDs y mapas por miembro. History deriva coverage desde fuentes de
  ítems.
- Mutaciones: `mutateExpenseTracking` valida membership, onboarding, referencias, elegibilidad,
  importe, fecha y ownership, y escribe fuente más proyección atómicamente.
- Seguridad: Rules rechaza toda escritura directa de tracking y conserva lectura autenticada del
  demo. No existe trigger de tracking redundante.

## Histórico e integridad

Toda mutación del modelo y reconstrucción del año existente conserva Expenses de meses anteriores
al corriente, incluso sin `positionStatus: closed`. El servidor calcula la frontera con la fecha de
Madrid; un mes solicitado para cierre de posiciones no puede retroceder esa frontera. Un año previo
existente conserva toda su sección Expenses y el nuevo año usa el modelo vigente.

Las correcciones de Tracker parten de la estimación del snapshot del mes solicitado y actualizan sus
valores registrados/aplicados. No sustituyen el modelo fuente ni estimaciones futuras.

Delete lee todas las referencias mensuales y rechaza ítems con entradas, revisión o vínculo
hipotecario. Tracker lee los mismos documentos de modelo, por lo que las carreras con Delete se
serializan. El emulador verificó alta y reconciliación concurrentes contra Delete.

## Archivos creados

- `functions/features/expense-tracking/callable.js`
- `functions/features/expense-tracking/service.js`
- `functions/shared/expenses/tracking.js`
- `functions/shared/expenses/fixture-validation.js`
- `test/functions/expense-tracking-service.test.js`
- `test/functions/expense-fixture.test.js`
- `test/services/expense-tracking-service.test.js`
- este informe.

## Archivos modificados

Backend y Rules:

- `firestore.rules`
- `functions/index.js`
- `functions/features/financial-model/service.js`
- `functions/features/financial-years/projection.js`
- `functions/features/financial-years/service.js`
- `functions/features/financial-years/triggers.js`
- `functions/shared/expenses/reconciliation.js`
- `functions/scripts/seed-demo.mjs`

SPA:

- `src/config/expense-tracking-categories.js`
- `src/domain/financial/expense-tracking.js` — reexporta el dominio compartido.
- `src/domain/financial/history.js`
- `src/services/firebase/expense-tracking.service.js`
- `src/services/firebase/expenses.service.js`
- `src/services/firebase/model-config.service.js`
- `src/stores/expense-tracking-store.js`
- `src/pages/ExpenseTrackerPage.vue`
- `src/pages/ExpensesPage.vue` y `src/pages/ExpenseCategoryPage.vue` — payloads canónicos.
- `src/components/expenses/ExpenseReviewDialog.vue`
- `src/components/expenses/ExpenseTrackingEntryDialog.vue`
- `src/i18n/en-US/index.js` — copy del gate y estados de review.

Regresión existente adaptada:

- `test/domain/financial/expense-tracking.test.js`
- `test/domain/financial/history.test.js`
- `test/functions/exports.test.js`
- `test/functions/financial-model-service.test.js`
- `test/functions/financial-year.test.js`
- `test/functions/financial-years-service.test.js`
- `test/security/firestore-demo.rules.test.js`
- `test/services/expenses-service.test.js`
- `test/services/financial-model-payload-services.test.js`
- `test/stores/expense-tracking-store.test.js`

Los documentos modificados se enumeran arriba. Ningún archivo productivo se ha eliminado por
completo. Se han respetado los cambios locales de CSS, sistema de diseño y otras páginas.

## Código y estructuras retirados

- Decisión de reconciliación por subcategoría y borrado implícito de model.
- Borrado de revisión al eliminar la última entrada.
- Escrituras transaccionales de Tracker desde navegador.
- `onExpenseTrackingWritten` y su export.
- `validExpenseTracking` en Rules, sustituido por bloqueo de escritura directa.
- `trackedValue` y reglas de reconciliación duplicadas en proyección.
- Totales persistidos y jerarquía redundante de Tracker.
- `source` agregado de subcategoría.

## Validación

- `npm test`: 525 tests aprobados en 70 archivos; diez pruebas Rules omitidas sin emulador,
  ejecutadas y aprobadas después de forma separada.
- `npm run test:rules`: diez pruebas aprobadas, incluidas las carreras Delete/Tracker y demo read-only.
- `npm run build`: correcto; aviso de tamaño de chunks existente.
- ESLint completo del cliente y `npm --prefix functions run lint`: correctos.
- Prettier focalizado en archivos de esta fase y `git diff --check`: correctos.
- `npm run lint:check`: se detiene por formato en `AssetCategoryPage.vue`,
  `LiabilityCategoryPage.vue` y `PlanPage.vue`, fuera de esta fase. Se conservó su contenido.
- Seeder: dry-run local correcto sobre fixture temporal canónico de siete documentos, con doce
  meses materializados y el caso Car 1/Car 2. Ninguna escritura remota.

Invariantes comprobadas: 120/135 tracked más 80/model aplica 215; cero frente a ausencia;
model/tracked/combined; pending tras corrección; ownership diferente entre modelo y registros;
equivalencia build/incremental; archivo en julio seguido de edición ordinaria en agosto sin alterar
enero-junio; reconstrucción con mes de posición anterior; año previo y año nuevo; referencias y
permisos.

Las pruebas de motor verifican archive mediante la actualización canónica a cero; su flujo visual y
la operación breakdown se implementarán en Fase 2.

## Decisiones de implementación

- El backend genera IDs de entradas; el cliente conserva el ID recibido al corregir.
- Las fechas cruzan el callable como `YYYY-MM-DD`; se persisten como Timestamp a las 12:00 UTC y se
  presentan como fecha de calendario UTC para evitar desplazamientos por zona horaria.
- El cliente recarga el documento tras el callable para recibir Timestamps nativos del SDK.
- La lógica de mutación reviewed/pending también se comparte, evitando implementaciones distintas
  entre navegador y backend.
- Las mutaciones actualizan la cache del mes/año y refrescan el año financiero en la pantalla.

## Límites y preparación para Fase 2

No quedan decisiones funcionales nuevas ni bloqueos arquitectónicos. Permanecen estos límites:

- Delete escanea meses completos, una decisión de simplicidad MVP cuya escalabilidad se revisará si
  el volumen futuro lo exige.
- Un snapshot anual eliminado requiere recuperación operativa; no se inventa historia desde el
  modelo actual.
- El demo remoto y datos locales anteriores necesitan una futura carga canónica autorizada. El
  seeder no convierte formatos anteriores.
- No se ha ejecutado validación visual manual de responsive en esta fase. Está pendiente en las
  fases UX y de validación integral.
- El lint global conserva los tres avisos de formato ajenos indicados.

Fase 2 puede comenzar tras revisar esta entrega. Onboarding atómico, ficha común, breakdown con
preview concurrente, General y Archive/Restore UX siguen en su alcance aprobado.

No se han ejecutado migraciones, regeneraciones remotas, despliegues ni commits.
