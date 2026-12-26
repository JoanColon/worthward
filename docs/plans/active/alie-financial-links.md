# Refactor ALIE — Financial Links

## Estado

- Fase 1 (auditoría y contrato): completada; D1–D6 aprobadas.
- Fase 2 (patrón compartido): implementada; validación visual en navegador pendiente.
- Fase 2.1 (consolidación): completada.
- Fase 3 (Assets e Income): implementada; validación visual en navegador pendiente.
- Fase 4 (Liabilities y Expenses): implementada; validación visual en navegador pendiente.
- Fase 5 (auditoría transversal y limpieza): completada.
- Correcciones finales previas al commit: aplicadas; validación visual en navegador pendiente.

### Fase 2 — lo implementado

- Dominio: `functions/shared/financial-links/` (roles, definiciones, estados, candidatos, cambios).
- Backend (`mutateFinancialModel`): vínculos Free; `relations` ampliado (`dividendIncomeId`, hoy `investmentIncomeIds` por D-018,
  `rentalIncomeIds`, `mortgageExpenseSync`) en create y update; referencias propias de Income
  (`propertyAssetId`, `portfolioIncomeSync`) y Expense (`mortgagePaymentSync`); sync explícito `false`
  en vínculos nuevos y ausencia = comportamiento previo; limpieza al borrar activos/hipotecas;
  borrado de gasto vinculado permitido; desconectar Sheets conserva la relación (D4).
- Cliente: `useFinancialLinkDraft`, `FinancialLinkedItems`, `FinancialLinkIndicator`, `?edit=` en las
  páginas de categoría, guard de descarte con `requestLeave`.
- Integrado en Settings de AssetForm, LiabilityForm, ExpenseForm e IncomeForm (solo Rental).
- Pendiente a propósito: Dividends sigue con su selector propio (Fase 3); toggles de sync
  («Sync dividend income», «Sync mortgage payment») y adaptación de MortgageDetailPage /
  RealEstateModelPage (Fase 4). (`MortgageDetailPage` enviaba `mortgageExpenseSync: true`; retirado en la Fase 5).
- Pendiente D2: `investable-wealth` sigue usando `mortgageLiabilityId` de `primary_home`; falta test
  explícito de que `rental_property` no se excluye (Fase 4).

## Correcciones finales previas al commit

Auditoría independiente contrastada con el código; todo confirmado salvo lo indicado.

1. **Desvincular con sync activo.** El borrador no enviaba el flag y el servidor validaba
   `{...previous, ...item}` antes de normalizarlo (referencia `null` + sync `true` ⇒ rechazo). Ahora el
   borrador envía `false` explícito al desvincular, `normalizeExpenseItem` conserva ese `false`, y el servidor
   aplica `applyDefaultSyncOnLink` **antes** de validar (update y batch de planning). Importe y distribución
   no cambian.
2. **Estados.** El estado efectivo (entitlement + fuente) se calcula desde ambos extremos; el
   entitlement es una opción del borrador (`getEntitlement`) y `AssetForm`, `LiabilityForm` y
   `MortgageDetailPage` lo reciben. `syncReason` distingue `no_source` y `no_pro` en la pista. La
   configuración guardada no se toca.
3. **Carga del modelo.** El borrador se relee cuando el modelo pasa a `ready`; añadir un vínculo después
   no sustituye los existentes (test específico).
4. **Activar dividend sync.** El backend toma el importe anual de `detail.portfolio.summary` del
   portfolio (`synchronizeDividendCandidate`, con `linkedDividendCalculation`) y conserva distribución y
   reinversión; ya no confía en el importe del formulario. Solo en la activación, no en ediciones.
5. **Limpieza.** `isMortgageEligibleProperty` reutilizada en el servicio; `isMortgageControllableExpense`
   única para candidatos y para `assertMortgageExpenseEligibility`; eliminados `includeDividends`,
   `options`, `hasLinks` y `selected`; `applyMortgagePayment` elimina la duplicación de la cuota; sin
   validación `wanted === true` muerta en `syncMortgageExpenseRelation`. `disconnectInvestmentPortfolio`
   comprueba `deletionPendingAt` dentro de la transacción (con test de carrera).

## Fase 5 — auditoría transversal (completada)

Cambios, todos sobre problemas confirmados:

