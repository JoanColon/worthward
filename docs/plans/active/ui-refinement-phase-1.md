# UI refinement — Phase 1

## Estado

Fase reabierta el 4 de diciembre de 2026 tras detectar desviaciones visibles frente a los PNG de
referencia. La primera corrección de fidelidad se aplicó a Home. El 5 de diciembre de 2026 se
implementó `references/ui-refinement/PROMPT_CODEX.md` (level 1 V3 + level 2): overview compartido
con container query, selector Annual / Monthly único en Income y Expenses, barras de distribución de
nivel 2 y listado `.financial-list` común. Lint (salvo un archivo preexistente), tests y build pasan.
La fase sigue abierta hasta revisar las diez rutas con datos reales (fixture demo no disponible).

## Objetivo

Consolidar el sistema visual Modern Wealth y aplicarlo al Dashboard, las cuatro vistas financieras
de nivel 1 y sus vistas de categoría de nivel 2, sin cambiar comportamiento, datos, fórmulas,
permisos ni navegación.

## Contexto y evidencia

- Dirección aprobada: `references/ui-refinement/` (solo consulta).
- Contrato visual vigente: [`docs/DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md).
- Arquitectura y validación: [`docs/ARCHITECTURE.md`](../../ARCHITECTURE.md) y
  [`docs/TESTING.md`](../../TESTING.md).
- La composición existente ya centraliza buena parte del trabajo en `AppCard`, `AppPageHeader`,
  `FinancialKpiOverview`, `FinancialCategoryOverviewCard`, `FinancialCategoryBreakdown` y los
  componentes del Dashboard.

## Alcance

- Tokens, variables Quasar, paletas de gráficos y colores estables de categorías de gastos.
- Componentes compartidos necesarios para Home, nivel 1 y nivel 2.
- Dashboard del workspace, Assets, Liabilities, Income, Expenses y todas sus categorías.
- Comprobación transversal de consumidores de componentes compartidos.
- Documentación del sistema implementado y evidencia visual antes/después.

## Fuera de alcance

No se rediseñan específicamente Progress, Strategy, What If, Investments, Milestones, Expense
Tracker, modelos de nivel 3, onboarding, Settings, Account, Pro ni landing. Tampoco se modifican
motor financiero, persistencia, Firebase, autorización, billing o rutas.

## Requisitos y decisiones aprobadas

- Vue y Quasar conservan la funcionalidad; los HTML y PNG solo definen la dirección visual.
- Mobile mantiene KPI principal a la izquierda y secundarios a la derecha en nivel 1.
- Desktop conserva grids, breakpoints, anchuras y navegación actuales.
- Nivel 2 integra el KPI y su información complementaria en la tarjeta del gráfico.
- Cost of Life usa tres KPI equivalentes, divisores y una barra de gasto/capacidad de ahorro.
- Los colores de gastos se resuelven por ID persistido y ofrecen fallback para `other`.

## Dependencias y riesgos

- Las capturas completas requieren un demo local sembrado y un usuario del Auth Emulator.
- Cambiar tokens y `AppCard` puede afectar pantallas fuera de alcance; se revisarán sus principales
  consumidores antes de cerrar.
- Los colores propuestos para categorías necesitan variantes oscuras cuando se usen como texto.
- Valores largos, negativos, ingresos nulos y déficit requieren validación visual explícita.

## Fases

1. Auditoría y capturas base.
2. Tokens, paletas y componentes compartidos.
3. Dashboard y Cost of Life.
4. Nivel 1.
5. Nivel 2.
6. Revisión transversal, responsive y accesibilidad.
7. Documentación, lint, tests y build.

## Tareas pendientes

- [ ] Guardar capturas base de las diez rutas en mobile y desktop (fixture demo no disponible).
- [x] Inventariar colores hardcoded, alturas y espaciados duplicados del alcance.
- [x] Implementar paleta, geometría, spacing y temas de gráficos/categorías.
- [x] Refinar Home y Cost of Life.
- [x] Refinar nivel 1 mediante componentes compartidos.
- [x] Refinar nivel 2 mediante componentes compartidos.
- [x] Revisar por código consumidores fuera de alcance que heredan cambios globales.
- [x] Actualizar `docs/DESIGN_SYSTEM.md`.
- [x] Ejecutar lint, tests y build.
- [x] Implementar level 1 V3 y level 2 según `PROMPT_CODEX.md` (5 de diciembre de 2026).
- [x] Selector Annual / Monthly único por pantalla en Income, Expenses y sus categorías.
- [x] Validar componentes compartidos en `/design-system` a 360, 390, 430, 844×390, 1024 y 1440 px.
- [ ] Comparar cada ruta incluida directamente con su PNG, no solo con el sistema de tokens.
- [x] Corregir la composición de Home señalada en `home-top.png`.
- [ ] Guardar capturas finales y registrar diferencias justificadas (fixture demo no disponible).

## Criterios de aceptación

- Home y niveles 1/2 reproducen la jerarquía aprobada con datos y acciones reales.
- No se elimina información, estado condicional, edición, gating Pro o protección demo.
- Colores, spacing, radios, tipografía y gráficos proceden de una fuente compartida.
- Se revisan 360, 390, 430, landscape, tablet y desktop, con capturas principales a 390 y 1440.
- `npm run lint:check`, `npm test` y `npm run build` terminan correctamente o se documenta el fallo.

## Cuestiones abiertas

- El fixture `worthward-demo-10y.json` citado por la evidencia histórica ya no existe en la ruta
  local documentada y no está versionado. No se accedió a producción ni se recreó el dataset
  financiero solo para producir capturas.
- `quasar dev` agota los file watchers del entorno (`EMFILE`). El modo polling evita el error, pero
  no llegó a publicar el servidor durante la ventana de validación.
- La sesión local ya abierta permitió revisar visualmente rutas representativas con datos, pero no
  sustituye la matriz reproducible de 360, 390, 430, landscape, tablet y 1440 px.

## Divergencias justificadas respecto a las referencias (5 de diciembre de 2026)

- Expenses nivel 1 conserva el chip Tracker de la cabecera. La nota "Applied this year" se retiró
  a petición del usuario (5 de diciembre de 2026); el importe aplicado sigue en Planning (Monthly). El overview usa la etiqueta neutra "Cost of Life" en
  lugar de "Annual expense estimate", incompatible con Monthly.
- Expenses nivel 2 conserva el layout funcional de Planning (expansiones, toggles de tracking
  existentes, archivados, breakdown); no se copia el aviso ni la lista de la maqueta. El overview usa
  "Category cost", "Cost by subcategory" y muestra "% of total Expenses" bajo el KPI.
- En nivel 2 de Expenses el icono de cabecera mantiene el color de la categoría por ID; las barras
  usan el rojo semántico de familia como en la maqueta.
- El badge de scope de miembro se retira del overview de nivel 1: el selector global de la cabecera
  ya lo muestra.
- El quick edit de Income edita siempre el importe anual aunque se muestre Monthly (antes, en mobile,
  editaba el valor mensual mostrado). Corresponde a "no cambio de frecuencia de edición".
- El breakpoint de composición sigue el ancho de la card (40rem) en lugar de 900 px de viewport;
  844×390 usa por tanto la composición desktop, como permite el README de level-2.
- El selector de periodo mide 40 px de alto total, idéntico al de Home; no alcanza 44 px.
- Labels de nivel 2 de Assets ("Total") y Liabilities ("Total") se mantienen sin cambiar copy.

## Validación ejecutada (5 de diciembre de 2026)

- `npm test`: 72 archivos pasaron, uno omitido; 551 tests pasaron y 11 se omitieron. Incluye
  `test/utils/flow-period.test.js` (periodo, invariancia de porcentajes, barra única al 100%, total
  inválido, negativos).
- `npm run build`: correcto; permanece el warning existente de chunks grandes.
- `npm run lint:check`: Prettier falla solo en `src/pages/PlanPage.vue` (preexistente, fuera de
  alcance). ESLint de la SPA y lint de Functions pasan ejecutados por separado. Se formatearon
  `AssetCategoryPage.vue` y `LiabilityCategoryPage.vue`, que estaban en el diff.
- Navegador (Chrome headless, `/design-system`): sin overflow horizontal a 360, 390, 430, 844×390,
  1024 y 1440 px, en Annual y Monthly; composición apilada < 40rem de card y en dos columnas por
  encima. No se capturaron rutas con datos: requieren emuladores y el fixture demo ausente.
- No verificado en navegador: rutas reales con datos, scopes por miembro, demo, Pro, importes > 1M
  en filas reales y drawer de desktop a 1024 px.

## Validación anterior (4 de diciembre de 2026)

- `npm test`: 67 archivos pasaron, uno omitido; 509 tests pasaron y 8 se omitieron.
- `npm run build`: build SPA correcto; permanece el warning existente de chunks mayores de 500 kB.
- `npm run lint:check`: Prettier avisa de cuatro archivos preexistentes fuera del diff de esta fase
  (`AssetCategoryPage.vue`, `LiabilityCategoryPage.vue`, `PlanPage.vue` y
  `WorkspaceDashboardPage.vue`). El check dirigido de todos los archivos modificados, ESLint de la
  SPA y el lint de Functions pasan por separado.
- Revisión visual: `/design-system` en desktop; Home, Assets, Expenses, Investments y Housing en
  viewport Pixel 9 Pro de 427 px. Se corrigió además el montaje independiente de
  `DesignSystemPage`, que usaba `QPage` sin un `QLayout` ancestro y no podía renderizar.

## Siguiente paso

Reponer un fixture demo local aprobado, sembrar los emuladores y completar la matriz de capturas de
las diez rutas (Annual/Monthly, scopes, demo, Pro, valores largos) antes de cerrar y mover el plan a
`completed/`.
