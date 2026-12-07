# Acceptance scenarios

> **Especificación congelada.** Describe el diseño aprobado del rediseño de Expenses y puede
> mencionar nombres anteriores (`isRemainingEstimate`, `remainingEstimateLevel`, subcategoría
> `Other`, «Remaining estimate»). El contrato vigente está en [`DATA_MODEL.md`](../../DATA_MODEL.md),
> [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`DECISIONS.md`](../../DECISIONS.md)
> («Expenses — Unclassified como concepto único»); ante cualquier diferencia prevalecen esos documentos.

## Contrato y onboarding

- El onboarding exige al menos una categoría y crea las seleccionadas con estimación numérica cero.
- `entryMode` es obligatorio en modelo, servicio y backend.
- Solo se acepta el documento Tracker v2 plano; no se persisten totales, año ni mes derivados.

## Breakdown

- Food 450/mes → Restaurants 120 + residual Other 330 mantiene 5.400/año.
- Continue breakdown 250 desde residual 330 → residual 80; un Other ordinario no cambia.
- Calendarios personalizados se calculan mes a mes y conservan ownership y clasificación.
- Un desglose superior al original muestra delta mensual/anual y requiere confirmación.
- Cancelar o fallar atómicamente no cambia ningún documento.
- Una modificación concurrente invalida el preview; no se confirma con datos obsoletos.
- El ID original y sus notas quedan en el residual. General es ordinario.
- Residual con estimación y doce meses a cero se oculta sin borrarse ni adquirir otro estado.

## Histórico y ciclo de vida

- Archivar en julio conserva byte-equivalente la sección Expenses de enero-junio, incluso sin
  `positionStatus: closed`, y pone julio-diciembre a cero donde corresponda.
- Editar otro gasto en agosto conserva enero-julio. Rebuild posterior produce el mismo resultado.
- Corrección de Tracker sobre marzo conserva su estimación histórica y actualiza solo
  actual/effective en la misma transacción que el documento mensual.
- El cambio de año congela el año anterior y construye enero del nuevo desde el modelo vigente.
- Restore empieza a cero. Registros, decisiones, IDs y propiedades históricas permanecen.
- Archive/breakdown de gasto controlado por hipoteca se rechaza.

## Tracker e integridad referencial

- Solo un ítem detallado, existente, activo, no residual y de subcategoría habilitada admite registro
  nuevo.
- Una corrección histórica autorizada funciona aunque el ítem esté archivado o tracking desactivado.
- No se crean entradas ni decisiones para `itemId` inexistente, ni siquiera llamando directamente al
  backend.
- Carrera Delete vs alta Tracker termina en uno de dos estados válidos: ítem+registro o ninguno; nunca
  registro huérfano.
- Delete falla ante cualquier entrada, decisión o vínculo financiero.
- Direct client write a `expenseTracking` is rejected; demo remains read-only.
- Workspaces compartidos validan member scope, ownership y autorización efectiva.

## Reconciliación

- Car 1 plan 120/recorded 135 + Car 2 plan 80/sin registros, con tracked/model, aplica 215.
- `model`, `tracked` y `combined` producen valores por ítem y por miembro correctos.
- Ausencia de decisión aplica modelo sin marcar reviewed.
- `tracked + reviewed` sin registros aplica cero; `model + reviewed` conserva estimación.
- Add/edit/delete posterior conserva decisión, aplica el actual corregido y marca pending.
- Borrar la última entrada no borra reconciliación.
- Acción agrupada escribe decisiones individuales.
- `buildExpenseMonth` y `applyTrackingMonth` producen el mismo mes para la misma entrada canónica.
- Una mutación de Tracker no deja fuente y `financialYears` en estados intermedios ni provoca una
  segunda escritura por trigger.
- `subcategory.source` no existe; cada ítem conserva `source` y agregados usan `effective`.
- Coverage mensual/anual deriva correctamente estados model/tracked/mixed desde fuentes de ítems.

## Integración y UX

- Dashboard, Plan, Progress, Strategy y milestones conservan resultados financieros esperados.
- Distribuciones all/member, porcentajes y ownership distinto entre modelo y registros suman igual en
  ítem, subcategoría, categoría, mes y año.
- Copy de `UX_COPY.md` aparece en onboarding, transiciones, warnings y confirmaciones.
- Desktop y mobile mantienen roles semánticos, foco, teclado y ausencia de diálogos duplicados.
- Fixtures, seeder y demo solo contienen el contrato canónico.
