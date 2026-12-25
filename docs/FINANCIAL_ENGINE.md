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

`disposableIncomePercent` indica la parte disponible para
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
`termMonths` y `buildDebtPayoffPlan` (`remainingPayments`, de `remainingContractualPayments`). Sin plazo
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
soportados. Persiste inputs en `modelConfig/whatIf`; los resultados se recalculan.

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

Implementación: `functions/shared/plan/strategy-simulation.js` y `debt-payoff.js`.

Strategy distribuye capacidad de ahorro entre Cash, inversión y amortización de deuda según pesos,
colchón objetivo, rentabilidades, inflación, horizonte y deuda seleccionada. Conserva una distinción
entre aportaciones, crecimiento, deuda amortizada y valor inmobiliario.

El porcentaje asignado a deuda es un pago adicional a las cuotas, que ya forman parte de Cost of Life,
por lo que se aplica íntegro a principal. `buildDebtPayoffPlan` (`functions/shared/plan/debt-payoff-plan.js`)
es la única implementación de la regla:

- Se amortizan todas las deudas con modelo de amortización y cuota positiva, salvo tarjetas de crédito.
  Las deudas sin modelo no entran: sin tipo de interés ni cuota no hay calendario.
- El pago extra va primero a la deuda de mayor interés (a igualdad, la de menor saldo y luego el id) y,
  al liquidarla, pasa a la siguiente en el mismo mes con lo que reste, hasta cancelarlas todas. Cada
  deuda sigue pagando además su cuota regular.
- En el mes de liquidación se paga solo lo pendiente. El sobrante y, desde que todas están canceladas,
  toda la parte de deuda se reparten entre Cash e inversión en la proporción que ambas tienen en el
  escenario (todo a Cash si ninguna tiene peso). Sin ninguna deuda se aplica el mismo reparto desde el
  primer mes y la asignación a deuda no está disponible.
- Una deuda cuya cuota no cubre sus intereses no se puede amortizar: queda fuera del plan. Los
  criterios de la UI y del motor son uno solo: `strategyEligibleDebts` delega esa decisión en el
  propio `buildDebtPayoffPlan`, de modo que la asignación a deuda que muestran Your Strategy, Plan y
  Home es la que el motor ejecuta (si ninguna deuda es amortizable, la asignación a deuda es 0).
- La UI muestra el plan completo con `calculateStrategyDebtPayoff` (`src/domain/financial/debt-payoff.js`),
  que ejecuta el mismo `buildDebtPayoffPlan` hasta liquidar todas las deudas y lo compara con el
  calendario regular de cada una. Your Strategy dibuja todas las deudas como una sola (saldo pendiente
  total) y lista cada una en su orden de pago; no hay selector de deuda.
- Las cuotas regulares de las deudas liberadas dependen del ajuste `freedDebtPayments` del escenario
  (`resolveFreedInstallments`):
  - `spend` (por defecto): Cost of Life no cambia; el dinero liberado se gasta en otras categorías.
  - `save`: desde el mes siguiente a cancelar la última deuda (`allPaidMonth + 1`), la suma de las
    cuotas deja de ser Cost of Life y se añade al ahorro (sin bajar de cero: primero cubre un déficit).
    Se reparte entre Cash e inversión en la misma proporción que el resto de lo liberado. El Cost of
    Life proyectado baja en esa cuantía (`strategyMonthlyCosts`), y con él el objetivo de Cash y el
    denominador de Freedom de cada mes. El ahorro liberado es constante en euros, y el Cost of Life se
    expresa en euros de hoy y se inflaciona como el resto.
  - La línea base de Your Strategy (sin ahorro) usa siempre `spend`.
