# Sistema de diseño

Worthward usa Quasar como base y una capa pequeña de semántica visual propia. El objetivo es una
interfaz financiera clara, calmada y consistente, no reemplazar Quasar con otra librería.

## Arquitectura SCSS

```text
src/css/
  app.scss                         manifiesto global
  quasar.variables.scss            tokens de build de Quasar
  foundation/
    _tokens.scss                   custom properties runtime
    _breakpoints.scss              breakpoints Sass canónicos
    _typography.scss               roles tipográficos globales
    _base.scss                     fundamentos del documento
  components/                      contratos visuales compartidos
    _app-card.scss                 card base, cabecera, pie y tonos (AppCard)
    _buttons.scss                  sistema de botones sobre `q-btn`
    _quasar-overrides.scss         campos, menús, diálogos, AppBottomSheet y teclado móvil
    _breakdown-config.scss         configuradores de desglose (`config-*`)
    _financial-form.scss           formularios ALIE y de modelo, vínculos y `app-separator`
    _financial-progress.scss       barra de progreso y distribución (`.financial-progress`)
    _inline-edit.scss              edición inline (InlineValueEdit)
    _projection-values.scss        cifras de proyección de Your Strategy y Retirement
    _monte-carlo.scss              diálogos de Monte Carlo
    _milestone-tones.scss          acentos por familia de milestone
    _learn-lesson.scss             cabecera, icono y card de simulación de las lecciones de Learn
    _page-state.scss               estado centrado de página (`app-page-state`)
    _asset-chart-card.scss         card de gráficos de Investments (asignación y dividendos)
    _member-avatar.scss            avatar de miembro
    _financial-overview.scss       overview de nivel 1/2 (FinancialKpiOverview)
    _financial-list.scss           listados editables de nivel 1/2 (.financial-list)
    _financial-settings.scss       ajustes financieros por pestañas (Your Strategy y Retirement)
  _mixins.scss                     patrones financieros reutilizables
```

`app.scss` debe seguir siendo un manifiesto. La composición específica permanece en estilos scoped
del componente. Usa módulos Sass con namespace; no muevas CSS a global solo para acortar un archivo.

## Tokens

Usa custom properties de `_tokens.scss` para decisiones compartidas:

- marca y superficies: `--color-primary`, `--color-page`, `--color-surface*`;
- texto y bordes: `--color-ink*`, `--color-copy`, `--color-muted`, `--color-line*`;
- roles financieros: `--color-financial-assets`, `liabilities`, `income`, `expenses`;
- spacing: `--space-1` a `--space-10`;
- composición: paddings de página/card, gaps e icon sizes.

No uses el color de una categoría para cambiar el significado de un resultado. Positivo/negativo es
semántica financiera; categorías y series de charts pueden conservar paletas categóricas.

### Paleta Modern Wealth

| Rol      | Valor     | Uso principal                              |
| -------- | --------- | ------------------------------------------ |
| Ink      | `#172B40` | Títulos, KPI y contenido de máxima fuerza  |
| Primary  | `#345F8D` | Interacción, foco y capacidad de ahorro    |
| Positive | `#25866F` | Assets, income y resultados positivos      |
| Negative | `#BB6268` | Liabilities, Cost of Life y valores débito |
| Purple   | `#8271B8` | Milestones y series moradas                |
| Page     | `#F4F6F8` | Fondo de página                            |
| Surface  | `#FFFFFF` | Cards, controles y filas                   |
| Copy     | `#52677C` | Texto secundario                           |
| Muted    | `#607387` | Caption y metadatos                        |
| Line     | `#E1E6EB` | Bordes y divisores                         |

Las variantes oscuras (`primary-dark`, `success-dark`, `danger-dark` y `warning-dark`) se usan cuando el color funciona como texto y la variante base no alcanza WCAG AA.
`app-tone-negative` y `.text-negative` (Delete, errores de campo) usan `danger-dark`; los fondos e iconos de
categoría conservan la base. Las variantes suaves solo aportan contexto semántico a iconos, estados o selecciones; no crean una
segunda jerarquía de cards.

Los roles financieros son estables: Assets e Income usan verde; Liabilities y Expenses usan rojo;
savings capacity e Investments usan azul; debt repayment usa ocre; Milestones usa morado. La
interacción continúa siendo azul aunque el contenido tenga otro tono financiero.

### Categorías de Expenses

`src/config/chart-theme.js` expone `EXPENSE_CATEGORY_COLORS`, indexado por el ID persistido. La misma
identidad se usa en overview, detalle y Tracker:

| ID                    | Color     |
| --------------------- | --------- |
| `housing`             | `#6475A0` |
| `transportation`      | `#518EB9` |
| `food`                | `#C18A32` |
| `utilities`           | `#647D8E` |
| `healthcare`          | `#42968C` |
| `debt`                | `#BB6268` |
| `personal`            | `#8271B8` |
| `leisure`             | `#64966B` |
| `travel`              | `#AD789F` |
| `education_childcare` | `#5799AC` |
| `other`               | `#8291A0` |

No se derivan IDs desde labels traducidas. Cualquier categoría adicional usa el fallback `other`.

### Categorías de Assets, Liabilities e Income

