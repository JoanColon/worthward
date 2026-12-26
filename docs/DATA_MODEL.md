# Modelo de datos

## Convenciones

Firestore es la persistencia principal. Todos los datos financieros pertenecen a un workspace. Los
IDs de categorías, subtipos, milestones y modelos forman parte del contrato persistido y no deben
renombrarse por motivos de presentación o marca.

Las definiciones exactas se validan en los normalizadores de `functions/shared/`, servicios y tests;
este documento describe relaciones y fronteras, no duplica cada campo.

## Colecciones raíz

### `users/{uid}`

Documento de preferencias del usuario:

- `activeWorkspaceId`: workspace persistente seleccionado; nunca puede ser el demo;
- `quickLinksByWorkspace`: accesos rápidos por workspace;
- `termsAcceptance`: `{ version, acceptedAt }` de los Términos de uso aceptados (`TERMS_VERSION` en
  `src/config/legal.js`); `acceptedAt` es la hora del servidor. Se registra al crear la cuenta con email
  y al entrar con Google, que muestran la aceptación;
- `updatedAt`.

El cliente autenticado solo puede escribir esos campos en su propio documento.

#### `users/{uid}/private/subscription`

Proyección privada de la cuenta: plan, proveedor, estado, expiración y activación autoritativa. El
usuario puede leerla; solo Admin SDK escribe.

#### `users/{uid}/private/trial`

Trial promocional consumible una vez: `startedAt`, `expiresAt` y `endedNoticeShownAt`. Lectura del
propio usuario y escritura exclusiva de Functions.

### `billingPurchases/{purchaseTokenHash}`

Registro autoritativo de una compra Google Play. El ID es SHA-256 del purchase token. Conserva la
relación con usuario, producto, base plan, estado, expiración y acknowledgement. No admite acceso de
cliente.

### `workspaceInvites/{tokenHash}`

Invitación de un solo uso cuyo ID es el hash del token. Contiene workspace, rol, expiración y estado
de consumo. Solo Functions puede acceder.

## `workspaces/{workspaceId}`

Campos centrales:

- identidad, nombre, moneda y tipo informativo;
- `createdBy` como owner original;
- `memberIds` como fuente de membership;
- `members` como mapa de rol, nombre y metadatos; `avatarInitials` (una o dos letras o dígitos en
  mayúsculas) y `avatarColor` (ID de `AVATAR_COLORS`) son opcionales e independientes: sin ellos se
  aplican las iniciales de `displayName` y el color `slate`;
- `entitlement` como proyección efectiva del owner (`createdBy` sigue al owner vigente);
- `formerMembers[uid] = { displayName, leftAt }`: solo para identificar el histórico cerrado (no concede
  nada, solo lo escribe el backend, la reincorporación lo elimina y `deleteAccount` anonimiza el nombre);
- `milestoneTracking`;
- marcas de creación, actualización y borrado pendiente.

`members` no sustituye a `memberIds` para autorización. El tipo `personal/shared` describe la
composición, pero no concede acceso.

`entitlement` contiene `tier`, `expiresAt`, `lastProEndedAt` y `updatedAt`. `lastProEndedAt` es la
referencia temporal de la última pérdida efectiva de Pro; no concede acceso ni sustituye la
evaluación de `tier` y `expiresAt` contra el reloj.

`worthward_demo` es un ID reservado. Se descubre fuera de la consulta ordinaria de membership y no
se guarda como workspace activo del usuario. Con `DEMO_ACCESS_ENABLED` en `false` el cliente no lo
descubre; en `true` (estado actual) se lista junto a los workspaces reales. Su contenido es el fixture
generado descrito en [`operations/DEMO.md`](operations/DEMO.md): `type: shared`, dos miembros y su
`entitlement` es solo informativo (el cliente proyecta Pro para el demo).

## Configuración y modelo fuente

### `workspaces/{id}/modelConfig/{section}`