- Amortizar principal no aumenta Available Wealth para Freedom.
- Limitación de `save`: `installmentTotal` suma las cuotas del modelo de deuda (ya escaladas por
  ownership y scope) y `resolveFreedInstallments` las limita a Cost of Life, pero la estrategia solo
  ve el total de gastos y no puede comprobar que la cuota estuviera registrada en ellos. Si no lo
  estaba, el Cost of Life proyectado baja por una cuota que nunca incluyó. No se reconcilia ni se
  corrigen datos del usuario: Settings → Debt payments avisa de esta limitación.
- Net Worth proyectado resta el principal amortizado por `buildDebtPayoffPlan`
  (`calculateStrategyNetWorthProjection`); los pasivos fuera del plan conservan su saldo.
- Freedom proyectado = Available Wealth proyectado de cada mes (`cash + investableValue` de la
  recurrencia de activos) / Cost of Life de ese mes, con la inflación aplicada una vez. No hay ajuste
  por principal amortizado ni por pasivos: amortizar una deuda mejora Net Worth, no Freedom. El mes 0
  coincide con `availableWealthAt` del snapshot real, por scope y ownership. Your Strategy sigue
  avisando de las deudas pendientes, de las cuotas que pueden faltar en Cost of Life y de que el
  cálculo no supone liquidarlas.

El indicador de cuotas mensuales de las deudas modeladas
(`calculateModeledMonthlyLiabilityPayments`) suma solo las deudas con saldo efectivo positivo: una
deuda liquidada no tiene cuota pendiente.

Una deuda tiene modelo de amortización si es un préstamo con `detail.mortgage` (ver «Préstamos»); la
categoría no cambia el cálculo.

Your Strategy, Plan y Home construyen la simulación con `buildStrategySimulation`, por lo que un mismo
escenario da los mismos resultados en las tres pantallas; con Monte Carlo comparten la regla de deuda
(`resolveStrategyDebtPayoff`) y la selección de la deuda (`selectStrategyDebt`).

El momento en que se alcanza una milestone se obtiene del primer punto que cumple el umbral; no es
equivalente al resultado final de la simulación. Strategy requiere Pro y solo persiste configuración.

**Inmuebles de inversión.** Un inmueble de inversión (alquiler, terreno u otro) con modelo de
valoración vale en la proyección exactamente lo que dice su modelo: su valor observado más la
variación mensual del modelo (`modeledRealEstateSeries`, calculada una vez por simulación). El resto de
Real estate (inmuebles sin modelo y aportaciones nuevas) crece con `investmentReturns.realEstate`.
`investmentBalances.realEstate` es el saldo combinado, de modo que Investments, Freedom y Net Worth
leen el mismo valor, y Monte Carlo solo aplica volatilidad a la parte que sigue el escenario. Si el
escenario guarda `returnSources.realEstate = 'scenario'`, todo Real estate sigue el supuesto del
escenario. Los inmuebles que no son de inversión (vivienda habitual) siguen su modelo únicamente en Net
Worth. No se mezclan en una tasa media: con varios inmuebles de tasas distintas la media subestima el
valor a largo plazo.

**Elección de la rentabilidad.** La hoja de ajustes de Your Strategy muestra, para cada tipo, la
rentabilidad esperada del escenario y la rentabilidad del modelo financiero («—» si ningún activo de
ese tipo tiene una), con una casilla para usar la del modelo. Solo Cash (media de las cuentas con
rentabilidad) y Real estate (media de los inmuebles de inversión con modelo, ponderada por valor,
informativa) tienen valor de modelo hoy. Con modelo, la casilla viene marcada; sin él, aparece
desactivada. Editar la rentabilidad esperada de un tipo con modelo pasa a usar la del escenario.
Real estate lo guarda en `returnSources`; Cash conserva `cashAnnualReturnPercent` (campo ausente =
modelo, presente = el del escenario).

**Capacidad de ahorro negativa.** La simulación no modela el déficit: con capacidad negativa ahorra 0
(`buildStrategySimulation` conserva la capacidad sin recortar en `simulatedSavingsCapacity` y expone
`monthlySavingsDeficit`). Your Strategy, Plan y Home muestran ese déficit mensual junto a la
proyección, que no es sostenible con el presupuesto actual. Es un aviso: no cambia ninguna cifra.

