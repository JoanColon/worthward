# Strategy: amortización de todas las deudas y destino de las cuotas liberadas

## Estado

En curso. Fase 1 implementada (contrato y script de migración, sin aplicar a producción). Fases 2 a 5
implementadas (plan de amortización, motor, coste mensual, Net Worth, Freedom, Monte Carlo, UI de
deuda sin selector manual y tab Debt payments). Fase 6 pendiente: validación visual en navegador,
migración de producción y cierre del plan.

Decisiones cerradas (2026-12-18): la cuota se libera solo cuando todas las deudas elegibles están
canceladas; no hay bola de nieve; las tarjetas no generan aviso; el selector manual de deuda se
elimina.

## Objetivo

Hoy Your Strategy simula **una sola deuda** (la seleccionada) y mantiene el Cost of Life y el ahorro
constantes durante todo el horizonte, aunque las deudas se liquiden y sus cuotas dejen de pagarse. El
cambio hace dos cosas:

1. La parte de allocation destinada a deuda amortiza **todas** las deudas elegibles, una tras otra.
2. Cuando todas están canceladas, el usuario decide qué ocurre con el dinero liberado.

## Contexto y evidencia

- `docs/FINANCIAL_ENGINE.md` («Strategy»): una única deuda con `selectedLiabilityId`; «La cuota que se
  libera tras liquidar no se modela: Cost of Life no cambia.»
- `resolveStrategyPathInputs` pasa un `monthlyCost` y un `monthlySavings` constantes a
  `walkStrategyAssetPath`, y un único `debtPayoff`.
- `selectStrategyDebt` elige la deuda (la seleccionada, o hipoteca, o la de mayor saldo) y la UI de
  Your Strategy ofrece un selector de deuda.
- La parte de allocation de deuda se redistribuye entre Cash e inversión al liquidar esa deuda.
- La cuota regular es parte del Cost of Life y de la capacidad de ahorro actual; no es parte de la
  allocation.
- El efecto no se limita a Freedom: el ahorro alimenta Cash, inversión y Net Worth, y el objetivo de
  Cash depende del gasto mensual.

## Alcance

### 1. Amortización de todas las deudas (para las dos opciones)

- Se amortizan todas las deudas con modelo de amortización, salvo tarjetas de crédito
  (`credit_card_debt`).
- La parte de allocation de deuda se aplica primero a la de **mayor interés**; al liquidarla pasa a la
  siguiente, y así hasta cancelarlas todas.
- El orden lo decide el motor; el selector manual de deuda desaparece y la UI muestra el orden de
  pago.
- Las deudas sin modelo de amortización (sin tipo de interés ni cuota) y las tarjetas no entran en el
  orden: mantienen su saldo y Strategy avisa (excepto las tarjetas, que se excluyen por definición).
- Una vez canceladas todas las elegibles, la parte de allocation de deuda se reparte entre Cash e
  inversión en la proporción del escenario (todo a Cash si ninguna tiene peso), como hoy.

### 2. Qué ocurre con la cuota regular (ajuste del escenario, tercera tab de Settings)

Tercera tab junto a Allocation y Financial Parameters, con dos radio buttons y su explicación:

- **Opción A, «El dinero liberado se ahorra».** Cuando todas las deudas están canceladas, sus cuotas
  regulares dejan de ser gasto. Esa cuota **más** el ahorro que iba a deuda se reparten entre Cash e
  inversión en la proporción del escenario. El Cost of Life proyectado baja en la suma de las cuotas.
- **Opción B, «El gasto se mantiene».** El Cost of Life no cambia: las cuotas liberadas se gastan en
  otras categorías (ocio, viajes, hobbies…). Solo el ahorro que iba a deuda se reparte entre Cash e
  inversión.

Valor por defecto: B.

## Fuera de alcance

- Modelar la cuota o la fecha de fin de deudas sin modelo de amortización.
- Cambiar What If (que sigue amortizando la deuda de mayor interés por su cuenta), Progress,
  Milestones o las cifras históricas.
- Cambiar la fórmula de Freedom actual ni la exclusión de la hipoteca de vivienda principal.

## Requisitos y decisiones aprobadas

- Amortizar todas las deudas elegibles, de mayor a menor interés, excluyendo tarjetas de crédito.
- Cuotas liberadas: A (se ahorran) o B (se mantiene el gasto), por escenario.
- Con A, la cuota regular y el ahorro de deuda van a Cash e inversión, proporcionalmente.
- Los escenarios actuales se **migran** (dry-run, backup y autorización antes de tocar producción).
- Deudas sin modelo: saldo constante y aviso.
- Home, Plan, Your Strategy y Monte Carlo leen el mismo plan de amortización a través de
  `buildStrategySimulation`.
- La hipoteca de vivienda principal entra en el orden de amortización; mejora Net Worth, no Freedom
  (decisión ya vigente).

## Diseño propuesto