Configuración por dominio, incluyendo selecciones de categorías, `whatIf`, `whatIfStrategies` y `retirementScenarios`.
What If y Strategy son documentos separados: guardar Strategy no elimina la configuración Free.
`whatIfStrategies` usa `schemaVersion: 3`. Rules rechaza escribir otra versión y la app rechaza leerla: los
documentos anteriores se migran
([`operations/STRATEGY_SCENARIO_MIGRATION.md`](operations/STRATEGY_SCENARIO_MIGRATION.md)), nunca se convierten al
leerlos. Cada escenario guarda solo decisiones del usuario:

- `allocation`, `investmentMix` (solo distribución), `inflationAnnualPercent`, `horizonYears`, `cashTargetMonths`;
- `investmentVolatilities`: porcentaje anual por tipo, 0–200, cero válido;
- `freedDebtPayments`: `spend` (por defecto) o `save`;
- `assumptions` (opcional): por clase y `cash`, `appreciationPercent` (−99 a 100), `grossYieldPercent` (0 a 100),
  `incomeTaxPercent` (0 a 99) y `reinvestmentPercent` (0 a 100). Real Estate y Business Equity solo tienen
  apreciación;
- `ordinaryIncomeGrowthPercent` (opcional, −50 a 50): sin él, los ingresos crecen con la inflación;
- `realEstateValuation: 'scenario'` (opcional): los inmuebles con modelo siguen también la hipótesis de su clase.

Un campo opcional ausente sigue al Financial Model o al estimado; restaurarlo es borrarlo. Un valor fuera de rango es
un error, no se sustituye. Los totales, las cifras vinculadas y los resultados de Monte Carlo nunca se persisten.

`retirementScenarios` (`schemaVersion: 1`, `activeScenarioId`, de 1 a 10 `scenarios`) guarda los escenarios de
Retirement, separados de los de Your Strategy. No existe hasta el primer cambio. Cada escenario tiene:

- `id` y `name`;
- `strategyScenarioId`: el escenario de Your Strategy que proyecta la acumulación. Si ya no existe, la referencia se
  conserva y no hay proyección hasta elegir otro; nunca se sustituye por el activo;
- `hypotheses`: por scope (`all` o ID de miembro), las hipótesis de `DEFAULT_RETIREMENT_STATE`
  (`src/domain/financial/retirement-plan.js`). `null`, o una clave ausente en los mapas por clase y en
  `sourceOverrides`, significa vinculado; un valor es manual. Un scope ausente tiene todo por defecto.

Un valor inválido o de otra versión es un error al leer. No guarda resultados ni valores resueltos.

`expenses`, `assets`, `liabilities` e `income` son server-owned: se escriben mediante
`mutateFinancialModel` con validación canónica y en la misma transacción que el mes abierto. La
configuración de categorías de Assets, Liabilities e Income solo guarda `enabled`
(`setPositionCategories`): el valor y el ownership de una categoría viven siempre en sus ítems.

**Límite de tamaño:** `financialYears/{año}` no tiene tope de ítems. `writeOpenMonth` rechaza con
`resource-exhausted` una mutación que aumente el tamaño anual proyectado (actual + meses restantes ×
mes abierto) por encima de 900 KiB; nunca bloquea cierre, sincronización, reconciliación ni borrados.

### Colecciones `model*`

- `modelAssets`
- `modelLiabilities`
- `modelIncome` (`calculation` recurrente: campos opcionales `distribution` = `spread` | `frequency` |
  mes | `irregular`; un salario irregular se guarda como `recurring` anual con `irregular`, `startMonth` y `monthlyWeights`; ausentes = reparto uniforme anterior, sin
  migración. `frequency` solo con mensual/trimestral; mes e `irregular` solo con anual;
  `monthlyWeights` son doce importes no negativos que actúan como patrón relativo del anual)
- `modelExpenses`

