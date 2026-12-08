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

Implementación: `functions/shared/positions/metrics.js` y `overview-metrics.js`.

```text
net worth = assets - liabilities
savings capacity = available income - Cost of Life
savings rate = savings capacity / available income
Cost of Life ratio = Cost of Life / available income
safety months = cash / (annual Cost of Life / 12)
funded years = investable wealth / annual Cost of Life
```

Un denominador no positivo produce cero o ausencia según la métrica; conserva el contrato de la
función existente. Net worth compara posiciones de la misma fecha. Investable wealth no incluye
automáticamente todos los activos: usa el selector canónico del dominio.

## Income

Implementación: `functions/shared/income/calculations.js`.

Modelos soportados:

- salario anual con número de pagas;
- calendario mensual y extras por mes;
- ingreso recurrente mensual, trimestral o anual;
- ingreso único en un mes.

El reparto de un importe anual se hace en céntimos y asigna el resto a los primeros meses para que
los doce meses sumen exactamente el anual. `disposableIncomePercent` indica la parte disponible para
el hogar; la diferencia es ingreso reinvertido. Available income, no income bruto, alimenta savings
capacity.

## Expenses y Cost of Life

Implementación: `functions/shared/expenses/calculations.js`.

Frecuencias: mensual, bimestral, trimestral, anual e irregular. Los modelos recurrentes se expanden
a doce meses; los overrides explícitos se conservan al cambiar una estimación cuando ya no coinciden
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
`src/domain/financial/expense-tracking.js` y servicios/stores de tracking.

El tracking registra gasto observado por mes y por ítem. Reconciliar selecciona el origen del
importe efectivo de ese ítem y mes sin cambiar la estimación fuente o futura:

| Opción      | Decisión   | Effective                |
| ----------- | ---------- | ------------------------ |
| Use tracked | `tracked`  | registrado               |
| Add both    | `combined` | planificado + registrado |
| Use planned | `model`    | planificado              |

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
operativo; la simulación rechaza otras versiones con un warning). Equity es
valor efectivo del inmueble menos principal hipotecario relacionado. Evita restar dos veces una
hipoteca: ya forma parte de liabilities para net worth.

## Hipoteca

Implementación: `functions/shared/liabilities/mortgage.js` y
`src/domain/financial/mortgage-liability-adapter.js`.

El modelo usa amortización francesa con principal, tipo, plazo, fecha y cuota. La tabla separa
interés y principal; el saldo no puede ser negativo. Una hipoteca puede vincularse a un inmueble y a
un gasto, pero balance de deuda, pago y Cost of Life representan conceptos distintos.

Los tests canónicos viven en `mortgage-amortization.test.js`, `shared-mortgage-semantics.test.js`,
`mortgage-domain.test.js` y tests de servicios financieros.

Con fuente pausada, el saldo se calcula como máximo a la fecha de corte y el gasto vinculado conserva
su último importe recurrente persistido. Con fuente manual, el saldo y gasto son editables sin
eliminar sus relaciones. Reanudar desde el último saldo crea un `balanceAnchor` tras validar las
invariantes; reanudar el modelo original conserva el anclaje anterior.

## Portfolio y dividendos

Implementación: `functions/features/investment-portfolios/`,
`functions/shared/assets/securities.js` y `src/domain/financial/investment-portfolio.js`.

La Function descarga y normaliza Portfolio, Summary y Dividends. El cache v3 contiene holdings,
dividendos, summary, warnings y tiempos numéricos de refresco. `valuationObservedAt` solo avanza
cuando Summary aporta una valoración válida; `lastCheckedAt` también registra comprobaciones
parciales. La valoración sincronizada puede actualizar la posición; los dividendos históricos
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

Es una capacidad Free. No añadas una comprobación Pro a su cálculo o persistencia.

## Your Strategy

Implementación: `functions/shared/plan/strategy-simulation.js` y `debt-payoff.js`.

Strategy distribuye capacidad de ahorro entre Cash, inversión y amortización de deuda según pesos,
colchón objetivo, rentabilidades, inflación, horizonte y deuda seleccionada. Conserva una distinción
entre aportaciones, crecimiento, deuda amortizada y valor inmobiliario.

El momento en que se alcanza una milestone se obtiene del primer punto que cumple el umbral; no es
equivalente al resultado final de la simulación. Strategy requiere Pro y solo persiste configuración.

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
