# Progressive Financial Setup

## Estado

Fase 2 de [`../MVP_RELEASE_READINESS.md`](../MVP_RELEASE_READINESS.md) (FIN-01 incluido). Implementada
el 2026-12-13; pendiente de verificación visual en navegador y de las decisiones listadas al final.

## Objetivo

Ningún módulo ALIE es obligatorio. Worthward muestra toda la información financieramente válida
desde el primer dato introducido; el modelo completo es una posibilidad, no una obligación.

## Principio y comportamiento aprobado

| Datos conocidos                | Se muestra                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------- |
| Solo Assets o solo Liabilities | Financial Position (Net worth **parcial**, el lado desconocido en "—")       |
| Solo Income                    | Cost of Life con los ingresos; gasto, capacidad de ahorro y ratios en "—"    |
| Solo Expenses                  | Cost of Life con el gasto; Expense Tracker si existe la estructura necesaria |
| Cualquier combinación parcial  | Todo indicador cuyas entradas están disponibles                              |
| ALIE completo                  | Comportamiento y apariencia anteriores                                       |

## Contrato de disponibilidad (KPI, no card)

Implementado en `src/domain/financial/data-availability.js`. No recalcula fórmulas: decide qué
indicadores son mostrables y cuáles son "—".

- **Módulo conocido** (`isModuleKnown`): estado `ready` (tiene información o un importe) o
  `not-applicable` (setup completado sin categorías: el usuario declaró "ninguno"). `not-configured`
  y `empty` (categorías elegidas sin ningún importe ni ítem) son **desconocidos**.
- Valor cero explícito → `0`. Desconocido → "—". Métrica indefinida (denominador ≤ 0) → "—".
- **FIN-01:** `calculateSavingsRatePercent`, `calculateCostOfLifeRatioPercent`,
  `calculateSafetyCoverageMonths` y `calculateFundedYears` devuelven `null` con denominador no
  positivo. Un numerador cero con denominador válido sigue siendo `0`.

| Indicador                      | Requiere                                           |
| ------------------------------ | -------------------------------------------------- |
| Financial Position / Net worth | Assets **o** Liabilities (parcial si falta uno)    |
| Ingresos (Cost of Life)        | Income                                             |
| Coste de vida                  | Expenses (independiente de Income)                 |
| Capacidad de ahorro y ratios   | Income y Expenses; los ratios, además, ingreso > 0 |
| Safety coverage / Funded years | Assets y Expenses (> 0)                            |
| Plan summary                   | Cualquier dato de posición o flujo                 |
| Expense Tracker                | Estructura de Expenses (`setupCompleted`)          |
| Quick Links                    | Siempre (son navegación)                           |

## FinancialSetupCard

Guía informativa. El progreso no desbloquea nada, no impone orden, se puede **minimizar** y
recuperar (preferencia por dispositivo y workspace, `localStorage`; sin cambios de esquema) y
desaparece cuando los cuatro módulos son conocidos. El texto refuerza que se puede empezar con
estimaciones.

## Restricciones eliminadas

- `financialPositionReady`, `cashFlowReady` y `setupComplete` de `WorkspaceDashboardPage` (exigían
  Assets **y** Liabilities, Income **y** Expenses, y los cuatro para Plan/Tracker/Quick Links).
- Valores forzados a `0`/"0 %" por la card Cost of Life con datos ausentes.
- "0 years" / "0 months" por Funded years y Safety coverage sin coste de vida.

## Requisitos conservados

- Expense Tracker requiere la estructura de Expenses (categorías y ítems existentes).
- Strategy y escenarios guardados requieren Pro (entitlement), sin cambios.
- La activación del seguimiento de milestones sigue siendo una confirmación explícita del usuario
  (`milestoneTracking`), no depende del progreso ALIE.
- Rules, callables y permisos no cambian.

## Validación realizada

- `test/domain/financial/data-availability.test.js`: las 16 combinaciones ALIE, estados de módulo
  canónicos, ceros explícitos frente a desconocidos, reactividad al añadir/eliminar datos.
- `test/domain/financial/position-metrics.test.js`: `null` frente a cero real (FIN-01).
- `test/domain/milestones.test.js`: safety/freedom sin coste de vida (`currentValue: null`,
  `relevant: false`).
- Verificación visual desktop/mobile: **pendiente**, a cargo del usuario.

## Decisiones pendientes y límites conocidos

1. **Cero explícito frente a desconocido.** El contrato persistido no distingue un `manualValue: 0`
   creado por defecto de un cero tecleado. Se resuelve a nivel de módulo (un módulo con categorías
   elegidas pero sin ningún importe es desconocido; "ninguno" explícito es conocido). Una distinción
   por categoría exigiría un campo persistido (p. ej. `confirmed`) y se propondrá antes de tocar el
   contrato. Para los ceros de Quick start existe `valuePending` (ver
   [`../../DECISIONS.md`](../../DECISIONS.md)).
2. **Ámbito.** La disponibilidad es del workspace, no del miembro: el valor mostrado sí respeta el
   scope; un miembro con 0 en un módulo conocido muestra `0`.
3. **Plan summary parcial:** resuelto. Solo muestra resultados con Income y Expenses conocidos; "Add financial data" lleva a Income o a Expenses.
4. **Páginas Progress / What If / Strategy / Plan** ya no estaban condicionadas por ALIE; solo se
   corrigieron las métricas indefinidas (Years funded, milestones).