Assets, Liabilities e Income comparten con Expenses el contrato de configuración progresiva:
`entryMode` (`simple` | `detailed`; ausente se lee como `detailed`), `isUnclassified` y
`unclassifiedLevel`
(`category` = Unclassified de la categoría, `subcategory` = Unclassified de un ítem o subcategoría, que conserva su ID y
`subcategoryId`). Un simple es el único ítem activo de su categoría y solo cambia de estructura
mediante `breakdownItem` (`mutateFinancialModel`): una transacción transforma el origen, crea los
ítems conocidos, hereda el ownership del origen y actualiza el mes abierto. Rechaza un estado
esperado obsoleto (`stale-preview`), los ítems con relaciones propias (`portfolioAssetId`,
`propertyAssetId`, `liabilityId`, `mortgageLiabilityId`) o recibidas de otra sección (un ingreso
vinculado a un activo; un activo o gasto vinculado a un pasivo) y los de modelo especializado
(`detail`). `create` y `update` nunca alteran `entryMode`,
`isUnclassified` ni `unclassifiedLevel`. La estructura vive en `functions/shared/core/breakdown.js`.

Estimación simple de Assets y Liabilities: un documento `simple` con la subcategoría genérica de la
categoría (`real_estate_other`, `investment_other`, `cash_other`, `business_other`,
`vehicle_valuable_other`, `other`; en pasivos, la propia categoría), valor (`currentValue` o
`balance`), `valueSource: manual` y el ownership elegido (`functions/shared/positions/simple-estimate.js`).
Los activos llevan `detail: {}`; los pasivos solo cuando un modelo lo define. El breakdown guarda el
residual en ese mismo campo de valor (`max(0, original − asignado)`,
`functions/shared/positions/breakdown.js`). Borrar el último ítem de una categoría la deja vacía: nunca
se recupera una estimación anterior.

`valuePending: true` (opcional, solo servidor) marca un cero de plantilla que nadie ha proporcionado.
Lo escriben Quick start (`functions/shared/workspaces/quick-start.js`) y las categorías que se activan
mientras todos los ítems de la sección siguen marcados. Se elimina al guardar el ítem (`update`,
incluido un cero sin cambios), al desglosarlo o al aceptar su formulario en el configurador de
Expenses; nunca se persiste `false` ni lo puede añadir un cliente. Ausente significa dato
proporcionado, por lo que los documentos existentes no requieren migración. No se copia a
`financialYears`: allí solo influye en `moduleStatus`.

Cada documento tiene categoría/subtipo, valores del dominio, ownership y, cuando corresponde,
`detail` versionado para modelos avanzados. Las categorías simples pueden usar documentos de
configuración estables; los elementos con identidad propia conservan su ID durante actualizaciones.

En inmueble, hipoteca y portfolio, `valueSource: 'model' | 'manual'` conserva la decisión de quién
controla el valor L2. El estado suspendido no se persiste: se deriva de modelo existente, fuente y
entitlement del workspace. Un modelo controlador (inmueble v2, hipoteca v2 o portfolio conectado) persiste siempre un
`valueSource` explícito (`manual` o `model`); la lectura no infiere nada y rechaza un valor ausente o
desconocido. Solo la creación aplica el default `model` (`canonicalModelValueSource`). Sin modelo el
ítem es `manual`. Los fixtures de demo deben persistir `valueSource` explícito
([`operations/DEMO.md`](operations/DEMO.md)).

### Vínculos financieros

Cuatro relaciones, cada una con **una única referencia** en un solo documento (el otro extremo la
resuelve leyendo ese campo; `functions/shared/financial-links/`):

| Relación                    | Referencia                        | Cardinalidad |
| --------------------------- | --------------------------------- | ------------ |
| Asset · Investment income   | `modelIncome.portfolioAssetId`    | 1:N          |
| Real estate · Rental        | `modelIncome.propertyAssetId`     | 1:N          |
| Real estate · Mortgage      | `modelAssets.mortgageLiabilityId` | 1:1          |
| Mortgage · Mortgage payment | `modelExpenses.liabilityId`       | 1:1          |

Cualquier renta de `investments` (dividendos, intereses, cupones, distribuciones, otras) puede
vincularse al activo que la paga: un activo `investment` o, solo los intereses, una cuenta `cash`
(`canLinkInvestmentIncome`). El campo conserva el nombre de cuando solo lo usaban los dividendos. Un
activo puede pagar varias rentas, pero un dividendo sincronizado es el único dividendo de su portfolio:
la hoja aporta el total y otro dividendo lo duplicaría (`dividendSyncConflict`). Solo los dividendos se
sincronizan. `disposablePercentage` (la parte no reinvertida) se conserva en todas las rentas de
`investments`; en el resto de Income es siempre 100.

