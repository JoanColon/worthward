# Freedom: Available Wealth bruto y base común con Retirement Sustainability

## Estado

Plan aprobado, sin implementar (2026-12-24). Ninguna fase iniciada. Sustituye la instrucción previa de
conservar Freedom como patrimonio neto y la de excluir del capital de jubilación los inmuebles de
inversión por motivos de liquidez.

## Objetivo

Una única definición de **Available Wealth** para Freedom y para Retirement Sustainability:

```
Available Wealth = Cash + Investments + Rental property + Land + Other investment real estate
Financial Freedom (years funded) = Available Wealth / Annual Cost of Life
```

- **Cash & savings sigue contando** (decisión del 2026-12-24): Freedom ya lo incluye hoy y es un
  activo que da libertad. El único cambio del numerador es dejar de restar pasivos. El mismo Cash
  cuenta también en Safety (ya ocurre hoy); se documenta y se avisa en la UI.
- No se descuenta ningún pasivo del numerador (tampoco hipotecas de inmuebles de inversión, préstamos
  ni tarjetas). Las cuotas ya son salidas de caja dentro del Cost of Life.
- La vivienda habitual y Business equity siguen excluidas. No se amplían categorías.
- Net Worth, Debt, pasivos, pagos de deuda, Assets/Liabilities/Income/Expenses y sus históricos no
  cambian.
- Available Wealth es patrimonio bruto monetizable, no patrimonio neto, no liquidez inmediata ni valor
  realizable garantizado. Se documenta la simplificación (venta de activos no líquidos, cancelación de
  hipotecas, costes, impuestos) sin modelar una liquidación.

## Contexto y evidencia

Estado verificado en el branch a 2026-12-24:

- `investableWealthAt` (`src/domain/financial/investable-wealth.js`) hoy suma `cash` + `investment` +
  `rental_property`/`land`/`real_estate_other` y resta los pasivos, salvo las hipotecas enlazadas a
  `primary_home`.
- Consumidores de `investableWealthAt`: `history.js` (Progress, Dashboard), `milestones/calculations.js`,
  `snapshot-contract-migration.mjs` (script ya ejecutado, solo verificación).
- La proyección usa `currentNetInvestableWealth + Δ bruto + principal amortizado`
  (`calculateProjectedNetInvestableWealth`, `projectFreedomLiabilityReductions`). La consumen
  `findCoverageTargetMonth`, `monte-carlo.js`, `PlanPage.vue` y `WhatIfStrategyPage.vue`
  (`buildFreedomProjectionContext` aporta `currentNetInvestableWealth`, `liabilityReductions` y
  `unmodeledLiabilities`).
- Segundo clasificador independiente: `buildStrategyStartingPosition` mapea subcategorías a tipos de
  inversión (`FREEDOM_INVESTMENT_TYPES` = stockMarket, realEstate, fixedIncome, crypto, other). Las
  subcategorías coinciden con las de `investableWealthAt`. **Riesgo no verificado:** los totales
  «Simple» de una categoría (`simpleItemName`) cuentan en `investableWealthAt` pero pueden no tener
  subcategoría que mapear.
- `syncMilestoneAchievements` (`achievements.service.js`) escribe `pending` al alcanzarse un milestone,
  lo pasa a `achieved` tras la confirmación y **borra el documento del logro si deja de alcanzarse,
  también si ya estaba `achieved`** (rama `!milestone.reached`).
- `functions/scripts/lib/demo-fixture.mjs` mantiene una copia propia de la fórmula neta
  (`investableWealth`, resta deudas distintas de hipoteca) con la que calibra los milestones del demo.
- La landing (`FourPercentRuleArticle.vue`) describe Freedom como «net investable wealth».
- No se persisten indicadores derivados (DECISIONS, «Snapshots mensuales autosuficientes»): no hay
  histórico materializado que recalcular.
- `resolveFreedInstallments` (modo `save`, `fromMonth = allPaidMonth + 1`, alcance «todas las deudas
  del plan») y `strategyMonthlyCosts` coinciden con el comportamiento descrito para Debt payments.
  `installmentTotal` suma las cuotas de las deudas del plan y se limita a `monthlyCost`.

## Alcance

1. Nueva definición canónica y eliminación de la fórmula neta en Freedom (estado, historial, proyección
   determinista y Monte Carlo).
2. Auditoría de Settings → Debt payments, con tests y corrección de discrepancias demostradas.
3. Retirement Sustainability parte del mismo Available Wealth y del mismo Cost of Life que Freedom.
4. Documentación normativa, i18n y tests.

## Fuera de alcance

- Learn y landing (incluido `FourPercentRuleArticle.vue`; su texto sobre «net investable wealth» queda
  anotado para la tarea de Learn).
- `demo-fixture.mjs` y la regeneración del demo: pendiente, ver «Tareas pendientes». No afecta a la
  app ni a los tests de producción.
- Net Worth, Debt, `buildDebtPayoffPlan`, amortización y ahorro liberado, salvo discrepancia demostrada
  en la auditoría de la fase 1.