**Crecimiento.** `cashGrowth` es el interés de Cash e `investmentGrowth` el crecimiento de las
inversiones; cada lado concilia por separado (final = inicial + aportaciones + crecimiento).
El detalle de Investments muestra `investmentGrowth`.

**Cobertura de Safety.** El KPI de cobertura proyectada divide el Cash real entre el Cost of Life
proyectado del mismo mes (`monthlyCosts`), el mismo que usa el objetivo de Cash.

Cada escenario separa `investmentMix` (solo distribución porcentual del capital) de
`investmentReturns` (rentabilidad esperada por tipo, única fuente de verdad de Your Strategy). Cada
escenario conserva sus propias hipótesis editables y las nuevas estrategias parten de
`defaultInvestmentReturns`, derivado de `investmentTypeDefinitions` (única fuente de los valores por
defecto).

What If es independiente de Your Strategy y funciona igual sin ninguna estrategia guardada. Usa los
datos reales del Financial Model y los defaults centrales: rentabilidad de Stock Market de
`investmentTypeDefinitions` (no editable), inflación `defaultInflationAnnualPercent`, rentabilidad de
Cash derivada de los modelos Cash reales del workspace y, en Repay Debt, la deuda modelada con mayor
tipo de interés (`highestInterestModeledDebt`). Nunca lee `investmentReturns`, `investmentMix`,
inflación, Cash override ni deuda seleccionada de un escenario. Plan separa ambos cálculos: el
resultado de What If usa esos defaults y la proyección de Your Strategy
(`simulateAllocationStrategy`) usa todos los parámetros del escenario activo. La capacidad de ahorro
simulada de What If sí alimenta a Strategy; el sentido inverso no existe.

### Retirement sustainability

Hipótesis transitoria con página propia en Plan (no se persiste). Motor canónico en
`functions/shared/plan/retirement-withdrawals.js` (`retirementYearStep`, `projectRetirement`,
`summarizeRetirement`); la fecha de inicio y la cartera inicial salen de
`functions/shared/plan/retirement-start.js`; el ensamblado con los valores enlazados o manuales está en
`src/domain/financial/retirement-plan.js`.

- Las tasas se expresan en porcentaje (`4` = 4 %). El año de retiro es un año natural que empieza el
  1 de enero; el mes de la proyección es `(año − añoActual)·12 + (1 − mesActual)`, máximo 600 meses.
- Cartera inicial = Available Wealth del punto proyectado de ese mes (cash + inversiones + inmuebles de
  inversión, sin restar deudas). Coste anual = Cost of Life proyectado con inflación en ese punto. Los
  importes son nominales del año de cada fila.
- Cada año: retirada planificada = `fixed`: cartera inicial · tasa · inflación acumulada;
  `percentage`: saldo de apertura · tasa. Retirada real = `min(saldo, max(0, planificada))`, repartida
  proporcionalmente entre clases (cash, stockMarket, realEstate, fixedIncome, crypto, other); después
  crece cada clase. Renta disponible = retirada + otros ingresos (inflados); el año está financiado si
  `renta ≥ coste` (tolerancia 1e-6).
- Una cartera manual conserva la composición de la proyección (`scaleRetirementBalances`); si la
  proyección no tiene cartera usa el mix de inversión y, si no, `stockMarket`.
- Las deudas no se liquidan ni se restan en la transición: solo generan un aviso. Todo `realEstate`
  crece con el retorno de escenario de ese tipo (no con la curva del modelo de valoración).
- Cash, tasas e inflación vienen del escenario de acumulación elegido, de Your Strategy, sin copia
  editable en Retirement.