La automatización del importe es una decisión aparte: `portfolioIncomeSync` (Income) y
`mortgagePaymentSync` (Expense). Todo ítem vinculado guarda el flag explícito (`false` por defecto) y
solo `true` pide automatización. Cualquier subcategoría de `real_estate` puede vincular una hipoteca.

Las dos relaciones de hipoteca se aplican a todos los préstamos con los mismos campos. La pareja
válida la declara la categoría de la Liability:

| Liability                                                                                       | Activo financiado          | Gasto de la cuota                |
| ----------------------------------------------------------------------------------------------- | -------------------------- | -------------------------------- |
| `mortgage`                                                                                      | `real_estate`              | `housing/mortgage_rent`          |
| `car_loan`                                                                                      | `vehicle_valuable/vehicle` | `transportation/vehicle_payment` |
| `personal_loan`                                                                                 | —                          | `debt/personal_loan`             |
| `student_loan`                                                                                  | —                          | `debt/student_loan`              |
| `other_debt`                                                                                    | —                          | `debt/other_debt`                |
| Vincular, consultar y desvincular no cambian importes, distribución ni ownership.               |
| Eliminar un extremo limpia la referencia (y apaga el sync) sin borrar el otro ítem. Desconectar |
| Google Sheets conserva la relación, el último importe, la distribución y la reinversión, y fija |
| `portfolioIncomeSync: false`.                                                                   |

En UI, las relaciones se editan en el borrador del formulario (Settings > Linked items) y se persisten
con el ítem. El toggle «Sync dividend income» pertenece a Income: se ofrece solo con un portfolio con
Sheet activo y Pro, pide confirmación porque reemplaza el importe anual, y desactivarlo conserva
relación y último importe. Igual el de «Sync mortgage payment», que pertenece a Expense; la Liability
solo muestra su estado. Con Pro caducado la configuración se conserva y la automatización se pausa:
los importes dejan de bloquearse y no se sobrescriben.

Desvincular apaga siempre la automatización (`false` explícito) y conserva importe y distribución;
activar el sync de dividendos toma el importe anual del propio portfolio en el backend.

Las mutaciones pasan por `mutateFinancialModel`; el cliente no escribe directamente estas
colecciones. El servicio valida schema, membership, ownership, relaciones y capacidades Pro.

En Expenses, `entryMode: simple | detailed` es obligatorio. `necessity: essential | lifestyle` se
garantiza al crear o editar; `null` solo persiste en gastos históricos no editados. `archived` e `isUnclassified` son
opcionales y solo admiten `true`; un Unclassified añade `unclassifiedLevel: category | subcategory`
para distinguir su alcance. El Unclassified de una categoría vive en la subcategoría
`${categoryId}_unclassified` (`unclassifiedSubcategoryId`, también para Other, que conserva además su
subcategoría ordinaria `other`); el total simple de una categoría usa ese mismo ID sin flag ni ítem
adicional. Un ítem detallado dentro de esa subcategoría es siempre el residual de categoría
(`isUnclassified: true`, `unclassifiedLevel: category`); un total simple es el único ítem activo
de su categoría. `unclassifiedLevel` es obligatorio en todo Unclassified (el de categoría vive en
`${categoryId}_unclassified`, el de subcategoría fuera de ella) y un ítem ordinario nunca lo
incluye. La regla estructural es única (`unclassifiedStructureViolation`) y la comparten
`contractViolations` (`functions/shared/expenses/contract.js`, fixtures y normalización) y la
escritura en Functions, que rechaza —sin corregir— un documento nuevo o editado que la incumpla. Un Unclassified a cero sigue existiendo, se reutiliza al asignarle presupuesto y no
se lista, salvo que lleve `plannedAtZero: true` (subcategoría que el usuario planificó explícitamente a cero); no
admite un segundo ítem en su subcategoría. Un archivado tiene estimación y calendario a cero. Las identidades con
tracking o revisión no pueden eliminarse.