- Eliminado `mortgageExpenseSync` (transporte, servicio cliente, validación y rama de activación en
  `syncMortgageExpenseRelation`): vincular desde la hipoteca nunca activa el sync. Único consumidor: un
  test. Riesgo: una pestaña con la SPA anterior que enviara el campo recibiría «relación no válida».
- Una automatización pausada (Pro caducado) ya no se presenta como «sincronizada» en Linked items:
  `syncPaused` en el borrador; el estado pasa a manual y la pista indica que requiere Pro. La elección
  configurada se conserva.
- Eliminadas 7 claves i18n de `income.form` del selector Manual/Linked.
- Sin cambios necesarios (verificado): `month-builders` solo aplica el calendario hipotecario con sync
  configurado + modelo activo (+ entitlement en la regla de vencimiento); `eligibleLinkedIncomeDocuments`
  excluye `portfolioIncomeSync === false` y la sincronización de Sheets ya exige Pro; desconectar Sheets
  fija sync `false` conservando la relación.

Pendiente de validación visual (navegador, desktop y móvil): Settings > Linked items en los cuatro
formularios y `MortgageDetailPage` (alta y edición), toggles «Sync dividend income» y «Sync mortgage
payment» con sus diálogos de confirmación, estados deshabilitados con su motivo, indicador en Overview,
campos bloqueados/desbloqueados de `ExpenseForm` con y sin Pro, `/design-system`.

## Fase 4 — Liabilities y Expenses (implementada)

- `useFinancialLinkDraft`, `FinancialLinkedItems` y el dominio se generalizan por tipo de vínculo:
  `syncSourceSupplies` y `linkSyncAvailability` (con `mortgagePaymentSyncAvailability`) sustituyen a las
  comprobaciones específicas de dividendos; las claves i18n de sync son por tipo
  (`financialLinks.sync.<tipo>.*`).
- `ExpenseForm` es el único editor de «Sync mortgage payment». Vincular nunca lo activa
  (`mortgagePaymentSync: false`); activarlo exige modelo hipotecario activo y Pro, pide confirmación
  (el pago pasa a mensual, fijo y recurrente) y aplica el importe en el borrador; desactivarlo conserva
  vínculo, importe y distribución. La Liability muestra el estado («Syncing mortgage payment»), sin
  toggle. Se elimina `expenseLinkFields`: el payload sale de `links.changes().fields`.
- `managedByMortgage` ya no depende de la mera existencia del vínculo: exige sync en el borrador y
  `mortgageAutomationEffective` (modelo activo + entitlement vigente). Con Pro caducado el formulario
  queda editable y el servidor no sobrescribe (problema pendiente resuelto). `ExpenseForm` recibe
  `workspaceEntitlement`; los vínculos son de solo lectura si el gasto está archivado o el workspace es demo.
- `MortgageDetailPage`: los dos selectores duplicados (propiedad y gasto) y su estilo/i18n se sustituyen por
  `FinancialLinkedItems` con borrador y `links.changes().relations`. Discrepancia: antes vincular un gasto
  desde el modelo enviaba `mortgageExpenseSync: true`; ahora los vínculos nuevos son `false` y la
  automatización se activa en el gasto (decisión «un único punto de edición»). El contrato de transporte
  `mortgageExpenseSync` quedó sin consumidores y se eliminó en la Fase 5.
- Sin cambios: reglas de patrimonio invertible (`investable-wealth`, ya testeado para
  `primary_home` vs `rental_property`), meses cerrados, Archive/Restore.

## Fase 3 — Assets e Income (implementada)

- `IncomeForm` ya no tiene selector Manual/Linked portfolio: Portfolio↔Dividends se gestiona en
  Settings > Linked items (mismo componente que Property↔Rental) y se muestra el indicador en Overview.
- El toggle «Sync dividend income» vive en `FinancialLinkedItems` (solo en el lado Income, que es el
  propietario del flag `portfolioIncomeSync`). Se ofrece solo con fuente compatible
  (`dividendSyncAvailability`: Sheet activo + `valueSource: model`) y Pro; si no, se muestra el motivo.
  Activarlo pide confirmación porque reemplaza el importe anual. Vincular nunca lo activa
  (`portfolioIncomeSync: false` explícito); desvincular lo desactiva.
- Desactivar o perder Pro/Sheet conserva relación, último importe, distribución y reinversión.
  Un vínculo legacy sin flag se interpreta como antes y no se reescribe si no se toca.