`ASSET_CATEGORY_COLORS`, `LIABILITY_CATEGORY_COLORS` e `INCOME_CATEGORY_COLORS` también se indexan por
ID persistido y se resuelven con `financialCategoryColor(domain, id)`, que aplica el fallback del
dominio. El mismo color identifica la categoría en el donut y en el icono de su fila de nivel 1.

| Dominio     | Asignación                                                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Assets      | `real_estate` #25866F, `investment` #345F8D, `cash` #42968C, `business` #8271B8, `vehicle_valuable` #5799AC, `other` #64966B              |
| Liabilities | `mortgage` #BB6268, `car_loan` #C18A32, `student_loan` #AD789F, `personal_loan` #8271B8, `credit_card_debt` #98464E, `other_debt` #93651F |
| Income      | `employment` #25866F, `business` #42968C, `rental` #345F8D, `investments` #8271B8, `pensions_benefits` #5799AC, `other` #8291A0           |

Las barras de nivel 2 no usan estos colores: usan el color semántico de familia (verde para Assets e
Income, rojo para Liabilities y Expenses).

### Espaciado y geometría

La escala canónica es `--space-1` a `--space-10`, en múltiplos de 4 px. En mobile la página usa 12
px laterales y las cards 16 px internos; en desktop la página usa 16–28 px y las cards hasta 24 px.
El responsable del espacio es el contenedor que compone los elementos: no se suman padding del
padre, `q-card-section`, margen del hijo y `gap` para expresar una única separación.

- card a card: 12 px mobile, 16–24 px desktop;
- icono a título: `--card-header-gap` (12–16 px);
- título a subtítulo: 4 px;
- header a contenido en `AppCard`: `--card-gap` (12–20 px); en los overviews, 16 px;
- KPI a gráfico: 16 px mobile, 20–24 px desktop;
- elementos relacionados: 8 px;
- filas: 12–16 px verticales y objetivo táctil mínimo de 44 px.

El ancho máximo del contenido es común a las páginas del workspace: 80rem
(`--content-max-width`), aplicado con el mixin `financial-shell`. Los formularios de una columna
(Setup, Account) pueden ser más estrechos. Ninguna otra página define su propio `max-width`.

Quasar reserva la altura de la navegación inferior en `q-page-container`: `--page-bottom-padding` y las páginas
solo definen el margen tras el último contenido, sin sumar `--mobile-nav-height` ni el safe area.

Las cards principales usan radio de 16 px, borde `--color-line` y sombra discreta (mixin `dashboard-card`, también
en los modelos de Cash, Real Estate y Mortgage). Los radios de 8 y
12 px pertenecen a iconos y controles secundarios. La información descriptiva se separa con
espacio o divisores, no mediante cards anidadas.

## Tipografía semántica

Usa roles globales, sin recrearlos en scoped CSS:

- página: `app-page-title`, `app-page-title--hero`, `app-page-subtitle`;
- secciones/cards: `app-section-title`, `app-section-label`, `app-card-title`, `app-card-subtitle`;
- KPIs: `app-kpi-label`, `app-kpi-value`, `app-kpi-value-secondary`, `app-kpi-supporting`;
- resultados: `app-tone-positive`, `app-tone-negative`, `app-result--negative`;
- filas/tablas: `app-row-title`, `app-row-value`, `app-table-header`;
- copy: `app-body`, `app-caption`.

Sentence case es el valor predeterminado. Solo `app-section-label` usa uppercase intencional.

## Breakpoints

Importa `src/css/foundation/_breakpoints.scss`:

- `$xs-max`: 599 px;
- `$sm-max`: 699 px;
- `$content-compact-max`: 760 px;
- `$md-max`: 899 px;
- `$desktop-min`: 1024 px.

Otros: `$overview-stack-max` (749 px). Los componentes importan el módulo (`@use '@/css/foundation/breakpoints' as bp;`) y escriben `bp.$xs-max`, `bp.$md-max + 1px`, etc.; un valor que coincide con un token no se escribe en px. Los breakpoints locales sin token (p. ej. 360, 420, 480, 520, 800, 850, 1300, 1440) son excepciones por contenido. El corte de 900 px pasó a `$md-max + 1px` (899 px; diferencia de 1 px).

Un componente puede justificar un breakpoint local por su contenido. Desktop y mobile conservan los
mismos roles; las media queries adaptan estructura, wrapping, tablas, formularios y gráficos.

## Componentes compartidos

Patrones consolidados (CSS-04): `app-page-state`, `app-info-copy`, `app-separator`, `.financial-progress` (también para barras de distribución) y `AppConfirmDialog`, que reutiliza el mixin `financial-simple-dialog`. `/design-system` los muestra junto con inputs, `AppFormDialog`, `AppBottomSheet`, `ProFeatureGate` y un gráfico de líneas.

- `AppPageHeader`: título de ruta, subtítulo, back, acciones y acceso contextual a Learn.
- `AppCard`: superficie, padding, heading, icono y acciones. Una card que es un único desplegable usa
  `app-card__expansion-header` en su cabecera, que no suma su altura al padding (Detailed results). `tone` cambia acentos, no inventa otra
  jerarquía de cards.