`deleteSubcategory` (`mutateFinancialModel`, solo Expenses) elimina de una categoría todos los ítems con
un `subcategoryId` —activos, archivados y el Unclassified de esa subcategoría—, retira su preferencia
de tracking y actualiza el mes abierto en la misma transacción. No toca el Unclassified de categoría
(otra subcategoría), otras subcategorías ni la configuración de la categoría. Aplica las mismas
validaciones que `deleteCategory`: si un solo ítem tiene tracking o revisión se rechaza el conjunto sin
escrituras parciales, y respeta el acceso a modelos avanzados y el límite de escrituras.

`modelConfig/expenses` es server-owned: onboarding y alta de categorías pasan por
`mutateFinancialModel`. El onboarding crea a cero únicamente las categorías seleccionadas. La
configuración completa de una categoría se confirma mediante `saveExpenseCategoryConfiguration`:
ítems, Unclassified y mes abierto se escriben en la misma transacción. Breakdown conserva el ID
origen como Unclassified (con su `subcategoryId`, registros, decisiones y activación de tracking); el request contiene el estado esperado de los ítems y de su configuración, sin
persistir versiones de preview. Continuar el desglose del Unclassified de categoría usa
`breakdownExpense` con solo los ítems nuevos (nunca dentro de Unclassified), en una única
transacción; un Unclassified de
subcategoría continúa con `subcategoryBreakdowns` y permanece en su subcategoría. Archive pone estimación y doce meses a cero; Restore elimina
`archived` manteniendo cero. No se añaden periodos de actividad ni copias del importe anterior.

## Ownership

El ownership puede representar el conjunto o shares por miembro. Una asignación compartida debe:

- referenciar exclusivamente `memberIds` actuales;
- contener shares válidos;
- sumar exactamente el 100 % según las utilidades canónicas;
- conservarse en documentos fuente y proyecciones derivadas.

Al retirar un miembro (expulsión, salida o eliminación de cuenta; `removeWorkspaceMember`), todo su
ownership en el modelo vigente pasa al owner: ítems de los cuatro módulos (incluidas las estimaciones simples) y registros del Tracker del mes abierto. Los porcentajes de los demás miembros y
todos los importes se conservan, y el mes abierto se reconstruye con la proyección canónica en la
misma transacción que la membership. Los meses cerrados y el resto de meses del Tracker conservan el
UID original. El motor financiero no conoce a los antiguos miembros.

## Tracking y reconciliación

`modelConfig/expenseTracking` conserva `schemaVersion: 2`, `enabledSubcategories` y auditoría.
Es server-owned: `configureExpenseTracking` dentro de `mutateFinancialModel` modifica una selección
de forma aditiva/transaccional, sin reemplazar preferencias concurrentes. Solo modifica
preferencias: activar exige un ítem elegible ya existente en Planning (total simple, detallado o
Unclassified, aunque su presupuesto sea cero) y nunca crea ítems, categorías ni desgloses; desactivar
siempre es posible. `breakdownExpense` no toca preferencias y rechaza, sin escrituras, un origen con decisión `tracked` o
`combined` en el mes abierto (ver `DECISIONS.md`). No se persiste elegibilidad por ítem.

`workspaces/{id}/expenseTracking/{YYYY-MM}` usa exclusivamente `schemaVersion: 2`, `entries`,
`reconciliation` y auditoría. Cada registro conserva `id`, `itemId`, importe, fecha, notas y ownership.
El periodo procede del ID; los totales y la jerarquía se derivan, no se persisten.

`reconciliation[itemId]` contiene únicamente `{ decision: model | tracked | combined }`: la
selección persistente del origen del gasto efectivo de ese ítem y mes. No existen campos ni estados
de revisión (`status`, `reviewedAt`, `reviewedBy`). Ausencia de decisión aplica el modelo. Añadir,
editar o eliminar registros conserva la decisión y recalcula el importe; eliminar la última entrada
con `tracked` aplica cero. La ausencia de registros (`actual: null`) se distingue del cero explícito
(`actual: 0`), que solo surge de seleccionar `tracked`. El documento mensual completo queda así:

```text
{ schemaVersion: 2, entries: [{ id, itemId, amount, date, notes, ownership }],
  reconciliation: { [itemId]: { decision } }, updatedAt, updatedBy }
```

El request `setReconciliation` requiere `expected`, construido por `expenseReviewState` con los
inputs del snapshot, registros, decisiones y elegibilidad del periodo. No incluye resultados
derivados ni se persiste. El backend rechaza `stale-review-preview` si no coincide con lo leído en
la transacción. `confirmedZeroItemIds` acredita la confirmación explícita de cada decisión tracked
sin entradas en ese request; tampoco se persiste. No cambia el esquema v2 ni los contratos de
`financialYears`. Las acciones agrupadas envían un único mapa de decisiones por ítem.

Solo `mutateExpenseTracking` escribe el documento mensual y su mes de `financialYears` en una misma
transacción. Rules rechaza toda escritura directa. El backend verifica onboarding, membership,
ownership, importes, fechas y referencias, y rechaza cualquier operación sobre meses futuros
(Europe/Madrid). Crear un registro exige un ítem del modelo elegible, con seguimiento activo y
presente en el snapshot del mes. Editar, eliminar y seleccionar el origen solo exigen que el ítem
exista en el snapshot de `financialYears` del mes, aunque ya no exista en el modelo vigente; nunca
se crean ítems históricos. Delete y Tracker leen los mismos ítems dentro de sus transacciones,
evitando referencias huérfanas concurrentes. El demo permanece read-only.

## `financialYears/{YYYY}`

Historial de solo lectura para clientes (meses registrados y mes abierto), actualmente `schemaVersion: 2`:

- estado anual y metadatos;
- hasta doce meses: los registrados y el abierto, nunca meses futuros;
- secciones de assets, liabilities, income y expenses;
- desgloses por categoría, ítem y miembro;
- estados de posición observada/cerrada;
- `moduleStatus` por mes: `{ assets, liabilities, income, expenses }` con `not-configured`,
  `not-applicable`, `empty` o `ready` (`functions/shared/core/module-status.js`); `null` solo en meses
  anteriores a este contrato cuyo estado no se conoce. Una sección cuyos ítems siguen todos con
  `valuePending` se registra como `empty`;
- para portfolios, fuente, instante real de observación (`valuationObservedAt`, con fallback
  compatible a `lastCheckedAt`) y estado vigente/desactualizado de la valoración usada en el cierre.

Cada ítem del snapshot registra, además de sus importes, los hechos del modelo que no pueden
reconstruirse después. Un mes se interpreta solo con lo que registra, nunca con el modelo vigente:

| Sección     | Ítems                   | Campos                                    |
| ----------- | ----------------------- | ----------------------------------------- |
| las cuatro  | todos                   | `ownership` (`{ mode, shares }` o `null`) |
| assets      | `real_estate`           | `mortgageLiabilityId` (o `null`)          |
| liabilities | `mortgage`              | `originalPrincipal` (o `null`)            |
| income      | `rental`                | `propertyAssetId` (o `null`)              |
| income      | dividendos              | `portfolioAssetId`, `portfolioIncomeSync` |
| income      | otras rentas            | los mismos, si el documento ya los lleva  |
| expenses    | cuota (`mortgage_rent`) | `liabilityId`, `mortgagePaymentSync`      |

Los préstamos que no son hipoteca registran `originalPrincipal` cuando tienen modelo, y el vehículo y
sus cuotas, y las rentas de inversión que no son dividendos, registran su referencia cuando el
documento ya lleva el campo. Su ausencia en un mes es válida.

`ownership` en un ítem de Expenses es el del gasto presupuestado; cada registro del Tracker conserva
el suyo. `null` significa desconocido (meses migrados) o sin asignación. Cambiar un vínculo, borrar
un extremo, reclasificar o desconectar un portfolio actualiza estos campos en el mes abierto dentro
de la misma transacción. Cambiar la subcategoría de un activo detallado (dentro de su categoría)
conserva su ID y solo afecta al mes abierto.