- Un portfolio desconectado sigue siendo vinculable (Free también); solo la sincronización exige
  Sheet + Pro, igual que valida el servidor.
- Eliminado: `incomeSource`, `linkedPortfolioId` editable, `linkedLocked`, `portfolioControlsIncome`,
  `dividendSyncToSave`, `dividendFormControlledByPortfolio` y la prop `portfolios` de `IncomeForm`
  (ahora recibe `workspaceEntitlement`). La automatización efectiva usa `dividendAutomationEffective`.
- Property↔Rental (1:N) verificado desde ambos extremos: solo referencia, sin automatización ni cambio de
  importes.
- Discrepancia justificada: el toggle no aparece en la ficha del portfolio (AssetForm), porque el flag
  pertenece al Income y duplicar el editor reabriría el doble punto de edición; el lado Assets muestra el
  estado («Syncs income») en solo lectura.

## Fase 2.1 — auditoría y consolidación

Hallazgos de la auditoría externa contrastados con el código:

| Hallazgo                                                               | Veredicto                    | Resolución                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F01 `effectiveExpenseMonth` ignora el sync                             | Confirmado                   | Usa `mortgageControlsExpense`; el calendario solo se aplica con sync configurado + modelo activo (entitlement ya lo resolvía `isLiabilityPaymentDueInMonth`).                                                                                                                                          |
| F02 `IncomeForm` guarda `portfolioIncomeSync: portfolioControlsIncome` | Confirmado                   | `dividendSyncToSave`: un vínculo conservado conserva su flag (incluida la ausencia legacy); solo elegir un portfolio decide de nuevo.                                                                                                                                                                  |
| F03 Portfolio desconectado no representable                            | Confirmado                   | `IncomeCategoryPage` ofrece todo portfolio no tomado; el formulario muestra el vínculo manual. El backend ya conservaba la relación.                                                                                                                                                                   |
| F04 Entitlement no considerado                                         | Parcialmente confirmado      | La activación ya exigía Pro; faltaba la ejecución. `mortgageAutomationEffective` / `dividendAutomationEffective` (configurado + fuente + entitlement) rigen reescritura de cuota y calendario. El sync de portfolios ya validaba acceso. Los estados relacionales siguen sin depender del entitlement. |
| F05 restricción `:disable` en ExpenseForm                              | Conservada                   | Es Archive/Restore; el backend rechaza archivar/desglosar un gasto vinculado (integridad, no automatización). Se desvincula primero. Sin cambios funcionales.                                                                                                                                          |
| F06 patrimonio invertible                                              | Ya correcto                  | Sin cambios; tests de regresión añadidos.                                                                                                                                                                                                                                                              |
| F07 borrador                                                           | Confirmado en parte          | La referencia propia se lee del documento (no de la resolución del store) y las relaciones de otros documentos no se envían con el modelo a medio cargar (`ready`).                                                                                                                                    |
| F08 desconexión no transaccional                                       | Confirmado (ventana pequeña) | `disconnectInvestmentPortfolio` lee los vínculos y escribe en una transacción.                                                                                                                                                                                                                         |
| Extra                                                                  | Hallado                      | La validación de reparto de `income.service` usaba `portfolioAssetId` como proxy de «automatizado»; ahora respeta el flag. Los guards de servidor ya no rechazan un `sync: true` ya guardado cuando la fuente deja de suministrar.                                                                     |

Validación: ver el informe de entrega de la Fase 2.1 (lint, tests y build ejecutados; sin validación
visual en navegador).

## Objetivo

Gestionar las cuatro relaciones principales entre Assets, Liabilities, Income y Expenses con un patrón
común: vincular, consultar y desvincular desde cualquier extremo, con una única referencia canónica,
y separando **relación** de **automatización** del importe.

| Relación                    | Cardinalidad | Referencia canónica (persistida en)                |
| --------------------------- | ------------ | -------------------------------------------------- |
| Portfolio ↔ Dividends       | 1:1          | `modelIncome/{id}.portfolioAssetId` (existente)    |
| Real estate ↔ Rental        | 1:N          | `modelIncome/{id}.propertyAssetId` (**nuevo**)     |
| Real estate ↔ Mortgage      | 1:1          | `modelAssets/{id}.mortgageLiabilityId` (existente) |
| Mortgage ↔ Mortgage payment | 1:1          | `modelExpenses/{id}.liabilityId` (existente)       |