- Monte Carlo de la jubilación: `functions/shared/plan/retirement-monte-carlo.js`
  (`simulateRetirementMonteCarlo`), ejecutado en el mismo worker con `kind: 'retirement'`. Cada
  trayectoria camina la acumulación canónica (`walkStrategyAssetPath`) hasta el mes de retiro y aplica
  `retirementYearStep`; solo los rendimientos de inversión son aleatorios (doce choques mensuales se
  componen en el factor anual; el coste, otros ingresos y el cash son deterministas).
- Aleatoriedad: cada trayectoria tiene dos streams propios (acumulación y retiro) derivados de
  `seed`, `run` y el stream; cambiar la duración o la estrategia no altera la acumulación ni las
  trayectorias vecinas. Con la cartera enlazada cada trayectoria retira con la cartera que generó; con
  una cartera manual todas parten de ella con la composición escalada.
- Éxito: todos los años cumplen `renta disponible ≥ coste` (misma regla `funded`). Resultado:
  probabilidad de éxito, años financiados medios, probabilidad de agotar la cartera, año del primer
  hueco (mediana entre las que fallan), cartera inicial y final (P10/P50/P90) y percentiles de la
  cartera al inicio de cada año. Con volatilidad cero coincide con la proyección determinista.
- Coste medido (Node, 10 000 simulaciones): retiro hoy 30 años ≈ 1,7 s; en 10 años 30 años ≈ 3,2 s;
  en 50 años durante 50 años ≈ 7,8 s (siempre en el worker).

### Monte Carlo

Implementación: `functions/shared/plan/monte-carlo.js`.

**Relación con la proyección determinista.** No es un segundo motor. Cada trayectoria ejecuta
`walkStrategyAssetPath`, la misma recurrencia mensual que `projectStrategyAssetPath` (crecimiento del
saldo y después aportación del mes, sin rebalanceo), y sustituye únicamente los factores de
crecimiento de las inversiones. Con todas las volatilidades a cero el resultado coincide con el
determinista.

**Parámetros.** Por tipo de inversión, `investmentReturns` es la media de la rentabilidad anual
simple e `investmentVolatilities` su desviación estándar. Los defaults de volatilidad
(`defaultInvestmentVolatilities`, derivados de `investmentTypeDefinitions`) son hipótesis ilustrativas
y editables. La volatilidad es independiente de `investmentMix`.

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

**Net Worth.** Con `netWorthContext.fixedValues` (`calculateStrategyNetWorthFixedValues` sobre los
puntos mensuales de la proyección determinista) cada trayectoria calcula
`Net Worth = fixedValues[mes] + inversiones − saldo Real estate de la estrategia`. Solo las
inversiones fuera de Real estate son aleatorias; Cash, inmuebles modelados, otros activos y deuda
siguen el plan determinista (mismos `calculateStrategyNetWorthProjection` y `debtPlan`). Se agregan
percentiles y media por año, nominal y real, igual que las inversiones. Con volatilidad cero coincide
con el Net Worth determinista (±1 céntimo por redondeo de componentes).

**Freedom.** Por trayectoria se aplican `calculateInflationAdjustedCoverage` y
`findCoverageTargetMonth` sobre el Available Wealth bruto proyectado (Cash y `FREEDOM_INVESTMENT_TYPES`;
Business equity no cuenta), con el mismo contexto que el outcome determinista. Se distinguen
la probabilidad de alcanzar el objetivo en algún mes del horizonte y la de cumplirlo en el mes final.
Sin milestone aplicable o sin Cost of Life positivo se omiten estas métricas. No se modifica ninguna
milestone.

**Hipótesis y limitaciones.** Shocks independientes entre tipos de activo y entre meses; inflación,
rentabilidad de Cash y aportaciones deterministas. No hay correlaciones entre activos, lo que puede
infraestimar la dispersión de una cartera diversificada en una caída general; el muestreo está
preparado para transformar los shocks en el futuro. El modelo lognormal infraestima colas gruesas y
cambios de régimen. No se modelan fiscalidad, comisiones, inflación estocástica, cambios salariales,
ventas ni retiradas, por lo que las probabilidades no son de éxito de un plan de jubilación.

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