- Migraciones de datos, escrituras sobre producción o datos reales, commits y despliegues.
- Una política de liberar cuotas deuda a deuda.

## Requisitos y decisiones aprobadas

- **Criterio de producto (a registrar en DECISIONS.md):** Freedom usa patrimonio bruto monetizable;
  las deudas se gestionan por su flujo de pagos y por Settings, no se restan del capital.
- **Cash incluido:** Available Wealth incluye Cash & savings en Freedom y en Retirement. En
  Retirement el Cash crece a su retorno determinista de Settings, así que una cartera con mucho Cash
  muestra en el gráfico la dificultad de vivir de él. Quien lo considere fondo de emergencia puede
  sobrescribir el Starting portfolio. Sin interruptor «incluir cash» (duplicaría un criterio y
  rompería el invariante con Freedom).
- **Logros:** Available Wealth = neto + pasivos descontados, así que es siempre ≥ el valor neto actual.
  Ningún milestone `achieved` pasa a «no alcanzado», por lo que `syncMilestoneAchievements` no borra
  logros por este cambio. Algunos usuarios cruzarán el umbral y recibirán un `pending` al abrir la
  app; se acepta y se documenta. Sin migración ni recálculo de periodos cerrados.
- **Nombres:** `investableWealthAt` conserva su ubicación; se renombran los campos internos
  `currentNetInvestableWealth`/`calculateProjectedNetInvestableWealth` a Available Wealth, sin
  migración de datos (son derivados).
- Sin lectores duales ni fallbacks: una sola fórmula.

## Dependencias y riesgos

| Riesgo | Mitigación |
| --- | --- |
| Dos clasificadores (`investableWealthAt` y `buildStrategyStartingPosition`) divergen en el mes 0, p. ej. por totales Simple | Test de igualdad mes 0 por categoría, ownership y scope; un único clasificador compartido en `functions/shared/` |
| Logros nuevos al abrir la app | Aceptado; documentar en DECISIONS y PRODUCT. No hay borrados porque el valor nuevo es ≥ el anterior (test que lo fija) |
| Cartera de retiro con mucho Cash (fondo de emergencia gastado al jubilarse) | Mostrar la composición y el porcentaje de Cash en el panel, con aviso cuando sea alto; override del Starting portfolio |
| Tests que fijan el criterio neto | Reescribir justificando el nuevo criterio, nunca ajustar resultados sin motivo |
| `installmentTotal` incluye cuotas que no estaban en Cost of Life | Auditoría en fase 1; si no se puede reconciliar, advertir en UI, sin corregir datos |
| Proyección determinista y MC divergen | Test de igualdad con volatilidad cero |
| Cambio en `WhatIfStrategyPage.vue`, ya muy larga | Tocar solo el contexto de Freedom; lo nuevo de Retirement en componentes y composables propios |

## Fases

### Fase 0 — Base limpia

Commit de los cambios previos por parte del usuario (outcome de deuda en `WhatIfStrategyPage.vue` y
reformateo de `learn/projections.js`). No hay trabajo mío hasta entonces; no hago commits sin petición.

### Fase 1 — Auditoría con tests de caracterización (sin cambiar producción)

1. Tests del comportamiento actual de Freedom y Debt payments (`test/domain/financial/`), para fijar la
   línea base antes/después.
2. Igualdad mes 0 entre `investableWealthAt` bruto y `buildStrategyStartingPosition`
   (`cash + investableValue`), incluidos totales Simple, ownership, scope y primary home.
3. Debt payments, con más de una deuda y estos casos: save frente a spend; liquidación justo dentro y
   fuera del horizonte; sin deuda desde el principio (ambas opciones iguales, sin reducción ficticia);
   ahorro insuficiente (primero cubre el déficit); deudas no modelizadas y cuotas no registradas en
   expenses (`installmentTotal` frente a lo incluido en Cost of Life); scope parcial.
4. Registrar discrepancias demostradas y decidir en esta fase si se corrigen dentro del alcance.

Salida: informe de la auditoría con las conclusiones sobre Debt payments.

### Fase 2 — Decisión y documentación normativa

1. DECISIONS.md: nueva decisión (criterio bruto, motivo, efecto en logros, no migración, simplificación
   de monetización).
2. FINANCIAL_ENGINE.md: nueva fórmula, proyección sin `liabilityReduction`, Monte Carlo, Freedom y
   Retirement.
3. PRODUCT.md: definición de Available Wealth y de years funded, y aclarar que no es patrimonio neto.

### Fase 3 — Núcleo

1. Un único clasificador de Available Wealth en `functions/shared/` (activos elegibles de investment y
   real estate y cash), usado por `investableWealthAt` y por `buildStrategyStartingPosition`.
2. `investableWealthAt` sin resta de pasivos ni exclusión de hipotecas. Conservar
   `primaryHomeMortgageLiabilityIds` solo si otro módulo lo necesita.
3. Proyección: Available Wealth de cada mes = `cash + investableValue`; eliminar el ajuste de alineación
   neto, `calculateProjectedNetInvestableWealth` y `projectFreedomLiabilityReductions` y sus
   parámetros; simplificar `findCoverageTargetMonth` y `monte-carlo.js` (`freedomContext`).