Conceptos separados: **Relationship** (referencia, sin efecto económico propio), **Financial model**
(cómo se calcula una posición/flujo) y **Value source** (quién controla el importe).

## Contexto y evidencia (auditoría)

Todas las escrituras de estos campos pasan por `functions/features/financial-model/service.js`
(`mutateFinancialModel`) y por `functions/features/investment-portfolios/service.js`. Firestore Rules
solo permiten leer `model*`; las escrituras son Admin SDK.

### Estado actual por relación

**Portfolio–Dividends** (`portfolioAssetId` en Income)

- Validación: `validatedCanonicalItem` (solo `investments/dividends`), unicidad
  `assertUniquePortfolioIncomeLink` (1:1).
- **Relación y automatización están fusionadas.** El vínculo se crea desde IncomeForm (selector
  Manual | Linked portfolio, `IncomeForm.vue:146-190`); no se puede desvincular al editar
  (`linkedLocked`). La automatización es implícita: `portfolioControlsIncome` ⇔ el portfolio tiene
  `valueSource === 'model'`; la sincronización (`investment-portfolios/service.js:173-270`) sobrescribe
  `amount` de todo Income vinculado elegible con `linkedDividendCalculation`.
- Desvinculación actual: solo al eliminar el portfolio (`unlinkPortfolioIncome`) o al desconectar
  Google Sheets (`disconnectInvestmentPortfolio`, que **además pone `portfolioAssetId: null`**, perdiendo
  la relación).
- Portfolio sin Google Sheets no tiene fuente de dividendos: hoy el vínculo carece de sentido sin Sheets.

**Property–Mortgage** (`mortgageLiabilityId` en Asset)

- Solo Real estate `primary_home`/`rental_property`; 1:1 en ambos sentidos
  (`assertLinkedMortgage`, `syncMortgageAssetRelation`).
- `assertMortgageManagedRelationship` **prohíbe** crear/cambiar el campo desde el asset: solo se
  escribe vía `relations.mortgageAssetId` al actualizar la liability (MortgageDetailPage). Los
  formularios ALIE y `RealEstateModelPage` solo lo leen.
- `assertAdvancedModelAccess`: cualquier `relations != null` exige Pro. Un usuario Free no puede
  vincular ni manualmente.
- **Efecto en el motor:** `investable-wealth.js` (`primaryHomeMortgageLiabilityIds`) excluye la hipoteca
  de la vivienda habitual del patrimonio invertible usando este campo. Vincular manualmente cambiaría
  ese cálculo (ver decisión D2).

**Mortgage–Expense** (`liabilityId` en Expense)

- Solo `housing/mortgage_rent`, entryMode `detailed`, no archivado ni Unclassified
  (`assertMortgageExpenseEligibility`); 1:1; **requiere `detail.mortgage` (modelo) al vincular**
  (`syncMortgageExpenseRelation`) y también se gestiona solo vía `relations.mortgageExpenseId`.
- Automatización implícita: si la hipoteca tiene modelo v2 con `valueSource: 'model'`, el gasto se
  reescribe (`synchronizeExpenseCandidate`, `syncMortgageExpenseRelation`) y `ExpenseForm` bloquea
  importe/frecuencia (`:disable="Boolean(expense.liabilityId)"`, `ExpenseForm.vue:248,262`).
- Un gasto con `liabilityId` no se puede eliminar ni por categoría (`service.js:424,450`).
- `month-builders.js:173` pone a 0 los meses sin cuota exigible cuando hay `liabilityId` + modelo v2
  (efecto de relación + modelo, no de `valueSource`). No hay doble cómputo con la deuda: el gasto
  sigue siendo flujo y el saldo posición.

**Property–Rental** — no existe. Income `real_estate`/`rental` no tiene referencia a asset.

### Otros consumidores de los campos

`MortgageDetailPage.vue` (selectores y guardado de relaciones), `RealEstateModelPage.vue` (lee la
hipoteca vinculada y su proyección), `ExpenseCategoryPage.vue`, `LiabilityCategoryPage.vue`,
`AssetCategoryPage.vue`, `IncomeCategoryPage.vue`, normalizadores en `src/services/firebase/*.js`,
`liabilities-store.js`, `financial-model-mutations.service.js` (payload `relations`), tests en
`test/functions/financial-model-service.test.js`, `investment-portfolios-service.test.js`,
`test/services/financial-model-payload-services.test.js`, `test/security/firestore-demo.rules.test.js`.

