# Motor financiero

## Contrato general

La lógica portable vive principalmente en `functions/shared/`; `src/domain/financial/` adapta o
compone reglas para la SPA. Las funciones deben ser deterministas, testeables y no depender de Vue,
Firebase ni estado remoto. `functions/shared/README.md` define la dirección de dependencias.

No se debe implementar una segunda fórmula en componentes, stores o Functions. Cuando una métrica
necesite frontend y backend, su implementación canónica pertenece al motor compartido.

## Precisión y scope

`functions/shared/core/money.js` centraliza normalización y redondeo monetario. Tasas y fechas tienen
utilidades propias. No redondees antes de lo requerido por el contrato: algunas métricas conservan
precisión interna y redondean únicamente al presentar.

El scope financiero es `all` o un miembro. `core/ownership.js` distribuye importes según ownership;
los agregados deben usar el mismo scope en numerador y denominador.

## Métricas base

Implementación: `functions/shared/positions/metrics.js` y `overview-metrics.js`. Todo porcentaje de reparto («parte sobre un total») usa `calculateFinancialSharePercent`: un decimal y 0 si el total no es positivo.

```text
net worth = assets - liabilities
savings capacity = available income - Cost of Life
savings rate = savings capacity / available income
Cost of Life ratio = Cost of Life / available income
safety months = cash / (annual Cost of Life / 12)
funded years = Available Wealth / annual Cost of Life
```

Un denominador no positivo devuelve `null` (métrica indefinida, mostrada como "—"), distinto de un
cero real con denominador válido. La disponibilidad de cada indicador según los módulos conocidos
vive en `src/domain/financial/data-availability.js`
([plan](plans/active/progressive-financial-setup.md)). Net worth compara posiciones de la misma fecha.

