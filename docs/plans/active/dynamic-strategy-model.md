# Modelo dinámico de Your Strategy y Retirement

## Estado

Fases 0–5 terminadas (2026-12-26) en la rama `dynamic-strategy-model`, sin publicar. La migración está ensayada solo en
el emulador: falta autorizar el dry-run con datos reales y la publicación.

## Objetivo

Sustituir el ahorro constante por un modelo mensual de ingresos, gastos, ahorro, activos y deudas,
compartido por Your Strategy, Plan, Home, Milestones, Monte Carlo y el punto de partida de Retirement.
El cambio solo está terminado si se elimina el código antiguo en lugar de convivir con él.

## Contexto y evidencia

El ahorro fijo obliga a mantener excepciones: retorno efectivo por parte disponible, cuotas liberadas
todas juntas, inflación de cuotas que Retirement deshace y Net Worth de Monte Carlo sin la volatilidad
inmobiliaria. Contrato vigente en [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md#your-strategy).

## Requisitos y decisiones aprobadas

Identidades: `Available Income = Total Net Income − Direct Reinvestment`;
`Savings Capacity = Available Income − Living Expenses − Debt Payments`.

1. **Ingresos y gastos ordinarios:** crecen con la inflación; el crecimiento de los ingresos ordinarios es
   editable aparte. Los alquileres son ingreso ordinario. Las cuotas de deuda no se inflacionan.
2. **Rentas de inversión:** cada una crece con el activo vinculado que la genera. Sin vínculo, es un ingreso
   constante y se avisa.
3. **Un solo modo de rentabilidad por activo:** apreciación, yield bruto, impuesto y reinversión. Los datos
   vinculados del Financial Model tienen prioridad; sin ellos se usa el estimado, que en Stock Market es
   7 % de apreciación, 0 % de dividendo y 0 % de impuesto.
4. **Apreciación sugerida:** `max(0, estimado de la clase − yield bruto)`, siempre editable (7 − 3 = 4 %).
5. **Renta vinculada:** el neto de Income es el ancla; el impuesto solo deriva el bruto.
6. **Cash:** mismo contrato, con reinversión del 100 % por defecto. El interés vinculado de una cuenta
   sustituye a la rentabilidad de su modelo; nunca se suman.
7. **Cuota sin gasto vinculado:** permanece en Living Expenses, no se libera y se avisa.
8. **Cuota liberada:** se libera por deuda. Con `save` aumenta el ahorro y sigue la asignación completa,
   deuda incluida; con `spend` pasa a gastos por su importe y desde entonces crece con la inflación.
9. **Déficit:** no se convierte en cero. La viabilidad tiene fecha: se muestra hasta el último mes viable, y
   jubilarse hoy no exige una acumulación viable.
10. **Monte Carlo:** misma recurrencia y mismo Net Worth. Las trayectorias no viables cuentan en el total y
    ocupan la parte baja de los percentiles.
11. **Yield mensual:** yield anual / 12 sobre el saldo de apertura.
12. **Línea «sin estrategia»:** mismos flujos, sin invertir el ahorro.
13. **Migración de escenarios:** el Total Return guardado se conserva: apreciación = total − yield bruto
    vinculado (alquiler vinculado en inmuebles sin modelo). Sin rentas, el total es la apreciación. Un total
    igual al estimado no se copia: queda sin hipótesis propia, con el mismo resultado. Una
    apreciación negativa resultante se lista en el dry-run, no se corrige sola.

## Fuera de alcance

What If, Monte Carlo de Retirement, nuevos modelos fiscales y nuevas políticas de retirada.

## Dependencias y riesgos

- Las fases 2–5 comparten motor: se desarrollan en una rama y se publican juntas.
- `whatIfStrategies` pasa a `schemaVersion: 3`, con cambio de Rules, para que una app antigua no
  sobrescriba escenarios nuevos.
- Migración en producción solo con dry-run, backup y autorización.

## Fases

- [x] **0. Vínculos de rentas** (D-018): cualquier renta de inversión con su activo, y reinversión en todas.
- [x] **1. Contrato:** [`dynamic-strategy-contract.md`](dynamic-strategy-contract.md), con reglas, ejemplos de
      referencia y migración.
- [x] **2. Motor:** recurrencia única, determinista y muestreable, con deuda, viabilidad y Net Worth.
      `functions/shared/plan/strategy-engine.js` (recurrencia y proyección), `strategy-assumptions.js`
      (hipótesis por clase) y `src/domain/financial/strategy-opening.js` (lectura del Financial Model). La regla de
      deudas sigue siendo única, en `debt-payoff-plan.js`.
- [x] **3. Retirement:** `useDynamicStrategy` → `buildRetirementPlan`. Incluye pensiones registradas,
      cupones e intereses vinculados, cuotas por deuda y acumulación no viable.
- [x] **4. Interfaz:** Settings, desglose anual y estados no viables en Strategy, Plan y Home; escenarios y Rules en
      versión 3. Monte Carlo ya usa la recurrencia nueva, porque la anterior se eliminó.
- [x] **5. Cierre:** migración v2 → v3 (`functions/scripts/lib/strategy-scenario-upgrade.mjs`) ensayada con documentos del
      contrato anterior: dry-run, aplicación, repetición y restauración idéntica.

## Criterios de aceptación

- El ahorro del mes 0 coincide con el de Home y cada mes concilia.
- Con volatilidad cero, Monte Carlo coincide con el determinista.
- No quedan `returnSources` de renta variable y fija, retorno efectivo, `resolveFreedInstallments` ni
  `calculateStrategyNetWorthFixedValues`.
- Los meses cerrados y los datos observados no cambian.
- No quedan `walkStrategyAssetPath`, `simulateAllocationStrategy`, `calculateStrategyNetWorthProjection`,
  `investment-returns.js` ni `strategy-projection.js`.

## Siguiente paso

Publicación, con autorización expresa y en el orden de
[`STRATEGY_SCENARIO_MIGRATION.md`](../../operations/STRATEGY_SCENARIO_MIGRATION.md#orden-de-publicación).