4. `buildFreedomProjectionContext`: el aviso `unmodeledLiabilities` deja de ser parte del cálculo de
   Freedom; mantenerlo como aviso informativo para Retirement.

### Fase 4 — Consumidores, i18n y UI

1. `PlanPage.vue` y `WhatIfStrategyPage.vue`: eliminar el paso de `currentNet...` y
   `liabilityReductions`.
2. Progress y Dashboard: etiquetas «Available wealth»; revisar `progress.freedom.investableWealth`.
3. i18n (en-US y demás locales): textos y tooltips; explicar que no es patrimonio neto ni liquidez
   inmediata.
4. Revisar milestones, badges y Home.

### Fase 5 — Retirement Sustainability sobre la misma base

Depende de las fases 3 y 4. Detalle en el prompt de Retirement (v2), con estos cambios:

1. Starting portfolio vinculado = Available Wealth nominal proyectado por Freedom en el mes de
   transición, con la misma composición por clase y sin restar pasivos. Incluye Cash, inversiones e inmuebles
   de inversión. El Cash se retira proporcionalmente y crece con su retorno de Settings. El panel
   muestra la composición y avisa si el peso del Cash es alto.
2. Annual Cost of Life vinculado = el coste nominal que Freedom proyecta en ese mes (inflación una sola
   vez, comportamiento save/spend de Settings).
3. Avisos: deudas pendientes, cuotas ausentes, monetización proporcional de inmuebles y de otros
   activos, y no duplicar rentas con retornos.
4. Invariante: con valores vinculados y mismos fecha, hipótesis y scope, el numerador nominal de
   Freedom en el mes de jubilación es igual a Starting portfolio, y el denominador a Annual Cost of
   Life.
5. Monte Carlo: con portfolio vinculado, cada trayectoria usa su Available Wealth bruto y su
   composición. RNG por trayectoria solo en modo retiro, con test de paridad del Monte Carlo de
   acumulación antes de tocarlo.
6. Se evalúa como entrega separada: determinista primero, Monte Carlo después.

### Fase 6 — Validación

`npm run lint:check`, `npm test`, `npm run build`. Tests de regresión de acumulación, deuda, histórico,
milestones, proyecciones y Monte Carlo; comprobación visual desktop y mobile (incluida `/design-system`
si se toca UI compartida).

## Tareas pendientes

- Actualizar `demo-fixture.mjs` y regenerar el demo para que sus milestones reflejen Available Wealth
  bruto. Por ahora solo el demo usa su copia propia de la fórmula neta; no afecta a la app ni a los
  tests de producción.
- Nota en `snapshot-contract-migration.mjs`: el script ya ejecutado compara ambos lados con la misma
  función, por lo que su verificación sigue siendo válida, pero su comentario «net investable wealth»
  queda desfasado.
- Tarea de Learn: `FourPercentRuleArticle.vue`, `NewLearnSimulator.vue` y
  `withdrawalSequenceProjection` (segunda implementación de retirada) pasan al módulo compartido.

## Criterios de aceptación

- Available Wealth ≥ valor neto anterior en todo mes y scope (test); ningún logro `achieved` se borra
  por el cambio de fórmula.
- Un solo cálculo de Available Wealth en estado, historial, Plan, Your Strategy y Monte Carlo.
- Modificar un pasivo sin variar los activos elegibles ni el gasto no cambia Freedom; Net Worth sigue
  neto.
- Ejemplo de referencia (patrimonio constante): 500.000 € de activos elegibles, deuda 100.000 €, Cost
  of Life 25.000 € con cuotas de 5.000 € → 20 años. Tras amortizar, con save el coste baja a 20.000 € y
  da 25 años; con spend se mantiene en 25.000 € y da 20 años.
- Mes 0 de la proyección igual al snapshot real, por scope y ownership.
- Proyección determinista igual al Monte Carlo con volatilidad cero.
- Coste 0 sin NaN ni Infinity.
- Ningún cambio en Net Worth, plan de amortización ni datos de periodos cerrados.
- Sin ninguna fórmula neta de Freedom activa (salvo la copia pendiente del demo-fixture).

## Validación

Seguir `docs/TESTING.md`. Ejecutar y reportar el resultado real de los checks anteriores. Añadir
`npm run test:rules` solo si cambian Firestore Rules, lo que no está previsto.

## Cuestiones abiertas

- ¿Coinciden los totales Simple de una categoría con el mapa de subcategorías? Se resuelve en la
  fase 1.
- ¿`installmentTotal` puede incluir cuotas que no estaban en expenses? Se resuelve en la fase 1.
- Tratamiento de los inmuebles con modelo de valoración propio durante la retirada (que crezcan con el
  retorno de `realEstate` del escenario o conserven su curva). Decisión previa a la fase 5.

## Siguiente paso

Que el usuario haga el commit de la fase 0. Después, ejecutar la fase 1 (solo tests, sin cambios en
producción) y presentar su informe antes de seguir.