**Available Wealth** (numerador de Freedom) = Cash + Investments + Rental property + Land + Other
investment real estate, en bruto: no se descuenta ningún pasivo (tampoco hipotecas de inmuebles de
inversión, préstamos ni tarjetas). La vivienda habitual y Business equity quedan fuera. Es patrimonio
bruto monetizable, no patrimonio neto, ni liquidez inmediata, ni valor realizable garantizado: no
modela la venta de activos no líquidos, la cancelación de hipotecas, costes ni impuestos. Las cuotas
de deuda son salidas de caja del Cost of Life, no una deducción del capital, y el cálculo no asume que
el usuario liquide sus pasivos. Una estimación Simple de Real estate se guarda como
`real_estate_other` y cuenta como inmueble de inversión. Sale de un único clasificador de dominio
compartido por el estado, el historial, la proyección y Monte Carlo (ver
[decisión](DECISIONS.md#financial-freedom--available-wealth-bruto)).

## Income

Implementación: `functions/shared/income/calculations.js`.

Modelos soportados:

- salario anual con número de pagas;
- calendario mensual y extras por mes;
- ingreso recurrente mensual, trimestral o anual;
- ingreso único en un mes.

### Distribución temporal (Income y Expenses)

Implementación canónica: `functions/shared/core/payment-schedule.js`. Income y Expenses no tienen
motores propios: eligen el origen del importe anual y delegan el reparto en estas funciones, que
trabajan en céntimos exactos.

- Spread evenly: el resto de céntimos va a los primeros meses; los doce meses suman exactamente el
  anual.
- Mes concreto: todo el importe anual en ese mes.
- Ciclo periódico (mensual, bimestral, trimestral, anual): el mes de inicio es la **referencia del
  ciclo**, no una fecha de alta. Un trimestral con referencia diciembre paga marzo, junio,
  septiembre y diciembre.
- Irregular: doce importes manuales. Se distinguen importe anual esperado, asignado y
  pendiente/exceso (`summarizeAllocation`); un ingreso o gasto manual no se guarda mientras la suma
  no coincida con el anual. Cambiar el anual nunca reescribe los meses manuales.
- Patrón relativo (`scaleMonthlyPattern`): reescala un patrón mensual a un nuevo anual con reparto
  determinista por mayor resto (empate: mes más temprano). Un patrón sin peso devuelve `null`; un
  anual 0 produce meses a 0 pero el patrón persistido sigue intacto.

Income recurrente añade campos opcionales a `calculation` (ver `DATA_MODEL.md`). Sin `distribution`
se conserva el comportamiento anterior (anual repartido en doce meses); `frequency` paga en el ciclo
real (trimestral de 1.200 € = cuatro cobros de 1.200 €).

Salarios (empleo y pensiones/prestaciones) se eligen entre tres métodos que fijan a la vez el
reparto: **Annual net salary** (`annual_salary`, anual repartido en doce meses), **Monthly salary +
extra payments** (`monthly_schedule`: anual = 12 × base + suma de pagas extra, cada paga con su
importe) e **Irregular** (se persiste como `recurring` anual con `distribution: 'irregular'`; mismo
motor y validación que Expenses). `describeAnnualIncomeDistribution` expresa cualquier ingreso
guardado como importe anual + distribución que reproduce exactamente sus doce importes (reparto
uniforme, mes concreto o irregular); los formularios lo usan para abrir modelos históricos sin
alterar ningún importe mensual y sin escribir al abrir. `paymentsPerYear` se conserva pero ya no se
pide (no afecta al calendario). Rental Income se elige entre **Monthly rent** (importe mensual en los meses seleccionados, por
defecto los doce; doce meses = `recurring` mensual, una selección parcial se persiste como
irregular completo con el importe en esos meses y cero en el resto), **Annual rental income**
(`recurring` anual repartido) e **Irregular**. `describeRentalIncome` abre un alquiler existente con
el método que reproduce exactamente sus importes (mensual, anual uniforme o irregular) sin escribir
nada; un irregular guardado con un único importe repetido se reabre como Monthly rent (mismos
importes). Los dividendos parten siempre de un anual (Manual o Linked
portfolio) con su Payment distribution; reinvertido + disponible = anual.

`disposableIncomePercent` (editable en cualquier renta de `investments`) indica la parte disponible para
el hogar; la diferencia es ingreso reinvertido. Available income, no income bruto, alimenta savings
capacity.

## Expenses y Cost of Life

Implementación: `functions/shared/expenses/calculations.js`.

Frecuencias persistidas: mensual, bimestral, trimestral, anual e irregular. En la interfaz `irregular`
ya no es una frecuencia: es la opción Irregular del Payment distribution de Yearly (se persiste igual
como `estimate.frequency = 'irregular'`; el contrato no cambia). Los modelos recurrentes se expanden
a doce meses con `payment-schedule.js`; los overrides explícitos se conservan al cambiar una estimación cuando ya no coinciden
con el baseline anterior.

Clasificaciones actuales:

- variabilidad: `fixed` o `variable`;
- recurrencia: `recurring` u `occasional`;
- necesidad: `essential` o `lifestyle`. Los gastos nuevos o editados siempre la tienen (default de
  la taxonomía compartida; véase DECISIONS). Solo datos históricos no editados pueden carecer de
  ella: se leen como sin clasificar, fuera de ambos totales, sin reasignarse durante la agregación.

En un modelo completamente clasificado, Essential + Lifestyle = Cost of Life para el mismo periodo y
scope de ownership.

Cost of Life es la suma de los flujos de gasto del periodo y no un campo editable paralelo.
Mandatory/discretionary se presenta mediante las clasificaciones disponibles; no inventes una
equivalencia distinta si el código usa `essential/lifestyle`.

## Posiciones y año financiero

Planning presenta exclusivamente el calendario fuente vigente mediante
`expensePlanningAnnualAmount`, asignando ownership mes a mes antes de sumar. No carga ni presenta
importes registrados, reconciliados o aplicados. Planned, Tracked y Effective se comparan en Expense
Tracker; la evolución financiera pertenece a Progress. El coste anual del modelo vigente puede
diferir intencionadamente del efectivo del ejercicio, que procede de `financialYears` y puede incluir
snapshots anteriores distintos del modelo actual. Esta separación no cambia los selectores usados por
Dashboard, Plan, Progress o milestones.

La regla del residual es única para todo ALIE (`calculateBreakdownVectors`, `functions/shared/core/breakdown.js`):
por periodo, `max(0, original − asignado)`, con doce periodos en flujos y uno en posiciones. Expenses
(`calculateExpenseBreakdown`), Income (`calculateIncomeBreakdown`) y Assets/Liabilities
(`calculatePositionBreakdown`, un valor por posición) solo adaptan sus documentos a vectores. El valor
de una categoría de A/L es siempre la suma de sus ítems: no existe un valor de categoría fuera de ellos,
de modo que una categoría sin ítems vale cero y borrar el último ítem no recupera una estimación
anterior. Borrar el Unclassified de una categoría, o una subcategoría entera (`deleteSubcategory`),
reduce el total de la categoría a la suma de los ítems que permanecen; no se redistribuye. En Income el calendario se obtiene de `calculation`; el residual se guarda como el
`recurring` anual más simple que reproduce ese calendario (reparto uniforme o `irregular` con los
importes exactos), y conserva el `disposablePercentage` del origen y el de los ítems nuevos de un
dividendo.

Breakdown y su preview delegan en `calculateExpenseBreakdown`: para cada mes, el Unclassified resultante es
`max(0, original - nuevos importes)` (`remaining` en el cálculo). El calendario explícito es
autoritativo y no se aproxima.
El importe orientativo (`unclassifiedEstimate`) mantiene la frecuencia original y se deriva de la suma restante
dividida por su multiplicador anual; los redondeos de esa etiqueta no sustituyen el calendario.

Implementación: `functions/shared/positions/annual-projection.js`,
`functions/features/financial-years/` y `financial-years-store.js`.

- Assets y liabilities son posiciones observadas.
- Income y expenses son flujos.
- El plan anual completo se calcula en memoria desde el modelo; `financialYears` solo registra el mes
  abierto (calendario Europe/Madrid) y los meses ya cerrados. Las rutas ordinarias no generan meses
  futuros ni reconstruyen meses pasados (los documentos anteriores a la transición pueden conservar
  meses futuros persistidos, que ninguna lectura utiliza).
- Al cerrar un mes ordinariamente, el valor de las hipotecas e inmuebles gestionados por un modelo
  activo se calcula con el motor compartido a la fecha de fin de mes y sustituye al registrado solo si
  la fuente no cambió tras el fin de mes y el modelo reproduce el valor registrado; no se reconstruye
  historia desde el modelo actual ni se recuperan valores periódicos.
- Progress y Dashboard representan las posiciones del mes en curso con las del modelo vivo
  (`withCurrentPosition`); `financialYears` aporta las posiciones históricas y los flujos efectivos del
  mes abierto, con sus reconciliaciones.
- Actualizar una fuente aplica el modelo vigente únicamente a las secciones afectadas del mes abierto
  (`applyModelToOpenMonth`), conservando registros y decisiones del Tracker.
- Un mes anterior al calendario no se modifica por mutaciones ordinarias aunque siga sin cerrar.
- Una posición mensual cerrada no se sobrescribe.
- Años anteriores se consideran historia cerrada.

Dashboard, Progress, Plan y milestones dependen de esta vista. Un cambio de fuente no está completo
si el documento fuente cambia pero `financialYears` queda incoherente.

### Autoridad de modelos y suspensión Pro

`functions/shared/billing/model-management.js` resuelve una única fuente efectiva para inmueble,
hipoteca y portfolio: sin modelo o con `valueSource: manual` el L2 es manual; con fuente `model` el
estado es activo si el workspace tiene Pro y pausado en caso contrario. Un modelo controlador
debe persistir `valueSource` explícito; un valor ausente o desconocido se rechaza al leer, y solo la
creación aplica el default `model`.

Un modelo determinista pausado limita su fecha de cálculo al vencimiento efectivo o a
`lastProEndedAt`; nunca avanza por una reconstrucción posterior. Al cambiar explícitamente a manual,
ese valor se materializa en `currentValue` o `balance`. Los meses cerrados no se recalculan. Al
recuperar Pro, un modelo que seguía siendo fuente vuelve a calcular solo la posición abierta y
futura; un elemento manual no cambia hasta reanudarse explícitamente.

## Expense Tracker y reconciliación

Implementación: `functions/shared/expenses/reconciliation.js`,
`functions/shared/expenses/tracking.js` y servicios/stores de tracking.

El tracking registra gasto observado por mes y por ítem. Reconciliar selecciona el origen del
importe efectivo de ese ítem y mes sin cambiar la estimación fuente o futura:

| Opción      | Decisión   | Effective                |
| ----------- | ---------- | ------------------------ |
| Use tracked | `tracked`  | registrado               |
| Add both    | `combined` | planificado + registrado |
| Use planned | `model`    | planificado              |

Un breakdown no reasigna registros ni decisiones: el origen sigue siendo el residual con ambos, por lo
que `breakdown-gate.js` bloquea el breakdown de un origen `tracked`/`combined` en el mes abierto.

Una única función `reconcileExpenseItems` calcula importes y ownership tanto en build como en
`applyTrackingMonth`. Sin decisión se aplica modelo; `tracked` sin entradas aplica cero explícito,
mientras que la ausencia de registros con otra decisión mantiene `actual: null`. La decisión no es
una aprobación: corregir registros la conserva y recalcula el importe, incluso al borrar la última
entrada. El callable escribe fuente y proyección atómicamente y recalcula solo los ítems afectados
por la operación, usando el estimado del snapshot del mes, no el modelo vigente. Los demás ítems
conservan sus valores consolidados; los agregados se recomputan desde todos los ítems del mes.

El resumen de registro diario compara el estimado del snapshot con los registros del mismo conjunto:
ítems activos monitorizados más ítems con observaciones en ese periodo, incluso desactivados o
archivados. Incluye totales simples y Unclassified con el criterio compartido `isExpenseTrackingEligible`, también a cero. Aplica el scope por miembro a cada
lado mediante sus distribuciones respectivas. Una observación sin ítem en el snapshot marca la
cobertura como incompleta; una estimación presente con valor cero sigue siendo un cero numérico.
Este resumen no modifica effective, el modelo ni las decisiones de Review.

Review selecciona ítems elegibles monitorizados, con registros o con decisiones existentes; compara
Estimated/Recorded/Applied del mismo conjunto, periodo y scope. Usa el snapshot, no el estado actual
del modelo. Ausencia de registros no es cero confirmado. El adaptador
`functions/shared/expenses/review.js` llama siempre a `reconcileExpenseItems` para los resultados
guardados, opciones y drafts. La diferencia respecto al aplicado anterior es distinta de la
diferencia respecto al estimado; la cobertura incompleta se deriva de observaciones sin snapshot.
El preview identifica aparte el total aplicado de todo el mes. La variación anual es exclusivamente
la variación de ese mes, no se multiplica por doce ni altera meses futuros. La validación esperada
de inputs dentro de la transacción evita confirmar importes calculados sobre una vista obsoleta.

Los meses cerrados de Expenses e Income se conservan como snapshot y no se reconstruyen. Solo una
corrección histórica explícita (`correctFinancialHistoryValue`) o una corrección de Tracker de ese mes,
que usa el estimado registrado en el snapshot, los modifica. La frontera del mes abierto se calcula en
servidor con Europe/Madrid.

Preserva por separado:

- estimación del modelo;
- importes registrados;
- estado de reconciliación;
- plan anual resultante (calculado en memoria).

## Cash

Implementación: `functions/shared/assets/cash.js` y adaptadores de la UI.

El modelo Cash guarda una rentabilidad anual opcional para proyecciones. `currentValue` continúa
siendo una posición observada: la proyección nunca debe escribir de vuelta rendimientos hipotéticos
como saldo real.

## Inmueble y equity

Implementación: `functions/shared/assets/real-estate.js` y `real-estate-projection.js`.

La valoración usa precio/fecha de compra y apreciación anual (`schemaVersion: 2`, único contrato
operativo; la simulación rechaza otras versiones con un warning). La apreciación anual se compone mes
a mes: `precio × (1 + tasa) ^ (meses completos desde la compra / 12)`
(`calculateRealEstateValuation`). El valor cambia en cada mes completado, sin escalones por
aniversario, y coincide con el crecimiento mensual `(1 + tasa) ^ (1/12)` del recorrido de
Your Strategy a la misma tasa. Equity es
valor efectivo del inmueble menos principal hipotecario relacionado. Evita restar dos veces una
hipoteca: ya forma parte de liabilities para net worth.

## Préstamos

Hipoteca, préstamo de coche, personal, de estudios y otras deudas comparten un único modelo
(`detail.mortgage`, nombre histórico de la clave persistida), su validación, motor, cierre de mes,
página de detalle y gestión modelo/manual. Lo que varía por categoría se declara en
`functions/shared/liabilities/categories.js` (`loan`): qué gasto puede ser su cuota y qué activo puede
financiar. La deuda de tarjeta es revolving: saldo manual, sin modelo ni links. Donde esta
documentación dice «hipoteca» hablando del modelo, el saldo gestionado o la cuota, aplica a todos los
préstamos; el equity inmobiliario sigue siendo específico de hipotecas vinculadas a inmuebles.

Implementación: `functions/shared/liabilities/mortgage.js` y
`src/domain/financial/mortgage-liability-adapter.js`.

El modelo usa amortización francesa con principal, tipo, plazo, fecha y cuota. La tabla separa
interés y principal; el saldo no puede ser negativo. Una hipoteca puede vincularse a un inmueble y a
un gasto, pero balance de deuda, pago y Cost of Life representan conceptos distintos.

La cuota contractual se redondea a céntimos, así que tras el último pago puede quedar un residuo de
céntimos. El último pago contractual (número ≥ `termMonths`) liquida ese residuo si no supera una cuota
regular; un déficit mayor es deuda real y no se perdona. Lo aplican el saldo desde ancla (y por tanto
`isMortgagePaymentDueInCalendarMonth` y el cierre de mes), las tablas de amortización con
`termMonths` y `debtInstallment` (`remainingPayments`, de `remainingContractualPayments`). Sin plazo
no hay último pago y el residuo se amortiza en un pago adicional.

Los tests canónicos viven en `mortgage-amortization.test.js`, `shared-mortgage-semantics.test.js`,
`mortgage-domain.test.js` y tests de servicios financieros.

Vínculo y automatización son capas distintas (`functions/shared/financial-links/`): relación
(`liabilityId`), sync configurado (`mortgagePaymentSync === true`) y automatización efectiva
(modelo v2 con `valueSource: 'model'` **y** entitlement activo, `mortgageAutomationEffective`). Solo
la automatización efectiva reescribe el importe de la cuota o aplica el calendario de pagos
(`effectiveExpenseMonth`); un gasto vinculado de forma manual conserva sus importes y su distribución
aunque la hipoteca tenga modelo, y una automatización pausada por pérdida de Pro no sobrescribe nada.
Available Wealth no resta ninguna hipoteca, así que el vínculo `mortgageLiabilityId` ya no
interviene en Freedom. `availableWealthAt` (`functions/shared/positions/available-wealth.js`) lee clasificación y valor del propio mes: el histórico
usa lo registrado en cada mes y Your Strategy, el plan en memoria del modelo vigente.

La página de detalle de un préstamo trabaja con el saldo efectivo (`withEffectiveLiability`), no con
el persistido: el formulario, las proyecciones y el `balanceAnchor` que guarda una edición parten del
mismo valor que muestran las demás pantallas.

Con fuente pausada, el saldo se calcula como máximo a la fecha de corte y el gasto vinculado conserva
su último importe recurrente persistido. Con fuente manual, el saldo y gasto son editables sin
eliminar sus relaciones. Reanudar desde el último saldo crea un `balanceAnchor` tras validar las
invariantes; reanudar el modelo original conserva el anclaje anterior.

## Portfolio y dividendos

Implementación: `functions/features/investment-portfolios/`,
`functions/shared/assets/securities.js` y `src/domain/financial/investment-portfolio.js`.

Un dividendo vinculado recibe de la hoja únicamente el importe anual. Su distribución temporal
(spread, mes concreto o patrón irregular `monthlyWeights`) pertenece al ingreso: cada sincronización
reescribe `amount` con `linkedDividendCalculation` y conserva el resto, de modo que el patrón
sobrevive a cambios de importe, incluido un cero temporal. Sin distribución explícita se reparte
uniformemente (nunca en enero). Una distribución mensual importada en el futuro sustituiría solo el
origen de la distribución, no el del importe anual.

La Function consulta cuatro hojas por GViz/CSV: Portfolio (cabecera en la fila 1), Summary,
Dividends (`A1:F`) y Deposits (`A1:C`, cabecera en la fila 1; `deposit` positivo, `withdrawal`
negativo, un signo incoherente se avisa y no se corrige). `CompanyData` y `Transactions` son internas
del template y el FIFO se calcula en la hoja. GViz infiere un tipo por columna y descarta el texto
de una columna numérica, por eso Summary se lee con `headers=0` más una consulta de texto
`A1:B5` para moneda y nombre. Summary se reconoce por etiqueta
(columna A) y aporta `baseCurrency`, `portfolioName` (descriptivo, no renombra el asset),
`netContributions` (depósitos menos retiradas, puede ser negativo), `totalPortfolioValue`,
`totalDividendsReceived` (estimación anual bruta, no cobros históricos), `averageTaxPercent`
(0–100, `20%` se guarda como `20`) y `annualDividendIncome` (estimación anual neta). Solo el valor
y el dividendo neto se sincronizan con el asset y el ingreso; `netContributions` no se vincula a
Income, Expenses, Savings ni Assets. El cache v5 contiene holdings,
dividendos, aportaciones, summary, warnings y tiempos numéricos de refresco. `valuationObservedAt` solo avanza
cuando Summary aporta una valoración válida; `lastCheckedAt` también registra comprobaciones
parciales. Los números ambiguos se leen así: `0,125` es 0,125 (un cero inicial no admite
agrupación), `(12,50)` es negativo y `1.234` sigue siendo 1234; con un único separador y tres
decimales distintos de cero inicial la hoja debe formatear con otra precisión. La valoración sincronizada puede actualizar la posición; los dividendos históricos
alimentan sus métricas sin convertirse en una segunda posición de activo.

Una sincronización exige Pro y autoridad `model` antes de la lectura externa y vuelve a comprobar
workspace, URL, versión y fuente dentro de la transacción de persistencia. Una respuesta que llega
después de vencer Pro o de pasar a manual se descarta. Reanudar un portfolio manual solo cambia la
fuente tras una primera sincronización completa; valoración y dividendos vinculados permanecen
manuales si falla.

Cada sincronización persistida tiene un `operationId`. La reconstrucción y los metadatos de error o
éxito solo pueden modificar la misma operación; cambios concurrentes en el portfolio o sus ingresos
de dividendos invalidan la respuesta externa. El cierre mensual cierra primero el mes anterior con sus valores persistidos y después intenta
refrescar Google Sheets sobre el mes nuevo; un fallo externo no bloquea el rollover y la posición
guarda su fuente, fecha real de observación y estado `stale`. `positionAsOf` no sustituye esa
procedencia. Inmuebles e hipotecas se calculan en memoria desde sus parámetros con
`calculatePositionsAt` (activo, pausado con corte de Pro, manual conserva el valor persistido).

## What If

Implementación: `functions/shared/plan/what-if.js`.

What If aplica reducción de gasto discrecional y ahorro mensual adicional a un contexto financiero
existente. Devuelve comparaciones de Cost of Life, savings capacity e inversión para horizontes
soportados. Persiste inputs en `modelConfig/whatIf`; los resultados se recalculan. En la cobertura de Safety, un
ahorro mensual negativo reduce Cash cada mes, sin bajar de cero.

**Custom (selección de gastos).** Además de los presets 0/10/25/50 %, Custom permite marcar gastos
discrecionales (`necessity: lifestyle`) del modelo vigente. `listDiscretionaryExpenses`
(`functions/shared/plan/discretionary-expenses.js`) lee el `financialYear` con la misma iteración que
`financialYearExpenseNecessityValue`: cada gasto es un ítem del modelo (total simple, subcategoría sin
ítems o ítem detallado), sin solapes, con el ámbito de miembro activo y excluyendo Essential,
Unclassified e importes cero. Su importe mensual es el anual del año dividido entre 12, de modo que la
selección completa coincide con Discretionary spending. `modelConfig/whatIf` guarda los **ids**
(`discretionaryExpenseIds`), nunca el importe: el ahorro se deriva de los importes vigentes, los gastos
eliminados o reclasificados dejan de contar y la selección alimenta la entrada
`extraMonthlySavings` del motor sin cambiar sus fórmulas. Con una selección guardada manda sobre
cualquier porcentaje o importe directo anteriores (compatibilidad con documentos antiguos); elegir un
preset la vacía. Es solo simulación: no escribe en Expenses, Tracker ni el modelo.

Es una capacidad Free. No añadas una comprobación Pro a su cálculo o persistencia.

## Your Strategy

Proyección mensual de ingresos, gastos, ahorro, activos y deudas (D-019). Es el único motor de Your Strategy,
Plan, Home, Monte Carlo y la acumulación de Retirement. Ejemplos de referencia y migración de escenarios en
[`plans/completed/dynamic-strategy-contract.md`](plans/completed/dynamic-strategy-contract.md).

| Responsabilidad                                    | Módulo                                                    |
| -------------------------------------------------- | --------------------------------------------------------- |
| Recurrencia mensual y proyección                   | `functions/shared/plan/strategy-engine.js`                |
| Hipótesis por clase y su origen                    | `functions/shared/plan/strategy-assumptions.js`           |
| Orden, cuotas y pago extra de las deudas           | `functions/shared/plan/debt-payoff-plan.js`               |
| Posición inicial e inmuebles con modelo            | `functions/shared/plan/strategy-simulation.js`            |
| Lectura del Financial Model, con ownership y scope | `src/domain/financial/strategy-opening.js`                |
| Cifras de las pantallas y comparación de deudas    | `src/domain/financial/strategy-view.js`, `debt-payoff.js` |

**Flujo de cada mes.** Los importes son nominales y todo lo que depende de un saldo usa el de apertura:

```text
Total Net Income = ordinario + rentas sin vincular + rentas netas de cada clase y de Cash
Available Income = Total Net Income − Direct Reinvestment
Savings Capacity = Available Income − Living Expenses − Debt Payments
```

- El ingreso ordinario (alquileres incluidos) crece con `ordinaryIncomeGrowthPercent` (por defecto, la
  inflación); Living Expenses, con la inflación. El primer mes usa los importes actuales, así que coincide con
  la capacidad de ahorro de Home, salvo que una deuda empiece o termine dentro del año (ver Deudas).
- Las cuotas de deuda son nominales. Living Expenses es el Cost of Life menos las cuotas con gasto vinculado;
  una cuota sin gasto vinculado sigue dentro de Living Expenses, no se libera nunca y se avisa.
- Living Expenses parte del gasto anual sin los gastos vinculados a deudas con calendario, dividido entre 12. La cuota
  se proyecta por su importe mensual, `min(mes más alto, max(anual / 12, cuota contractual))`, y no por la media del
  año: seis cuotas de 1.000 € son 1.000 € al mes durante seis meses, no 500 €. Lo que supere la cuota contractual
  sigue en Living Expenses. El gasto vinculado a una deuda ya sin saldo no se proyecta. Home y Expenses no cambian.
- La renta de una clase es `saldo de apertura · yield neto / 12`, y crece con su activo. Las rentas de inversión
  sin activo vinculado, o vinculadas a un activo sin saldo en el scope, son constantes y se avisan.
- `Savings Capacity` se reparte entre Cash, inversión y deuda según el escenario. No se redondea entre meses.
- Las aportaciones y las rentas reinvertidas suben el Cost Basis; la apreciación, no.

**Hipótesis por clase.** Cada clase tiene un solo conjunto: apreciación, yield bruto, impuesto y reinversión.
Cada valor es el del usuario; si no, el vinculado al Financial Model; si no, el estimado. El origen (`user`,
`model`, `estimate`) se muestra junto al valor y restaurar es borrar el del usuario.

- **Apreciación:** sugerida `max(0, estimado de la clase − renta antes de impuestos)`. Los estimados salen de
  `investmentTypeDefinitions` y son brutos, así que la renta sin bruto conocido se resta como `neto / (1 − 25 %)`. Ese
  25 % (`DEFAULT_DIVIDEND_TAX_PERCENT`) solo se usa ahí y como valor inicial al configurar el bruto a mano. Cambiar el impuesto no mueve la apreciación. En Real Estate se resta el yield del alquiler vinculado.
- **Yield e impuesto:** `yield neto = bruto conocido · (1 − impuesto) + neto sin bruto conocido`. La renta registrada en
  Income es neta; solo los dividendos de una cartera sincronizada tienen bruto (`splitIncomeByKnownGross`), con el tipo
  de cada cartera ponderado por su dividendo bruto. El resto no se convierte a bruto ni tributa, y si es todo lo que hay
  Settings no muestra bruto ni impuesto (`grossKnown: false`) hasta que el usuario los configura. Un yield bruto del
  usuario sustituye a las dos partes. Con un impuesto o un yield propios, el primer mes deja de coincidir con Home.
- **Reinversión:** la parte no disponible de las rentas vinculadas. Sin rentas vinculadas, 100 %.
- **Cash:** mismo contrato, con apreciación 0. Su yield es la media ponderada de sus cuentas: el interés vinculado
  o, sin él, la rentabilidad del modelo de la cuenta, que es una tasa efectiva anual.
- **Real Estate y Business Equity:** solo apreciación; su renta es ingreso ordinario.
- `Gross Total = apreciación + yield bruto` y `Net Total = apreciación + yield neto` se calculan, nunca se guardan.
  Editar el total neto en Settings → Basic (`netTotalField`) guarda `apreciación = total − yield neto`; en Cash,
  `yield bruto = (total − apreciación) / (1 − impuesto)`. El otro componente se conserva, así que el total cambia si este cambia después.

**Inmuebles de inversión.** Uno con modelo de valoración vale lo que dice su modelo: su valor observado más la
variación mensual (`modeledRealEstateSeries`). El resto de Real Estate y las aportaciones nuevas siguen la
hipótesis de la clase. Con `realEstateValuation: 'scenario'`, todos siguen la hipótesis. La vivienda habitual sigue
su modelo únicamente en Net Worth.

**Viabilidad.** Si Savings Capacity es negativa, el plan deja de ser viable ese mes: la proyección termina en el mes
anterior y nada posterior se muestra. `viability` indica el último mes viable, el primer déficit y su importe. Un
milestone alcanzado antes sigue siendo válido. Plan y Home solo muestran las cifras finales si el plan llega al
horizonte; si no, muestran la fecha y el importe del déficit.

**Deudas.**

- Entran todas las deudas con modelo de amortización y cuota positiva, salvo tarjetas de crédito. Una cuya cuota no
  cubre sus intereses queda fuera (`openDebtTracks`, el mismo criterio en UI y motor).
- La parte del ahorro asignada a deuda es adicional a las cuotas y va a principal: primero el mayor interés, después
  el menor saldo y el id. Lo que sobra al liquidarlas todas se reparte entre Cash e inversión en su proporción
  (todo a Cash si ninguna tiene peso).
- Cada cuota se libera al mes siguiente de liquidar su deuda. Con `freedDebtPayments: 'save'` aumenta el ahorro,
  que sigue la asignación completa. Con `spend` (por defecto) pasa a Living Expenses y crece con la inflación desde
  entonces. Lo que sobra de la última cuota sigue el mismo destino.
- Si la última cuota del contrato pide más que la habitual para liquidar la deuda, la diferencia sale del ahorro del
  mes y después de Cash, como pago a deuda; lo que no alcance sigue pendiente. En la jubilación se suma a los pagos de
  deuda de ese año.
- `calculateStrategyDebtPayoff` compara esa misma proyección con el calendario regular de cada deuda. Si el plan
  deja de ser viable antes de liquidarlas, no hay fecha ni ahorro de intereses.
- `calculateModeledMonthlyLiabilityPayments` suma solo las deudas con saldo positivo.

**Resultados.**

- **Cost of Life de un mes:** Living Expenses y Debt Payments del mes siguiente, ya nominales. Lo usan Freedom,
  Safety y el objetivo de Cash, sin aplicar inflación otra vez. Si no es positivo, Freedom y Safety son `null` («—»).
- **Freedom:** Available Wealth (Cash más inversiones, sin Business Equity) entre Cost of Life anual. Amortizar
  deuda mejora Net Worth, no Available Wealth. El mes 0 coincide con `availableWealthAt`.
- **Net Worth:** lo calcula el motor con sus saldos, más los activos y pasivos que quedan fuera de la recurrencia.
- **Crecimiento:** cada saldo concilia como `final = inicial + ahorro aportado + crecimiento`, y el crecimiento
  incluye las rentas reinvertidas.
- **Desglose anual:** suma de los doce meses de cada línea del flujo.
- **Without new contributions** (`allocateSavings: false`): los mismos flujos y rentabilidades, con las rentas
  reinvertidas y las cuotas habituales, pero sin asignar el ahorro a nada. La diferencia con Your Strategy es el ahorro
  aportado y lo que rinde.

**Incidencias.** `simulation-issues.js` reúne las de Your Strategy y Retirement; no cambian ninguna cifra. Son **error**
las que dejan sin proyección desde un punto (ahorro agotado, Cost of Life por debajo de las cuotas) y **warning** las
que pueden hacerla imprecisa: deudas sin gasto vinculado o sin modelo (salvo tarjetas), rentas sin activo o de un activo
sin valor, alquileres sin inmueble cuando hay inmuebles de inversión, modelos de inmueble no calculables, Cost of Life a
cero, y en Retirement valores iniciales propios, patrimonio cero y yield superior al retorno. No tener cartera
sincronizada no es una incidencia.

Your Strategy requiere Pro y solo persiste configuración. Los meses cerrados y las posiciones observadas no se
leen ni se escriben más allá del último mes observado, que es el punto de partida.

**Limitaciones.** Un ingreso o gasto puntual se repite cada año, porque la proyección parte de importes anuales. Las
aportaciones nuevas a Real Estate no generan alquiler. La parte reinvertida de una renta sin vincular no se suma a
ningún activo. El impuesto es un tipo único por clase.

What If es independiente de Your Strategy y funciona igual sin ninguna estrategia guardada. Usa los
datos reales del Financial Model y los defaults centrales: rentabilidad de Stock Market de
`investmentTypeDefinitions` (no editable), inflación `defaultInflationAnnualPercent`, rentabilidad de
Cash derivada de los modelos Cash reales del workspace y, en Repay Debt, la deuda modelada con mayor
tipo de interés (`highestInterestModeledDebt`). Nunca lee las hipótesis, `investmentMix` ni la inflación de un
escenario. Plan separa ambos cálculos: el
resultado de What If usa esos defaults y la proyección de Your Strategy
(`useDynamicStrategy`) usa todos los parámetros del escenario activo. Strategy parte
siempre del ahorro actual, no del simulado en What If.

El pago extra a deuda de What If y Plan es `extraDebtPayment = max(0, ahorro simulado) − max(0, ahorro actual)`
(`calculateSavingsCapacityScenario`): la reducción de gasto que solo recorta un déficit no amortiza deuda.

### Retirement sustainability

Página propia en Plan. Se guardan las hipótesis ([contrato](DATA_MODEL.md#configuración-y-modelo-fuente)), nunca los resultados, que se recalculan al cargar. Motor canónico en
`functions/shared/plan/retirement-engine.js` (`normalizeRetirementInputs`, `retirementYearSettlement`,
`projectRetirement`, `summarizeRetirement`); la fecha de inicio y los saldos iniciales salen de
`functions/shared/plan/retirement-start.js`; el ensamblado con valores enlazados o manuales está en
`src/domain/financial/retirement-plan.js`, y los ingresos del modelo que continúan en
`src/domain/financial/retirement-reference.js`. La acumulación la proyecta el motor dinámico
(`strategy-engine.js`; [contrato](plans/completed/dynamic-strategy-contract.md)).

- Las tasas se expresan en porcentaje (`4` = 4 %). El año de retiro es un año natural que empieza el
  1 de enero. El año por defecto es el año actual + el horizonte del escenario de Your Strategy
  elegido (15 años en 2026 → 2041), sin depender de los milestones de Freedom; mientras siga enlazado
  cambia con el escenario, un año manual se respeta y el reset vuelve a este criterio. El primer año válido es el año
  financiero actual + 1 (`minimumRetirementYear`): el 1 de enero del actual ya ha pasado. Un año guardado que deja de ser
  válido se conserva y se avisa (`reason: 'yearTooEarly'`), sin proyección hasta que el usuario lo cambie. El mes de la proyección es `(año − añoActual)·12 + (1 − mesActual)`, máximo 600 meses.
- **Carteras:** Investment portfolio = stockMarket, fixedIncome, crypto y other del punto proyectado;
  Cash reserve = cash proyectado, independiente y con retorno propio. Quedan fuera inmuebles de
  inversión, vivienda y negocio (se avisa). Una cartera manual conserva la composición de la proyección.
- **Redistribución inicial** (`functions/shared/plan/retirement-allocation.js`, `redistributeRetirementPortfolio`):
  opcional; por defecto se conserva la composición de Your Strategy. Transforma una sola vez, antes del primer año, el
  valor y el Cost Basis de cada clase que recibe el motor; no hay rebalanceo posterior y Cash, inmuebles y negocio no
  participan. Con `Vᵢ` el valor, `wᵢ` el peso objetivo (suman 100 %; si no, la configuración no es válida) y
  `tᵢ = tasa · max(0, 1 − costBasisᵢ/Vᵢ)`, la cartera después de impuestos es la solución exacta de
  `F = V − Σ max(0, Vᵢ − wᵢ·F)·tᵢ`. Solo se vende el exceso sobre `wᵢ·F`, con la misma regla de venta del motor
  (`investmentSale`: base proporcional, sin impuesto ni compensación por pérdidas); el impuesto lo paga la cartera y las
  compras entran por su importe. Si cada clase está a menos de medio céntimo de su objetivo no hay operaciones.
  Ejemplo: 1.000.000 € en stockMarket con base 600.000 € e impuesto 25 %, objetivo 50/50 → venta 526.315,79 €, impuesto
  52.631,58 €, cartera inicial 947.368,42 €. El impuesto de la transición no forma parte de los resultados anuales.
  El dividendo inicial es el yield neto de cada clase sobre su nuevo valor; una clase nueva usa las hipótesis del
  escenario (yield 0 si no hay renta definida). La plusvalía editable por clase es la previa a la redistribución. Se
  recalcula con el plan, y determinista y Monte Carlo reciben las mismas entradas.
- **Acumulación no viable:** si el ahorro se agota antes de la fecha de retiro no hay punto de partida
  (`reason: 'notViable'`, con año e importe del déficit). Solo se calcula si el usuario fija cartera, cash y
  Cost of Life, que entonces incluye todas las cuotas.
- **Intereses de Cash:** la rentabilidad neta positiva sobre el cash de apertura es ingreso del año
  (`income.cashInterest`) y nunca crecimiento del saldo; si sobra, sigue `surplusDestination`. Una rentabilidad
  negativa es una pérdida patrimonial (`cash.loss`), no un ingreso.
- **Mínimo del Cost of Life manual:** las cuotas con gasto vinculado aún abiertas al jubilarse, anualizadas
  (`minimumAnnualCost`). Depende del año. Un importe inferior no se guarda y, si deja de alcanzarlo, no hay proyección
  (`reason: 'costBelowDebtPayments'`); nunca se corrige.
- **Ingresos que continúan:** alquileres, pensiones registradas (`pensions_benefits` / `pension`) y rentas de
  inversión sin activo vinculado; todas desactivables. Salarios, negocio, prestaciones y otros se detienen. Las
  rentas vinculadas no son una fuente: son el yield de su clase o de Cash.
- **Dinero:** las fuentes de ingreso se declaran en euros de hoy. Alquileres y pensiones llegan a la
  jubilación con el crecimiento de Ordinary Income del escenario y después crecen con la inflación de la
  jubilación (o con ese crecimiento, si el usuario lo fijó); las rentas sin vincular son constantes; las que
  añade el usuario crecen desde hoy con su tasa, por meses hasta la jubilación y por años después. Nunca se aplica inflación adicional. El Cost of Life de la
  proyección es nominal en la jubilación y crece con la inflación de jubilación desde el segundo año.
- **Gastos** (`retirementDebtPayments`): el Cost of Life recurrente excluye las cuotas con gasto
  vinculado, que son pagos nominales, no se indexan y no llevan amortización extra. Con `save` terminan con
  su deuda; con `spend` (por defecto) el importe liberado sigue como gasto y crece con la inflación desde el
  mes siguiente. Una cuota sin gasto vinculado queda dentro del Cost of Life, no termina y se avisa.
- **Liquidación anual:** apertura → dividendos de las participaciones de apertura + intereses del cash de apertura +
  ingresos − gastos →
  financiación (ver «Fiscalidad y política de retirada») → apreciación de capital sobre lo que queda →
  pérdida del cash que queda, si su retorno es negativo → excedente al cash al cierre sin retorno, o reinvertido
  proporcionalmente (`surplusDestination`) → cierre.
- **Fiscalidad y política de retirada:**
  - `necesidad = max(0, gastos − ingresos)` es un importe **neto**. Orden: (a) vender inversiones hasta
    el techo `tasaObjetivo × cartera de apertura` (ventas **brutas**, solo lo necesario); (b) completar
    con el cash; (c) si el cash no basta, vender más inversión por encima del techo; (d) el resto es
    Funding Shortfall. Con tasa 0 % el cash va primero; si los ingresos cubren los gastos no se vende.
    La tasa objetivo (defecto 4 %, rango 0–10 %, paso 0,25) es un límite flexible, no una retirada
    obligatoria. La política (`targetRateWithdrawalCeiling`) solo usa el estado de apertura, nunca
    información futura de mercado, y es sustituible (p. ej. adaptativa en caídas, no implementada).
  - Las ventas se reparten entre clases en proporción a su valor de mercado. Por clase:
    `costBasisVendido = venta bruta · costBasis / valor`; `plusvalía = venta bruta − costBasisVendido`;
    `impuesto = max(0, plusvalía) · tasa`; `neto = venta bruta − impuesto`. Sin compensación entre
    clases. La venta bruta que produce un neto `N` es `N / Σ wᵢ·(1 − tasa·gᵢ)`, con `wᵢ` el peso de la
    clase y `gᵢ = max(0, 1 − costBasisᵢ/valorᵢ)`. Tras vender, valor, Cost Basis y participaciones bajan
    en la misma proporción; el excedente reinvertido sube el Cost Basis; la apreciación no lo cambia.
  - Defaults ilustrativos (`RETIREMENT_ILLUSTRATIVE_DEFAULTS`): impuesto 25 %, tasa objetivo 4 %,
    plusvalía latente por clase (renta variable 40 %, renta fija 5 %, crypto 60 %, otros 30 %). El motor es neutro si falta un dato (sin impuesto, sin techo, base = valor).
    No se grava dividendos ni alquileres (importes netos).
  - **Cost Basis inicial:** no hay datos de coste de adquisición (los holdings traen coste medio en
    moneda local, no FIFO, y no se convierten). Es una estimación: la posición de hoy arrastra una
    plusvalía latente (estimada por clase, ver defaults; una cifra única del usuario la sustituye en todas) y el dinero invertido después entra por su importe
    (`projectedCostBasis`: Cost Basis del motor de acumulación − plusvalía estimada de hoy; el motor suma
    aportaciones y rentas netas reinvertidas, nunca apreciación). El usuario puede
    fijar por clase el Cost Basis o la plusvalía (se sincronizan; admite minusvalías). Una cartera
    manual conserva la proporción de plusvalía de cada clase.
  - **Identidades:** `cartera_cierre = apertura − ventas brutas + apreciación + excedente invertido`;
    `base_cierre = base_apertura − base vendida + excedente invertido`; `ingresosUsados + ventasNetas +
cashUsado + shortfall = gastos`. La tasa efectiva de retirada usa ventas brutas.
  - **Limitaciones fiscales:** tipo único, sin normativa por país, tramos, compensación de pérdidas,
    deducciones ni FIFO por lotes. La redistribución inicial comparte estas limitaciones.
- **Tasas de retirada:** la tasa anual efectiva de un año es `ventas brutas de inversión / cartera de
apertura` (sin dividendos ni cash usado; incluye las ventas por encima de la tasa objetivo) y es
  no aplicable sin cartera de apertura. `summarizeRetirement` expone la inicial
  (`initialEffectiveWithdrawalRate`, primer año), la media aritmética de los años con cartera
  (`averageEffectiveWithdrawalRate`, cuenta como 0 los años sin ventas) y la máxima
  (`maximumEffectiveWithdrawalRate`); `null` si ningún año tiene cartera de apertura.
- **Dividendos:** Total Return (editable) = Net Dividend Yield + Capital Appreciation; el motor aplica
  solo la apreciación al capital. Dividendo de una clase en el año `y` =
  `dividendoInicial·participaciones·índiceDividendo`, donde `índiceDividendo` es el crecimiento acumulado del dividendo
  por participación (1 el primer año), con el `dividendGrowthPercent` de la clase (por defecto, su
  Capital Appreciation; editable y reseteable). Si ambos difieren, el yield sobre el valor evoluciona
  y el Total Return es solo la hipótesis inicial (la UI muestra el yield del último año con cartera).
  Vender un x % de las participaciones reduce x % los dividendos siguientes; lo que se invierte
  (excedente a cartera) compra participaciones que pagan el mismo dividendo por participación, así que
  los dividendos suben en proporción. Los dividendos son netos y no se gravan; el yield es neto y se
  calcula sobre el valor de toda la clase. El Total Return y el yield son brutos y el impuesto sobre
  dividendos es el de Your Strategy (§ Your Strategy, hipótesis por clase), aplicado solo a la renta con bruto
  conocido; el resto ya es neto y no vuelve a tributar. El dividendo inicial es `valor · yield neto` y la apreciación es `Total − yield bruto`.
  Con mercados muestreados (Monte Carlo) el dividendo por participación conserva su crecimiento: una caída del
  precio sin ventas no lo reduce. Yield de clase = Σ dividendos vinculados / valor total de la clase
  (ponderado, nunca media de yields). Los dividendos sin activo vinculado son ingreso manual no
  reducido por ventas y se marcan como no asignados.
- **Invariantes:** `cartera_cierre = apertura − retiradas + apreciación + excedenteInvertido`;
  `cash_cierre = apertura − usado + excedente − pérdida`; `ingresosUsados + capitalUsado + shortfall =
gastos`. Ningún saldo es negativo. Tasa efectiva de retirada = retiradas / cartera de apertura
  (nula con cartera 0).
- **Pensión:** ingreso de pensión del Estado configurado por el usuario; los activos de pensión
  privada siguen asignados a stockMarket como hasta ahora.
- **Limitaciones:** sin comisiones ni otros impuestos que el de plusvalías; liquidación anual simplificada; los importes manuales
  no garantizan estar netos (se indica en cada fuente); el dividendo no
  reacciona a las caídas del mercado.
- **Hipótesis heredadas:** apreciación, yield bruto e impuesto por clase, rentabilidad neta de Cash e
  inflación salen de `resolveStrategyAssumptions` y se editan aquí sin cambiar el escenario. La
  reinversión no se hereda: en la jubilación toda la renta neta puede pagar gastos.

#### Monte Carlo de Retirement

Implementación: `functions/shared/plan/retirement-monte-carlo.js`, con la estadística común de
`monte-carlo-statistics.js` (ver [Monte Carlo](#monte-carlo)).

- **Pregunta:** si se llega a la jubilación con esta posición, ¿con qué probabilidad se financian todos los gastos?
  Todas las trayectorias parten de los saldos de la proyección determinista o de los manuales, después de la redistribución
  inicial si la hay; no se combina con el
  Monte Carlo de la acumulación.
- **Relación con el determinista:** cada trayectoria recorre `walkRetirement` (la misma `retirementYearSettlement`) y
  solo sustituye el factor anual de apreciación de cada clase. Con volatilidad cero coincide exactamente.
- **Modelo:** factor anual lognormal con media `1 + Capital Appreciation` (no el Total Return: los dividendos son
  ingreso aparte) y desviación igual a la volatilidad, independiente entre clases y años. Dividendo por
  participación, otros ingresos, Cash, inflación e impuestos son deterministas. Cada trayectoria reserva los sorteos de la
  duración máxima, de modo que cambiar la duración conserva los mercados de los años comunes.
- **Volatilidades:** las del escenario (`investmentVolatilities`), editables por clase solo en Retirement.
- **Éxito:** ningún año con Funding Shortfall. Un déficit en cualquier año hace fallida la trayectoria aunque después se
  recupere; terminar sin patrimonio no la hace fallida. Las fallidas continúan y siguen en todos los denominadores.
- **Resultados:** probabilidad de financiación total y acumulada por año (nunca creciente), probabilidad de déficit, año
  mediano del primer déficit y déficit acumulado (P10, P50, P90) de las fallidas, y percentiles del patrimonio (cartera +
  Cash) por año y de cartera, Cash y total al final. Cada percentil se calcula por separado: los de cartera y Cash no suman
  el del total. Los importes reales del motor usan la inflación de la jubilación y el dinero de su inicio: los flujos
  del año `y` se dividen por `(1 + i)^(y − 1)` (`inflationFactor`) y los saldos de cierre, que son de un año después, por
  `(1 + i)^y` (`closingInflationFactor`), igual en el determinista y en Monte Carlo; la
  interfaz los divide además por la inflación del escenario hasta la jubilación (`plan.today.inflationFactor`, igual en
  todas las trayectorias) y muestra «Today's money», la misma referencia que Your Strategy.
- **Limitaciones:** las del modelo lognormal sin correlaciones, y sin inflación estocástica, retirada dinámica ni
  acumulación aleatoria.

### Monte Carlo

Implementación: `functions/shared/plan/monte-carlo.js`. El generador con semilla, el modelo lognormal y los percentiles
están en `monte-carlo-statistics.js`, compartidos con el [Monte Carlo de Retirement](#monte-carlo-de-retirement).

**Relación con la proyección determinista.** No es un segundo motor. Cada trayectoria ejecuta `walkStrategy`, la
recurrencia de Your Strategy, y solo sustituye los factores de apreciación. Con todas las volatilidades a cero, el
resultado coincide con el determinista, también en Net Worth y Freedom.

**Parámetros.** Por clase, la apreciación del escenario es la media anual e `investmentVolatilities` su desviación
estándar. La renta es el yield constante sobre el saldo de apertura de cada trayectoria: no hay dividendos
aleatorios, pero su importe sigue al saldo, y con él varían el ahorro y las aportaciones. Los inmuebles con modelo de
valoración no varían; el resto de Real Estate sí, también en Net Worth. Los defaults de volatilidad
(`defaultInvestmentVolatilities`) son hipótesis ilustrativas y editables.

**Modelo.** Lognormal multiperiodo. Con `r` rentabilidad y `σ` volatilidad anuales en tanto por uno:

```text
v          = ln(1 + (σ / (1 + r))²)        varianza log anual
μ_mes      = (ln(1 + r) − v / 2) / 12
σ_mes      = √(v / 12)
factor_mes = exp(μ_mes + σ_mes · Z),   Z ~ N(0, 1)
```

Doce meses componen un factor anual con esperanza `1 + r` y desviación `σ`. El factor es siempre
positivo (ninguna rentabilidad baja de −100 %). Con `σ = 0` se usa el factor determinista. La mediana
es `(1 + r) · exp(−v / 2)` por año, inferior a la media: por eso el P50 suele quedar por debajo de la
proyección determinista.

**Resultados.** 10.000 trayectorias con PRNG con semilla (mismos inputs y semilla, mismo resultado).
P5, P10, P25, P50, P75, P90, P95 y media se calculan por año sobre el valor total de inversiones de
cada trayectoria, nunca sumando percentiles por activo; una serie de percentiles no es una
trayectoria. Los valores reales dividen por el factor de inflación determinista del mes. El riesgo de
pérdida compara, en nominal, el valor final con saldo inicial de inversiones más aportaciones.

**Trayectorias no viables.** Una trayectoria cuyo ahorro pasa a ser negativo se detiene ese mes y sigue contando en el
total. Desde entonces ocupa la parte baja de los percentiles: un percentil que cae entre ellas es `null` («not
sustainable»), y la media también si hay alguna. Se informa de su probabilidad y de su mes mediano, y cuentan como
pérdida. Detener una no altera los sorteos de las demás.

**Freedom.** Por trayectoria se comprueba el objetivo cada mes sobre Available Wealth y el Cost of Life de ese mes. Se
distinguen la probabilidad de alcanzarlo en algún mes (antes de dejar de ser viable) y la de cumplirlo al final, que
exige llegar viable. Sin objetivo o sin Cost of Life positivo se omiten estas métricas. No se modifica ninguna milestone.

**Hipótesis y limitaciones.** Shocks independientes entre tipos de activo y entre meses; inflación,
yields y crecimiento de los ingresos
deterministas. No hay correlaciones entre activos, lo que puede
infraestimar la dispersión de una cartera diversificada en una caída general; el muestreo está
preparado para transformar los shocks en el futuro. El modelo lognormal infraestima colas gruesas y
cambios de régimen. No se modelan fiscalidad, comisiones, inflación estocástica, cambios salariales,
ventas ni retiradas, por lo que las probabilidades no son de éxito de un plan de jubilación (esa la da Retirement).

## Progress y milestones

Implementación: `functions/shared/progress/metrics.js`, `functions/shared/milestones/definitions.js`,
`src/domain/milestones/` y `milestones-store.js`.

Progress deriva series de `financialYears`. Los milestones tienen IDs y thresholds estables. Al
activar tracking, logros ya cumplidos pueden registrarse como achieved; después, una nueva
calificación pasa por pending antes de confirmarse. Si deja de cumplirse, el estado se retira según
el contrato actual.

## Checklist para cambiar una fórmula

1. Identifica implementación y tests canónicos.
2. Confirma significado financiero, unidad, periodo, scope y política de redondeo.
3. Evalúa doble contabilización y datos históricos.
4. Revisa fuente, proyección, Dashboard, Progress, Plan y milestones.
5. Añade tests de bordes: cero, negativo, división, fechas, ownership y periodos cerrados.
6. Actualiza este documento y [DECISIONS.md](DECISIONS.md) si cambia una regla aprobada.