## Contrato propuesto

### Referencia canónica

Se conservan los tres campos existentes y se añade uno (`propertyAssetId` en Income rental). Cada
relación vive en **un solo documento**; el otro extremo se resuelve consultando el campo
(índice/consulta o filtro en memoria de la colección ya cargada). No hay colección genérica de
relationships ni referencias duplicadas.

### Automatización separada

Campo opcional adicional en el documento que ya porta la referencia:

| Relación         | Campo                                  | Ausente (documentos existentes)                                                |
| ---------------- | -------------------------------------- | ------------------------------------------------------------------------------ |
| Dividends        | `Income.portfolioIncomeSync: boolean`  | equivale a `true` si la fuente es elegible (preserva el comportamiento actual) |
| Mortgage payment | `Expense.mortgagePaymentSync: boolean` | equivale a `true` si la hipoteca tiene modelo v2 con `valueSource: 'model'`    |

Estados derivados: _Independent_ = sin referencia; _Linked_ = referencia y sync efectivo `false`;
_Linked & automated_ = referencia, sync `true` y fuente compatible y autorizada. Las nuevas escrituras
persisten el booleano explícito. No hay migración masiva: la lectura interpreta la ausencia.

La _fuente compatible_ sigue siendo la existente: portfolio con `spreadsheetUrl` y `valueSource: 'model'`
(Pro), o hipoteca con modelo v2 y `valueSource: 'model'`. `valueSource` del portfolio/hipoteca sigue
siendo el control del **valor de la posición**; el nuevo booleano controla solo el **importe del flujo
vinculado**.

### Operaciones canónicas (backend)

Un módulo de dominio compartido `functions/shared/financial-links/` (contrato, elegibilidad,
cardinalidad, resolución del estado) usado por `mutateFinancialModel` y por la sincronización de
portfolios. Operación única: el guardado de un ítem acepta `links` (extremo editado → cambios de
referencia y de sync) y los aplica en la misma transacción que el ítem y el mes abierto de
`financialYears`:

- `link(a, b)` / `unlink(a, b)` / `setSync(relation, enabled)` con validación por tipo, cardinalidad,
  mismo workspace, ownership intacto y eliminación de la prohibición `assertMortgageManagedRelationship`
  (reemplazada por las reglas anteriores).
- Desde cualquier extremo, el resultado es la misma escritura canónica (p. ej. vincular desde el
  portfolio escribe `portfolioAssetId` en el Income; desde el Income lo escribe en sí mismo).
- `relations` actual de liability (`mortgageAssetId`, `mortgageExpenseId`) pasa a ser un caso de
  `links`; MortgageDetailPage y RealEstateModelPage usan la misma operación.

### Ciclo de vida

- Desvincular: borra la referencia y desactiva sync; conserva ítems, importes y distribución.
- Eliminar un extremo: limpia referencias (ya existe para portfolio e hipoteca; se amplía a
  `propertyAssetId`), sin borrar el otro ítem.
- Desactivar sync: conserva relación y último importe válido; pasa a manual.
- Desconectar Google Sheets: **conserva** `portfolioAssetId` y pone `portfolioIncomeSync: false` (hoy lo
  borra); decisión D4.
- El borrado de gastos vinculados se permite solo si se limpia la relación en la misma transacción
  (hoy está prohibido).

### UX

Componente compartido `src/components/financial/FinancialLinkedItems.vue` al inicio de Settings de los
formularios aplicables (antes de Notes/Ownership), con: estado sin vincular (acción contextual y
selector de ítems compatibles), estado vinculado (icono de módulo, nombre, categoría, importe, abrir,
cambiar, desvincular) y toggle de sync («Sync dividend income», «Sync mortgage payment»). Indicador
discreto en Overview con enlace a Settings. Cambios solo en el borrador del formulario (se aplican al
guardar; entra en el guard de descarte existente); confirmación contextual al perder automatización.

## Fuera de alcance

Cash–Interest (incluido después por [D-018](../../DECISIONS.md)), vehículos y préstamos, deudas personales, seguros, impuestos, mantenimiento, gastos
inmobiliarios secundarios, relaciones genéricas, indicadores de rentabilidad, nuevos modelos avanzados,
flujos de creación anidados, migraciones sobre producción, commits/despliegues.