- `AppConfirmDialog`: confirmación, sizing, cancelar/cerrar y loading.
- `AppBottomSheet`: única implementación de bottom sheet. Bottom sheet bajo `sm` (600px) y card
  centrada desde `sm`, con título y cierre fijos; bajo `sm` se cierra también deslizando hacia abajo el asa o la cabecera
  (no el cuerpo, que conserva su scroll; `persistent` lo bloquea), cuerpo con
  scroll, slot `actions` fijo, safe area inferior y `persistent` mientras guarda. `width` solo afecta
  a la card centrada. No uses `q-dialog position="bottom"` directamente. Learn es sheet bajo `sm` y
  panel lateral derecho desde `sm`.
- `MemberAvatar`: única representación de un miembro (iniciales sobre color, nunca la fotografía de
  perfil). La paleta son los tokens `--avatar-<id>-background` / `--avatar-<id>-text`, un par con
  contraste AA por cada ID de `AVATAR_COLORS` (`functions/shared/workspaces/member-avatar.js`, que
  también valida y deriva iniciales). `getWorkspaceMembers` entrega el avatar ya resuelto. El icono
  de grupo de All members / Shared usa la clase `member-avatar` sin color. `MemberAvatarDialog` lo
  personaliza desde Workspace Setup.
- `AppFormDialog`: card, form, body scrollable y footer de acciones; el dominio conserva estado.
  `subtitle` muestra el contexto bajo el título (`app-card-subtitle`) y el slot `leading` aloja una
  acción previa al título, como volver en una navegación interna.
- `AppPeriodSwitch`: selector segmentado; no sustituye navegación con tabs. `size="large"` es el
  selector Annual / Monthly aprobado en Home y el único usado en Income, Expenses y sus categorías.
- `AppEmptyState`: estado vacío y acción contextual.
- `FinancialKpiOverview`: composición KPI/chart responsive con slot `period`; base de
  `FinancialOverviewCard` (nivel 1) y `FinancialCategoryOverviewCard` (nivel 2).
- `AssetReturnItem` y `AssumptionRow` (`src/components/financial/`): clase de activo desplegable con su
  rentabilidad neta y fila de hipótesis (enlazada, propia con restauración, o solo lectura). Los usan
  Your Strategy y Retirement con `_financial-settings.scss`; iconos y tonos de cada clase salen de
  `src/config/investment-types.js`. No crees otra variante para ajustes de rentabilidad.
- `ModelParametersCard` (`src/components/financial/`): card desplegable «Model parameters» de Cash, Real Estate y los
  préstamos amortizables (icono, título, resumen y formulario en el slot). El formulario usa `financial-form-grid`,
  `dialog-field` y `financial-form-actions`. Las páginas de modelo se componen con `AppPageHeader`, `AppCard` para el
  KPI (`app-kpi-*`) y para el gráfico (título, subtítulo y `StrategyHorizonSwitch` en `actions`).
- `ScenarioActions` (`src/components/financial/`): selector y gestión de escenarios guardados de Your Strategy y
  Retirement; el menú empieza por New scenario y `actions` decide el resto. En la cabecera va tras Financial
  assumptions (mixin `scenario-page-header`). Hasta 760 px (`useCompactLayout`) la cabecera solo conserva el selector:
  Assumptions pasa a `.app-card__footer`, el pie de acciones en columnas iguales de la primera card, junto a Allocation
  (Your Strategy) o Setup (`RetirementSetupSummary`, que abre el setup en un `AppBottomSheet`).
- `DetailedResults` (`src/components/financial/`): card desplegable de Your Strategy y Retirement con «Year by year»
  (slot) y «How it works» (`topics`).