El mes abierto se crea bajo demanda (workspace nuevo, año nuevo, fallo del schedule o primera
mutación/registro del Tracker) completo desde el modelo, y se actualiza al cambiar las fuentes. Las
escrituras ordinarias solo tocan el mes del calendario; ningún otro mes se reescribe ni se crea hacia
el futuro. Un mes ya cerrado no se reescribe aunque el reloj aún lo considere actual. Años y meses
cerrados preservan historia. No debe mantenerse otra colección paralela de posiciones históricas.

Estados de mes: `closed` (registro cerrado), `current` (mes abierto) y `projected` (solo en memoria:
`composeCurrentYear` marca así las estimaciones del plan; nunca se persiste). Un mes sin
`positionStatus` nunca se observó: ni es histórico ni cuenta en los flujos de Progress. Las series de
patrimonio usan solo `closed`/`current`; los flujos anuales usan `closed`, `current` y `projected`; un
año con menos de doce meses así es **incompleto** y Progress lo señala. `composeCurrentYear` añade
`flowBasis` (el plan anual completo del modelo): el año actual incompleto usa esa base estimada
(`estimatedFromModel`); un año pasado incompleto no tiene base anual y sus totales y ratios derivados
no se muestran. El mes abierto tomado del modelo sin registro (`positionSource: 'model'`) no cuenta
en `recordedMonths`. `projectionState` ya no se
escribe ni se lee: se descarta en la siguiente escritura del año.

La corrección histórica explícita (`correctFinancialHistoryValue`, transacción) solo sustituye
`months.{MM}.{sección}` de un mes `closed` anterior al calendario: cambia el importe de un ítem
existente (`total`, o `estimated`/`effective` en un gasto no reconciliado), reparte `memberValues`
según el `ownership` registrado en el ítem de ese mes o, si es `null`, según la proporción de sus
valores por miembro (nunca el ownership vigente), recalcula los agregados de su subcategoría y retira `valuation` (procedencia externa que
ya no describe el valor). No cambia `positionStatus`, `positionClosure` ni `positionClosedAt`; la
traza es el `updatedAt` del año. Un ítem con entradas o decisión `tracked`/`combined` en el
Tracker del mes se rechaza. Si el ítem se registró en cero con varios miembros y sin ownership, el reparto no puede
inferirse y se rechaza.

El mes abierto lleva `positionStatus: 'current'` y `positionAsOf` (fecha de la última aplicación del
modelo a las posiciones; una actualización solo de Income o Expenses no la mueve). El rollover mensual (`rolloverFinancialMonth`, transacción única) solo marca como `closed`
los meses existentes con `positionStatus: 'current'` anteriores al mes del calendario, añadiendo
`positionClosure` (`scheduled` si se cierra el día 1 del mes siguiente, `recovery` si es tardío) y
`positionClosedAt`; sus valores y las reconciliaciones del Tracker se conservan, con una única
excepción: un cierre `scheduled` mueve a `positionAsOf` = último día del mes el valor de los ítems
que un modelo activo controla (hipotecas y inmuebles versionados, `applyClosingValuations`), solo si el
documento fuente no se escribió desde el fin de mes (`updatedAt` anterior a las 00:00 de Madrid del
día siguiente), la entitlement Pro no cambió desde entonces (`entitlement.updatedAt`) y el modelo
vigente reproduce el valor registrado en algún día entre el inicio del mes y `positionAsOf` (activos y
pasivos pueden haberse refrescado en días distintos); si no, se conserva el valor registrado. Las
mutaciones usan una única fecha financiera por transacción (también en reintentos que cruzan la
medianoche) para el mes destino y las posiciones. Ownership, estructura, flujos, valores manuales, congelados, de portfolio y
modelos pausados no cambian, y un cierre `recovery` nunca recalcula. Un mes
ausente no se fabrica; un mes sin `positionStatus` (proyección antigua nunca observada) no se
convierte en histórico cerrado; un año anterior sin meses `current` pasa a `status: 'closed'`. El mes
actual solo se crea desde el modelo si falta, de modo que un mes abierto antes del schedule se
respeta. No se persiste el valor de inmuebles e hipotecas calculable desde sus parámetros y una fecha:
se deriva en memoria con el motor compartido (`calculatePositionsAt`); el documento fuente conserva el
último valor manual o congelado, que los mutadores y `setValueSource` escriben en cada transición.