## Decisiones que requieren aprobación

- **D1 — Cardinalidad Property–Rental 1:N con referencia en Income** (`propertyAssetId`). Es la
  propuesta; no cambia la arquitectura existente.
- **D2 — Efecto en el motor de las relaciones manuales.** `investable-wealth` excluye la hipoteca de
  la vivienda habitual vía `mortgageLiabilityId`; `month-builders` anula meses sin cuota cuando hay
  modelo v2. Hoy solo Pro/Mortgage Model puede crear el vínculo. Si el vínculo manual es gratuito,
  esa exclusión se extiende a usuarios Free. Propuesta: mantenerla (es la semántica de la relación
  vivienda habitual–hipoteca) y documentarlo en `FINANCIAL_ENGINE.md`. Alternativa: que esos efectos
  dependan de modelo activo.
- **D3 — Entitlements.** Propuesta: vincular/desvincular manualmente es Free; activar automatización
  mantiene las restricciones Pro actuales; perder Pro conserva la relación y pausa la automatización
  según D-011. Requiere cambiar `assertAdvancedModelAccess` (hoy `relations != null` ⇒ Pro).
- **D4 — Desconectar Google Sheets conserva la relación** y pasa a manual (cambia
  `disconnectInvestmentPortfolio`).
- **D5 — Gasto hipotecario vinculable sin modelo** y borrado de gasto vinculado permitido con limpieza
  de relación.
- **D6 — Nombres de campos de sync** (`portfolioIncomeSync`, `mortgagePaymentSync`) y ausencia = estado
  actual (sin migración).

## Riesgos

- Sobrescritura de importes: al activar sync se reescribe el importe; debe confirmarse y conservar
  distribución (`linkedDividendCalculation`, `synchronizeExpenseCandidate`).
- Doble cómputo: la cuota sigue siendo flujo de Expenses y el saldo posición de Liabilities; el vínculo
  no añade ninguna partida. Test explícito.
- Concurrencia: sync de portfolios compara versiones de Income; añadir cambios de vínculo no debe romper
  `sameDocumentVersions`.
- `financialYears`: toda mutación que cambie importes escribe solo el mes abierto en la misma
  transacción; los cambios de relación sin cambio de importe no deben reescribir meses.
- Demo: sin persistencia; los formularios en `worthward_demo` muestran la sección en solo lectura.
- Docs/código con prohibición explícita «gestionar desde el modelo hipotecario» deben actualizarse a la
  vez (Rules no cambian: escrituras siguen siendo Admin SDK).

## Fases

1. **Contrato** (esta auditoría): aprobar D1–D6.
2. **Patrón UX/UI compartido**: `FinancialLinkedItems`, indicador en Overview, integración con borrador
   y descarte; operación `links` en backend y servicio cliente.
3. **Assets e Income**: Portfolio–Dividends (relación ≠ sync, adaptar selector de IncomeForm) y
   Property–Rental.
4. **Assets, Liabilities y Expenses**: Property–Mortgage y Mortgage–Expense manuales; adaptar
   `MortgageDetailPage` y `RealEstateModelPage` a la operación común.
5. **Validación y limpieza**: eliminar selectores/estilos duplicados, retrocompatibilidad, docs
   (`PRODUCT`, `DATA_MODEL`, `FINANCIAL_ENGINE`, `ARCHITECTURE`, `DESIGN_SYSTEM`, `DECISIONS`).

## Tests previstos

Vinculación/desvinculación desde ambos extremos, una única referencia persistida, cardinalidades,
incompatibles, limpieza al eliminar, relación manual sin modelo, activar/desactivar sync con último
importe válido, sync de dividendos, cuota hipotecaria sin doble cómputo, documentos existentes sin los
campos nuevos, ownership/scope, aislamiento entre workspaces, demo y entitlements, atomicidad con
`financialYears`, meses cerrados intactos, descarte sin escritura. Base: `npm run lint:check`,
`npm test`, `npm run build`, más `npm run test:rules` si cambia la frontera de escritura.

## Tareas pendientes

- [x] Aprobación de D1–D6.
- [x] Fases 2–5 implementadas.
- [ ] Validación visual en navegador (ver Fase 5).