- `MonteCarloDialog` (`src/components/financial/`): marco común de los Monte Carlo de Your Strategy y Retirement
  (cabecera, estado, «Detailed results» y «Simulation assumptions» cerrados, y footer). Dentro, `MonteCarloOutcomes`
  (selector Nominal / Today's money, P10, P50 destacado, P90 y `MonteCarloFanChart`), `MonteCarloProbability` y
  `MonteCarloPercentileTable`, con `_monte-carlo.scss`. El resumen abrevia importes (`formatSummaryCurrency`) y los
  exactos van en la tabla. Las probabilidades usan `formatProbability`, que nunca redondea a 0 % o 100 %.
- `.financial-list`: listado editable independiente de nivel 1 y 2 (`_financial-list.scss`).
- Record (Expense Tracker) agrupa las filas por categoría dentro de una única card
  (`financial-list__group--plain`): cabecera estática compacta (nombre en negrita) y filas
  `financial-list__row--sub` sin punto, alineadas con el texto de la cabecera y con peso regular. Solo
  hay divisor entre grupos. Una categoría simple es una fila con su icono. En `--sources`,
  `financial-list__chevron-slot` reserva la columna fija del chevron anterior a Planned y Tracked.
- `.financial-list--sources`: filas con dos importes seleccionables (`financial-list__source`,
  `aria-pressed`, borde y fondo suave `--color-blue-soft` más icono check, mismo tamaño en cualquier
  estado), categorías y subcategorías expandibles (`q-expansion-item` con `ExpenseSummaryGroupHeader`: icono
  y acento de categoría, importes agregados informativos, `financial-list__row--sub` / `--item` para la
  indentación; `__group`, `__chevron` y `--item` son las mismas reglas que usa Planning), todas contraídas al inicio y con una sola categoría y una sola subcategoría abiertas
  (`group`); los selectores viven solo en los ítems (`ExpenseSummaryItem`), con rejilla común para alinear Planned y Tracked,
  las filas no repiten la decisión en texto (los selectores la indican; las agrupaciones solo añaden
  "Mixed sources" cuando difieren), y en listas estrechas compactan padding y usan selectores de 44 px,
  y barra de cambios sin guardar (`financial-list__actions`, `financial-list__notice`). En listas estrechas (container
  query) los botones pasan bajo el texto con su etiqueta. Ocupa el ancho habitual de los containers
  de nivel 2. Usado por Monthly Summary, que lo precede de un `FinancialCategoryOverviewCard`
  (Effective expenses como KPI; Total planned y Difference como `metrics`; barras por categoría con
  `initialLimit` 3) calculado desde la previsualización local, de modo que las selecciones sin
  guardar actualizan KPIs y gráfico al instante. Ejemplo en `/design-system`.
- `FinancialLinkedItems` y `FinancialLinkIndicator`: sección «Linked items» de Settings (vincular,
  desvincular, abrir y, donde el formulario es dueño de la automatización, el toggle «Sync …» con
  confirmación) e indicador discreto en Overview. Los cuatro formularios financieros y
  `MortgageDetailPage` la usan; no se crean selectores de vínculo propios.
- `DashboardCard`: composición de compatibilidad construida sobre `AppCard`.

Componentes de ownership, posiciones, milestones y editores permanecen en sus dominios. Crea una
abstracción solo cuando dos o más callers compartan la misma responsabilidad estructural.

## Quasar y diálogos

Prefiere `q-btn`, `q-input`, `q-select`, `q-dialog`, `q-table` y `q-tabs` cuando basten. Conserva
`persistent`, fullscreen/bottom positioning, safe areas, scroll ownership y estados disabled/loading.
Limita `:deep()` a markup generado y bajo una raíz del componente.

Todo diálogo debe ofrecer una acción de cierre con icono y nombre accesible, además de cualquier
acción Cancel que corresponda. En formularios usa `AppFormDialog`: header y footer permanecen fijos,
el body asume el scroll y la altura sigue el viewport visual para que el teclado móvil no tape los
campos enfocados ni las acciones. Los diálogos específicos que no usen ese componente deben conservar
la misma estructura y respetar `--app-visual-viewport-height`.

### Edición de valores y teclado móvil

- **Valores simples** (importe o porcentaje de una fila, mes de `MonthlyAmountsTable`, asignación y
  rendimientos de Strategy) se editan inline con `InlineValueEdit`: el valor pasa a `q-input` en la
  misma fila, con foco automático y botones guardar/cancelar junto al input, siempre visibles y
  alcanzables con el teclado abierto. El estado de edición es independiente del foco: cerrar el
  teclado, perder el foco, pulsar fuera o abrir otro editor conservan el valor provisional (varios
  editores pueden estar abiertos a la vez). Solo guardan el botón de confirmación o Enter y solo
  cancelan el botón de cancelación o Escape; no hay autoguardado. No se usa `q-popup-edit` ni overlays. `SimpleValueEditor` es
  la variante monetaria. Guardar un valor sin cambios no emite escritura.
- **Formularios complejos** siguen en `AppFormDialog` / bottom sheets; no se convierten en inline.
- El teclado se adapta al dato: `inputmode="decimal"` para importes y porcentajes decimales,
  `numeric` para enteros, texto por defecto.
- La gestión del teclado es global y única (`src/boot/mobile-viewport.js` +
  `src/utils/keyboard-viewport.js`): no se añaden handlers por página o input. Calcula el inset con
  `visualViewport` y una altura base sin teclado, de modo que cubre tanto el modo overlay
  (iOS/Chrome) como el redimensionado nativo de la WebView Android; en ese segundo caso
  `--app-keyboard-inset` es 0 para no compensar dos veces. Mientras hay un campo editable enfocado
  y el teclado abierto, `.app-keyboard-open` oculta `.mobile-footer`.
- El campo activo debe quedar completamente visible: tras cada cambio de viewport y de foco se mide
  con `getBoundingClientRect()` frente al área útil (contenedor desplazable ∩ `visualViewport` ∖
  header/footer fijos), se desplaza solo el delta necesario y se vuelve a medir (máximo 4 pasos).

Los formularios ALIE (AssetForm, LiabilityForm, IncomeForm, ExpenseForm) comparten patrón, con
ExpenseForm como referencia: tabs Overview · Settings (Assets, Liabilities) u Overview · Monthly ·
Settings (Income, Expenses); header con título y subtítulo categoría · subcategoría (el selector solo
aparece cuando hay elección real); footer `FinancialFormFooter` (solo Cancel y Add/Save changes: las
acciones de gestión viven en la fila, ver «Acciones de gestión»). Las clases `.financial-form-*`
(`css/components/_financial-form.scss`) y `MonthlyAmountsTable` son la única fuente de layout; una
tab con asignación incompleta muestra el indicador `alert`.

En mobile (bajo `sm`) hay dos formatos de diálogo. El **centrado** es el de por defecto (formularios,
confirmaciones, detalles e historial): margen de `--dialog-mobile-margin` (12px), todo el ancho
restante, alto máximo del viewport visual menos ese margen y radio `--dialog-mobile-radius` (1rem).
Lo aplica una única regla global en `_quasar-overrides.scss`; los componentes no definen ancho, alto
ni radio propios para mobile. La **pantalla completa** (`maximized`) queda para los editores de
categorías, la tabla de amortización y los accesos rápidos. Desde `sm`, Quasar limita los diálogos no
maximizados a `max-width: 560px`, salvo que la card declare `max-width`; el ancho por defecto de `AppFormDialog` (35rem) es ese límite.
El footer solo contiene Cancel (`outline`) y la acción principal, agrupadas en `.primary-actions`; no
lleva Delete, Archive ni Restore. Los avisos neutros dentro de formularios (modelo
vinculado, calendario pendiente) usan el mixin `form-notice`.

### Acciones de gestión

Toda acción de gestión de un elemento persistido (editar, desglosar, archivar, restaurar, eliminar)
vive en el menú `more_vert` de **su propia fila**, no en el formulario ni en botones sueltos. Pulsar la
fila abre o consulta, el chevron expande, el importe editable hace quick edit y el menú gestiona; el
menú no activa el click de la fila ni expande el grupo. `FinancialRowActions`
(`components/financial/`) solo presenta (orden, iconos, separadores, `disabled` con motivo,
accesibilidad) y emite el id elegido; la página decide qué acciones existen, sus restricciones, la
confirmación y la mutación. Sin acciones no renderiza menú. `FinancialCategoryRow` lo usa en el nivel 1
de Assets, Liabilities, Income y Expenses.

Orden común; el único separador divide las acciones de agrupación de las del ítem, porque el resto
actúa sobre el mismo elemento y forma un bloque (Delete se distingue por su color `negative`). Una fila de subcategoría abre con sus acciones de
agrupación (Add item, Break down into items, Continue breakdown) y, tras un separador, las del ítem
que muestra; después: **visualización y edición** (View details, Edit estimate,
Edit details, Open model), **estructura** (Add item, Break down, Continue breakdown, Restore item) y
**retirada** (Archive item, después Delete). Delete usa siempre `negative`; Archive es neutro. La
etiqueta nombra el alcance: Delete category, Delete subcategory (solo subcategorías con varios ítems;
una fila de un único ítem ofrece Delete item) y Delete item. Un Unclassified es un ítem más. Los
ítems archivados de Expenses ofrecen Restore item y Delete item desde su menú.

Archive, Restore y Delete se confirman siempre con `AppConfirmDialog` con su disposición por defecto
(Cancel a la izquierda, acción a la derecha, Delete `negative`), la única que ofrece el componente. Archive y Restore reutilizan `expenseLifecycleMessage`.
El backend sigue decidiendo si un gasto puede borrarse (tracking, revisión, vínculos); el motivo se
muestra con los patrones de error existentes y Delete nunca se convierte en Archive.

### Borradores y descarte

Un borrador local (formularios ALIE, configurador de Expenses, `BreakdownDialog`, Monthly Summary del Expense Tracker, selección de
categorías) se descarta sin pedir confirmación: Cancel, la X, volver atrás y navegar a un ítem
vinculado cierran y desechan los cambios, y Save es la única acción que persiste. No se añaden
diálogos «Discard changes?», guards de cambios sin guardar ni comprobaciones de estado sucio para
decidir si cerrar. Solo se confirma una operación sobre datos ya persistidos (Delete de un
ítem, subcategoría o categoría, Archive, desactivar una categoría con datos). Retirar un ítem nuevo de un
borrador de breakdown no es un Delete: es una acción directa «Remove from breakdown» (icono `close`
con tooltip y etiqueta), sin confirmación ni escritura, y solo existe para ítems aún no guardados. Un borrador no debe depender de que el usuario
recuerde confirmarlo: si su pérdida resulta costosa, el diseño correcto es acotarlo, no advertirlo.

### Breakdown y estimación simple de A/L/I

En Progress · History, bajo `sm` el desglose de la categoría elegida se abre en `AppBottomSheet` (desde
`sm` sigue en la card bajo el gráfico); cerrarlo conserva la selección y el gráfico. El detalle de una
subcategoría es un diálogo centrado sobre él.

`BreakdownDialog` (`src/components/financial/`) es el único diálogo de desglose de Income, Assets y
Liabilities: cada sección aporta su formulario (slot, con la prop `draft` que oculta vínculos y
ownership heredados del origen), el importe de un ítem y su cálculo canónico; el texto sale de
`<sección>.breakdown.*`. `BreakdownSummary` presenta original, asignado, restante y total
(`periodic` distingue flujos anuales de posiciones). `useItemBreakdown` decide qué ítems son
desglosables: solo un Simple total o un residual (listo, vinculado, especializado o scope parcial), y
el menú de fila muestra Break down o Continue breakdown, con el motivo cuando está bloqueado. Captura
al abrir el diálogo el estado de la categoría que el usuario revisa y el servidor lo compara al
guardar; una confirmación de incremento se anula si el borrador cambia. `usePositionEstimate` implementa la edición rápida de la
estimación simple de Assets y Liabilities. En L1 de A/L/I y Expenses, una categoría simple abre su
formulario sobre L1 y una detallada abre L2; el ownership de un simple se edita en ese formulario.
Un residual vacío no se lista. La fila de categoría de L1 de Assets,
Liabilities e Income es `FinancialCategoryRow` (presentacional: el editor de valor entra por slot y la
página decide navegación, permisos y acciones); Expenses mantiene la suya.

## Milestones

`AchievementsPanel` define la identidad de cada familia una sola vez (`family--<id>`: `--family-color` y
`--family-soft`); filtro, cabecera, progreso, borde del hito y hoja de información la heredan. Hasta 760 px las familias
se funden en una galería continua de tres columnas. Ningún texto baja del rol `app-caption` (12 px).

## Gráficos

`src/config/chart-theme.js` contiene roles y paletas que ECharts no puede leer desde Sass. `_tokens.scss` es la fuente de verdad de los roles de color; `test/domain/chart-theme-tokens.test.js` falla si `CHART_COLORS` diverge. Los componentes DOM que necesitan el color de una categoría de gasto lo reciben por estilo en línea (`--tracking-color`) desde `EXPENSE_CATEGORY_COLORS`. Una serie
puede tener color local si codifica una categoría propia. Ejes, tooltips y valores deben usar las
utilidades de formato y soportar valores largos/negativos.

### Progress · Evolution

Selector de perspectivas compacto (2×2 en mobile, 4 columnas desde 761 px, 44 px de alto mínimo) y
una única card por perspectiva sin cards anidadas: cabecera con título directo, botón de información
(`q-menu`) y selector temporal; KPI neutro (verde/rojo solo en variaciones); gráfico integrado sin
contenedor; divisor y desglose con filas compactas (`financial-list__icon` redondo cuando hay icono,
indicador de leyenda de 10 px cuando identifica una serie). La metodología vive en el menú de
información; los avisos que cambian la lectura de los datos (cobertura, años incompletos o
estimados) permanecen visibles. `EvolutionChart` usa `containLabel`, tooltips confinados, sin
marcadores permanentes ni leyenda propia, y declara bajo el gráfico cuando el eje Y no empieza en
cero (waterfall y Years funded). Cost of Life & savings usa barras agrupadas por año; los años
proyectados o estimados usan relleno atenuado con borde discontinuo.

### Overview de nivel 1 y 2 (UI Refinement, level 1 V3 + level 2)

`FinancialKpiOverview` es la única superficie de overview. Su card es un container query
(`financial-overview`); la composición depende del ancho real de la card (incluido el drawer de
desktop y landscape), no del viewport:

- **Card < 40rem (mobile):** cabecera con icono de 36 px y título de 17 px; selector de periodo, si
  existe, a ancho completo debajo (12 px tras la cabecera, 16 px hasta el KPI); KPI principal
  centrado con su etiqueta debajo; secundarios en dos columnas, valor encima de la etiqueta y
  divisor vertical, a 16 px del principal; divisor horizontal de 1
  px (12 px arriba, 16 px abajo) antes del gráfico.
- **Card ≥ 40rem (desktop):** resumen a la izquierda (45%, mínimo 14rem) y gráfico a la derecha
  (55%) con divisor vertical y 24 px de separación; 20 px de padding vertical y 16 px entre cabecera
  y contenido; selector compacto de 200 px arriba a la derecha.

Tipografía de KPI: idéntica a "Your financial position" de Home mediante los tokens
`--font-size-hero-kpi*` (principal 38 px en mobile y `clamp(3rem, 5.7vh, 4.1rem)` en desktop;
secundarios 19 px y `clamp(1.5rem, 2.7vh, 1.85rem)`; etiquetas 14/15 px y 13/15 px). Home y los
overviews consumen los mismos tokens.

Padding de card: `--financial-card-padding` (16 px mobile, 24 px desde 900 px). Sin cards internas.

Nivel 1 (`FinancialOverviewCard`) usa el donut de `ExpenseBreakdownChart` en modo `embedded`: 128–152
px en mobile y 144–200 px en desktop, leyenda con wrap sin truncamiento y la expansión existente
"Show N more categories". Los porcentajes del donut proceden de `positiveCompositionShares`. Se
conservan todos los KPI reales: Financial assets/Real estate, Modeled monthly payments/Debt-to-assets,
Available income/Reinvested y Essential/Lifestyle. El scope de miembro se muestra en el selector de la
cabecera global y no se repite en la card.

Nivel 2 (`FinancialCategoryOverviewCard`) reparte la card ancha en un tercio para el KPI y dos tercios
para la distribución, con 16 px de padding superior y 20 px inferior y 16 px entre cabecera y contenido. Las barras no
llevan título visible (el título queda como nombre accesible de la sección). Su línea de apoyo usa la escala de etiqueta del KPI de Home.
Muestra un único KPI con su línea existente (recuento de
elementos en Assets/Liabilities, "Monthly average" en Monthly) y `FinancialCategoryBreakdown`:
etiqueta completa encima, porcentaje a la derecha, track neutro `--color-chart-track` y barra de 7 px
(`--financial-distribution-bar-height`). `distributionShares` usa el total del motor como
denominador (nunca el máximo), mantiene una barra al 100% con un único elemento, no muestra
porcentajes sin un total positivo (estado vacío existente) y acota negativos solo en presentación. Por
defecto no hay límite de elementos; `initialLimit` muestra las N primeras barras y un toggle "Show N
more…" (Expenses nivel 2 usa 3). Los porcentajes ocultos siguen calculándose sobre el total. Expenses muestra "% of total Expenses" como
línea de apoyo bajo el KPI (precedida de "Monthly average ·" en Monthly) y conserva el acento de su
categoría en el icono de cabecera.

Cost of Life presenta Available income, Cost of Life y Savings capacity con la misma jerarquía,
divisores sutiles y una barra de composición. La proporción se deriva de `costRatio` y `savingsRate`
canónicos; la representación se acota visualmente sin alterar valores, y contempla ingresos cero,
déficit y tasas negativas.

## Patrones de páginas financieras

Las páginas de nivel 1 reutilizan `AppPageHeader`, `FinancialOverviewCard` y `.financial-list`: una
card independiente con título integrado ("Asset categories", …), cabecera de columnas, filas
compactas separadas por divisores interiores, icono de 34 px con el color de la categoría y acción de
edición de categorías centrada. Cada fila conserva navegación, quick edit, menú, estado demo y gating.

Las páginas de nivel 2 de Assets, Liabilities e Income usan la misma `.financial-list` sin título,
con iconos redondos (`financial-list__icon--round`) y la acción de añadir como última fila
(`financial-list__add`). Todos los estados de carga/error de página usan `app-page-state`, con el título en `app-section-title`.

Expenses nivel 1 sustituye "Edit categories" por "Add category" como `financial-list__add` (icono
`add`, alineado a la izquierda). Su cabecera solo contiene el chip Tracker; Manage tracking se abre
desde los menús de subcategoría y desde Tracker.

Manage tracking (`ExpenseTrackingManager`) usa `AppBottomSheet` (32 rem en desktop). Reutiliza `financial-list__row`, `--sub`, `--compact`, `__chevron` y `__dot` (neutro para
Unclassified) con el color de categoría de `financialCategoryColor`. Una categoría simple muestra un
toggle directo ("Category total"); una desglosada es un accordion de una sola categoría abierta, sin
toggle en la cabecera. El orden sigue a Planning, no al estado de tracking; los toggles guardan al
instante y desactivar pide una confirmación inline.

Expenses nivel 2 conserva la estructura funcional de Planning (subcategorías, ítems, expansiones,
residuales, archivados y menús) sobre las clases de `.financial-list`: cabecera de columnas
("Subcategory" / periodo, sin unidad bajo cada importe), iconos redondos con el acento de la
categoría, `financial-list__copy`/`__amount` y "Add subcategory" o "Break down expenses" como
`financial-list__add`. Todas las filas comparten una rejilla (copy, importe, menú, chevron) para
alinear importes; los ítems de una subcategoría se sangran hasta la columna de texto. El subtítulo de
una fila de un solo ítem se omite si repite el nombre de la subcategoría o es su Unclassified. La
configuración se abre en un único `QDialog` con navegación interna, borrador común y footer estable;
no se encadenan diálogos. Dentro del configurador las subcategorías son filas con divisores (sin
cajas), los campos de estimación usan la geometría de `financial-dialog-field` y los totales muestran
el importe anual como valor principal y "Monthly average" como contexto secundario. El desglose en
ítems es inline: cada subcategoría seleccionada se expande en acordeón (una abierta a la vez, mismo
chevron que el nivel 2) con sus ítems, el "Unclassified" restante y dos acciones distintas: "Break down
into items" / "Continue breakdown" (consume la estimación de la subcategoría) y "Add item" (suma).
Plegar no descarta el borrador; ExpenseForm es la única vista interna y al volver restaura la
subcategoría abierta y el scroll. No existe vista de ítems separada ni botón Done.

Objetivos táctiles: filas, menús, quick edit y acciones de lista tienen 44 px. El selector de
periodo reproduce el de Home (40 px de alto total).

### Home · Expense Tracker summary

`ExpenseTrackerSummaryCard` (`AppCard compact`, ancho completo) es una única card responsive por container
query: ≥ 44 rem una fila (título con el mes como subtítulo, Tracked / Planned con divisor,
`.financial-progress` con porcentaje, Record expense y View tracker; sin registros no hay barra ni
texto y los KPIs se centran en el espacio libre); por debajo, composición vertical con KPIs en paralelo,
barra, divisor horizontal y acciones a izquierda y derecha. En mobile se ordena tras Cost of Life.

### Expense Tracker · Record

Título "Expense Tracker" sin breadcrumb; las pestañas Record/Summary comparten el selector de mes
(`ExpenseMonthMetric`, una única implementación en el slot `period` del overview: flechas
anterior/siguiente y menú propio de mes y año; no admite meses futuros). Usa un fondo uniforme
`--color-blue-soft`, texto e iconos `--color-primary` (hover `--color-primary-dark`, focus
`--color-primary-focus`) y la geometría `--segmented-*` sin segmento interior blanco ni sombra.

`ExpenseTrackingOverview` es `FinancialCategoryOverviewCard` (`tone="expenses"`): Recorded expenses
como KPI, Total planned y Remaining (Over budget cuando lo registrado supera el plan, `—` si hay
estimaciones desconocidas) como `metrics` y la distribución de lo registrado por categoría con
`initialLimit` 3.

`ExpenseTrackingPanel` es un único `.financial-list.financial-list--expenses` con título, cabecera de
columnas y una fila interactiva (`financial-list__row`, `role="button"`, Enter/Espacio) por
subcategoría, con icono redondo del color de su categoría vía `--financial-list-item-accent`. Pulsar
la fila abre el formulario de registro; el botón `list`, que detiene la propagación, abre el historial
(`ExpenseTrackingRecordsDialog`, también sin registros). En demo o sin registro posible, la fila abre
el historial.
`financial-list__progress` muestra Recorded / Planned (`financial-list__amount--inline`) sobre la barra
con su porcentaje. En listas estrechas (container query) el importe permanece a la derecha de la fila,
junto al `+` (`display: contents` sobre `__progress`), la barra con su porcentaje ocupa una segunda
línea y la cabecera de columna se oculta; sin presupuesto se muestra "No budget" bajo el importe y no
hay barra. Manage
tracking es la última fila (`financial-list__add`). Sin plan no hay barra ni porcentaje ("No budget").

`.financial-progress` (`_financial-progress.scss`) es la barra de progreso registrado/planificado:
mismo track y altura que las barras de distribución, azul por defecto y `--over` con el color de
peligro. El relleno se acota al 100% (`--financial-progress-value`) y el porcentaje mostrado puede
superarlo (`trackingProgress`).

### Periodo Annual / Monthly

Income y Expenses (nivel 1 y 2) tienen un único `AppPeriodSwitch size="large"` por pantalla, en el
slot `period` del overview. Controla todos los importes de flujo de la pantalla: KPI, secundarios,
filas, subcategorías e ítems. `useFlowPeriod` comparte el periodo en memoria entre estas pantallas
durante la sesión, sin persistencia, y `flowPeriodAmount` define Monthly como el importe anual del
modelo y año seleccionados dividido entre 12: no es gasto real de Tracker. Los porcentajes se calculan
siempre sobre valores anuales y son invariantes. "Monthly average" aparece bajo el KPI solo en
Monthly; la cabecera de columna cambia entre "Annual amount" y "Monthly average". Nivel 1 mantiene
la unidad `/ year` o `/ month` bajo cada importe; nivel 2 la omite porque la cabecera basta.

El quick edit de Income captura siempre el importe anual (`/ year`) aunque se muestre Monthly: el
periodo no cambia la frecuencia de edición ni persiste importes. Assets y Liabilities son stocks y no tienen
selector; las cuotas mensuales existentes conservan su unidad.

## Navegación principal

La navegación refleja el ciclo Home → Model → Tracker → Progress → Plan; Setup es una utilidad
secundaria. Drawer: Home, Financial model (grupo expandible con Assets, Liabilities, Income y
Expenses), Expense Tracker, Progress, Plan y, tras un divisor, Setup (oculto en demo). Footer mobile:
Home, Model, Tracker (central destacado), Progress, Plan; Setup solo está en el drawer. Model no
navega: abre `FinancialModelSheet`, un `AppBottomSheet` con las filas
`.financial-list__row` de los cuatro módulos, y aparece activo en cualquiera de sus rutas y detalles.
`src/config/financial-model.js` define rutas, iconos, acentos y claves i18n compartidos por drawer y
sheet.

Desktop mantiene navegación lateral, grids, anchuras máximas y breakpoints existentes. Mobile
mantiene la navegación inferior y safe areas; la acción central de Tracker puede estar destacada,
pero su label solo adopta el estado activo cuando la ruta actual es Tracker.

## Terminología

- **Cost of Life**, no “Cost of Living”, para el modelo de gastos.
- Las secciones de Plan se muestran como **Save more**, **Build wealth** y **Plan retirement**. En código,
  rutas y documentación conservan sus nombres internos: What If, Your Strategy y Retirement Sustainability.
- **Available income** es ingreso disponible; **savings capacity** es lo restante tras Cost of Life.
- **Net worth** es assets menos liabilities.
- **Wealth creation** describe el cambio; **wealth composition**, la composición.
- **Financial freedom** usa años de Cost of Life cubiertos por **Available Wealth** (patrimonio bruto,
  sin descontar deudas; no es patrimonio neto ni liquidez inmediata).
- Categorías: **Cash & savings**, **Investments** y **Debt**.

Todo texto visible usa Vue I18n. La interfaz actual solo contiene `en-US`. Una regla de ESLint (`vue/no-bare-strings-in-template`, en `eslint.config.js`) falla ante texto o atributos visibles literales en plantillas `.vue`; `/design-system` queda exenta y solo se admiten cifras, símbolos y la `G` de marca de Google. El texto con valores enriquecidos usa `<i18n-t>` con slots.

## Welcome y Worthward Learn

`WelcomeEntry` es la entrada para cuentas sin workspace: ofrece demo o creación, no un wizard
obligatorio. Debe reutilizar roles de página/card y mantener paridad funcional móvil/escritorio.

Worthward Learn es contextual. `src/learn/registry.js` decide qué rutas y categorías muestran el
control en `AppPageHeader`; `LearnPanel` presenta el contenido. Añadir un tema exige registro,
traducciones, componente si corresponde y tests del contexto. No expongas Learn globalmente sin una
decisión de producto.

## Validación

Para cambios visuales:

```bash
npm run lint:check
npm test
npm run build
```

Revisa `/design-system`, teclado, scroll de diálogos, loading/disabled y anchos 360, 390, 430,
844×390, 768, 1024 y 1440 px. Para Home y niveles 1/2 compara 390×844 y 1440×900 con las referencias.
`/design-system` incluye overview de nivel 1 con periodo, `.financial-list` y overview de nivel 2 con
un único elemento al 100% y estado vacío.
Incluye valores largos, negativos, ingresos cero, empty states, scopes por miembro, demo y Pro. No
existe regresión visual automatizada; no afirmes equivalencia exacta sin capturas.