En Expenses se mantienen `estimated`, `actual`, `effective` y sus mapas por miembro, con `source`
exclusivamente por ítem. Los agregados usan `effective`; history deriva coverage desde fuentes por
ítem. Toda mutación conserva los meses anteriores al corriente por referencia, independientemente de
`positionStatus`. Las correcciones de Tracker recalculan solo los ítems
afectados (`affectedItemIds`) con el estimado de su snapshot, preservan intactos los demás ítems,
assets, liabilities, income, metadatos de posición y otros meses, y recomputan los agregados de
subcategoría desde el conjunto completo de ítems resultantes.

La ausencia de un ítem en el snapshot se distingue de una estimación numérica a cero. La respuesta
del callable de Tracker transporta `date` como ISO UTC; el cliente lo hidrata a
Timestamp. Firestore sigue guardando Timestamp y no requiere una segunda lectura después de
confirmar una mutación.

## `achievements/{milestoneId}`

Estado personal de milestones para el workspace: pendiente o conseguido, fechas y evidencia
derivada. El ID procede de las definiciones canónicas. El cliente calcula diffs y escribe por batch;
un valor que deja de cumplir puede retirar el documento.

`status` es obligatorio (`pending` o `achieved`) y no se infiere: un documento sin estado no cuenta
como conseguido. Rules acepta únicamente IDs canónicos, familias, estados y campos de evidencia
conocidos. Los
documentos de `modelConfig` también restringen IDs, versiones, envelopes y categorías conocidas;
los elementos financieros fuente y las configuraciones `expenses`/`assets`/`liabilities`/`income`
continúan mutándose mediante callable.

## Modelos avanzados

- `detail.cash`: versión de schema y rentabilidad anual; no reemplaza el saldo observado.
- `detail.realEstate`: `schemaVersion: 2` es el único contrato (precio y fecha de compra y apreciación
  anual); deriva valoración y equity. Versiones distintas se rechazan al escribir.
- `detail.mortgage`: modelo de préstamo (principal, tipo, plazo, fecha, cuota y `balanceAnchor`) de
  cualquier categoría con `loan` en la taxonomía de Liabilities, no solo `mortgage`. Las categorías sin
  `loan` (tarjeta) no admiten `detail`.
- portfolio de inversión: configuración Google Sheets, summary, cache v5, holdings, dividendos,
  aportaciones (`deposits`: `deposit`/`withdrawal` con `amountBase` firmado; los ids `deposit-n` son
  de fila importada, no identifican operaciones), warnings y tiempos de refresco. Un historial que
  no se pudo leer conserva el último válido del mismo documento (`spreadsheetId`); una hoja vacía lo
  vacía; conectar otro documento no reutiliza datos del anterior.

Los modelos avanzados requieren Pro para mutar o reanudarse. Un modelo existente no concede
derechos y no se borra al expirar Pro. La operación limitada de cambio a manual está autorizada en
Free: materializa el valor efectivo, cambia `valueSource` y conserva íntegros `detail`, cache,
conexiones y relaciones. Los metadatos existentes de fecha, cache y `balanceAnchor` bastan para este
contrato; no se persisten campos redundantes de pausa ni una segunda copia del valor.

## Borrado y compatibilidad

El borrado de workspace y cuenta usa Functions para eliminar relaciones y subcolecciones de forma
controlada. `deletionPendingAt` impide nuevas escrituras mientras se completa el proceso.

Antes de cambiar un campo persistido:

1. localiza lectores, escritores, normalizadores, Rules y tests;
2. define la migración de los datos existentes; no añadas lectores duales ni fallbacks (MVP);
3. una migración no toca `updatedAt` de los documentos `model*`: el cierre mensual lo interpreta;
4. no reutilices un ID con un significado financiero diferente;
5. valida documentos fuente y `financialYears`.
