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
  themes/_expense-categories.scss  paleta del dominio de gastos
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

Las variantes oscuras (`primary-dark`, `success-dark`, `danger-dark`, `purple-dark` y
`warning-dark`) se usan cuando el color funciona como texto y la variante base no alcanza WCAG AA.
Las variantes suaves solo aportan contexto semántico a iconos, estados o selecciones; no crean una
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

### Espaciado y geometría

La escala canónica es `--space-1` a `--space-10`, en múltiplos de 4 px. En mobile la página usa 12
px laterales y las cards 16 px internos; en desktop la página usa 16–28 px y las cards hasta 24 px.
El responsable del espacio es el contenedor que compone los elementos: no se suman padding del
padre, `q-card-section`, margen del hijo y `gap` para expresar una única separación.

- card a card: 12 px mobile, 16–24 px desktop;
- icono a título: 12 px;
- título a subtítulo: 4 px;
- header a contenido: 16 px mobile, 20 px desktop;
- KPI a gráfico: 16 px mobile, 20–24 px desktop;
- elementos relacionados: 8 px;
- filas: 12–16 px verticales y objetivo táctil mínimo de 44 px.

Las cards principales usan radio de 16 px, borde `--color-line` y sombra discreta. Los radios de 8 y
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

Un componente puede justificar un breakpoint local por su contenido. Desktop y mobile conservan los
mismos roles; las media queries adaptan estructura, wrapping, tablas, formularios y gráficos.

## Componentes compartidos

- `AppPageHeader`: título de ruta, subtítulo, back, acciones y acceso contextual a Learn.
- `AppCard`: superficie, padding, heading, icono y acciones. `tone` cambia acentos, no inventa otra
  jerarquía de cards.
- `AppConfirmDialog`: confirmación, sizing, cancelar/cerrar y loading.
- `AppFormDialog`: card, form, body scrollable y footer de acciones; el dominio conserva estado.
- `AppPeriodSwitch`: selector segmentado pequeño; no sustituye navegación con tabs.
- `AppEmptyState`: estado vacío y acción contextual.
- `FinancialKpiOverview`: composición KPI/chart responsive.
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

## Gráficos

`src/config/chart-theme.js` contiene roles y paletas que ECharts no puede leer desde Sass. Una serie
puede tener color local si codifica una categoría propia. Ejes, tooltips y valores deben usar las
utilidades de formato y soportar valores largos/negativos.

Nivel 1 usa donuts de composición con leyenda visible. Mobile coloca KPI principal a la izquierda,
secundarios a la derecha y el donut debajo; desktop agrupa KPI a la izquierda y gráfico/leyenda a la
derecha. `FinancialKpiOverview` y `FinancialOverviewCard` son los puntos de reutilización.

Nivel 2 usa `FinancialCategoryOverviewCard`: header, KPI de 32–36 px, información complementaria y
barras horizontales en una sola superficie. Cada fila de barra muestra label e importe encima de
un track de 9–11 px. `FinancialCategoryBreakdown` calcula únicamente proporciones de presentación;
los importes y totales proceden del motor y stores existentes.

Cost of Life presenta Available income, Cost of Life y Savings capacity con la misma jerarquía,
divisores sutiles y una barra de composición. La proporción se deriva de `costRatio` y `savingsRate`
canónicos; la representación se acota visualmente sin alterar valores, y contempla ingresos cero,
déficit y tasas negativas.

## Patrones de páginas financieras

Las páginas de nivel 1 reutilizan `AppPageHeader`, `FinancialOverviewCard`, `AppPeriodSwitch` y el
listado financiero de `financial-overview-list`. La cabecera de tabla queda fuera de la superficie
de filas; cada fila conserva navegación, quick edit, menú, estado demo y gating vigente.

Las páginas de nivel 2 reutilizan `FinancialCategoryOverviewCard` y las composiciones de detalle de
`_mixins.scss`. No crean una card independiente para el total. Los detalles de Expenses reciben el
color mediante ID y las acciones de tracking conservan su frontera funcional.

Desktop mantiene navegación lateral, grids, anchuras máximas y breakpoints existentes. Mobile
mantiene la navegación inferior y safe areas; la acción central de Tracker puede estar destacada,
pero su label solo adopta el estado activo cuando la ruta actual es Tracker.

## Terminología

- **Cost of Life**, no “Cost of Living”, para el modelo de gastos.
- **Available income** es ingreso disponible; **savings capacity** es lo restante tras Cost of Life.
- **Net worth** es assets menos liabilities.
- **Wealth creation** describe el cambio; **wealth composition**, la composición.
- **Financial freedom** usa años de Cost of Life cubiertos por riqueza invertible.
- Categorías: **Cash & savings**, **Investments** y **Debt**.

Todo texto visible usa Vue I18n. La interfaz actual solo contiene `en-US`.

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
Incluye valores largos, negativos, ingresos cero, empty states, scopes por miembro, demo y Pro. No
existe regresión visual automatizada; no afirmes equivalencia exacta sin capturas.