1. **Contrato.**
   - Añadir `freedDebtPayments` (`'save'` | `'spend'`) al escenario, normalizado en
     `normalizeStrategyScenario`.
   - Eliminar `selectedLiabilityId`, que deja de tener sentido.
   - Migración de los escenarios guardados: `selectedLiabilityId` fuera, `freedDebtPayments: 'spend'`
     dentro. Script con dry-run y backup, siguiendo el patrón de
     `functions/scripts/migrate-snapshot-contract.mjs`.
2. **Plan de amortización (función compartida en `functions/shared/plan/`).** Dadas las deudas con
   modelo y el pago extra mensual de allocation, devuelve para cada mes: principal pagado por deuda, mes de
   liquidación de cada una, mes en que acaban todas y cuota regular liberada. Sustituye a
   `resolveStrategyDebtPayoff` y a `selectStrategyDebt` para la proyección.
3. **Motor.** `walkStrategyAssetPath` recibe el plan: aporta a deuda mientras queda alguna elegible;
   con todas canceladas reparte esa parte entre Cash e inversión. Con A suma además la cuota liberada
   al ahorro del mes y la resta del gasto, sin inflarla (la cuota es fija en euros).
4. **Coste mensual.** Los puntos proyectados exponen el coste del mes; el objetivo de Cash y el
   denominador de Freedom lo usan.
5. **Freedom.** `projectFreedomLiabilityReductions` pasa a recibir el plan en vez de una única deuda
   seleccionada; las deudas incluidas en Freedom siguen sin contar la hipoteca principal.
6. **Net Worth.** `calculateStrategyNetWorthProjection` usa el mismo plan para reducir pasivos en vez
   de una única deuda.
7. **Monte Carlo.** Recibe el plan y la serie de coste igual que `liabilityReductions`; se calculan una
   vez porque la deuda es determinista.
8. **UI.**
   - Tercera tab con los dos radio buttons y su explicación.
   - Sustituir el selector de deuda de Strategy y de su hoja de detalle por el orden de pago.
   - Textos en Vue I18n; reutilizar markup y clases de las tabs existentes.
   - Validar `/design-system`, desktop y móvil.
9. **Documentación.** `FINANCIAL_ENGINE.md` (Strategy y Monte Carlo), `DATA_MODEL.md` (contrato del
   escenario), `DECISIONS.md` y la documentación operativa de la migración.

## Dependencias y riesgos

- **Cambia los resultados también con la opción B** cuando hay más de una deuda elegible: hoy solo se
  amortiza la seleccionada. Es una consecuencia directa de la decisión de amortizar todas.
- Es una fórmula nueva: cambia ahorro, gasto, Net Worth y Freedom proyectados.
- El plan debe respetar el ownership del miembro seleccionado (cuotas y saldos en su porcentaje).
- La cuota liberada puede dar un ahorro mayor que los ingresos disponibles: el ahorro nunca debe ser
  negativo.
- Retirar `selectedLiabilityId` toca store, demo fixture, Home, Plan y tests.
- La migración toca datos reales: no se ejecuta sin autorización.

## Fases

1. Contrato del escenario, normalización y script de migración (dry-run), con tests.
2. Plan de amortización multi-deuda y motor mensual (determinista), con tests de conservación.
3. Net Worth, Freedom, objetivo de Cash y Monte Carlo sobre el plan y el coste mensual.
4. Home, Plan y Your Strategy sobre `buildStrategySimulation`; retirada del selector de deuda.
5. Tercera tab y textos.
6. Documentación y validación completa.

## Criterios de aceptación

- Con una sola deuda elegible y la opción B, los resultados coinciden con los actuales.
- Sin deudas elegibles, A y B dan resultados idénticos.
- La deuda de mayor interés se paga primero; al liquidarla se pasa a la siguiente sin perder dinero.
- Con A, el dinero se conserva: lo que sale del gasto entra en Cash e inversión.
- Home, Plan y Your Strategy muestran los mismos números para el mismo escenario.
- Monte Carlo con volatilidad cero coincide con la proyección determinista.
- La migración, en dry-run, informa de cada escenario que cambiaría y no escribe nada.

## Validación

`npm run lint:check`, `npm test`, `npm run build`, tests de emulador de la migración y comprobación
visual de la tab en desktop y móvil. No cambian Rules ni autorización.

## Cuestiones abiertas

Ninguna. Las cuestiones sobre la liberación de la cuota, la bola de nieve, las tarjetas y el selector
manual se cerraron con las opciones más simples.

## Siguiente paso

Fase 6: validación visual (tab Debt payments, hojas de deuda, `/design-system`, desktop y móvil) y
migración de producción con dry-run, backup y autorización; después mover este plan a `completed/`.

La fase 1 añade `freedDebtPayments` al normalizador y deja `selectedLiabilityId` hasta la fase 4. La
migración (`functions/scripts/migrate-strategy-scenarios.mjs`) ya hace ambos cambios a la vez y no se
aplica a producción hasta que la fase 4 esté desplegada; requiere dry-run, backup y autorización.
