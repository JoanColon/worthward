# Producto Worthward

## Estado del documento

Referencia funcional vigente. Describe el producto implementado y sus principios aprobados; no es
un inventario de cada pantalla. Las propuestas anteriores se conservan en
[`archive/PRODUCT_VISION-legacy.md`](archive/PRODUCT_VISION-legacy.md) como historia no normativa.

## Propósito y posicionamiento

Worthward es un **Personal Finance Workspace**, no un tracker contable. Ayuda a responder:

1. ¿Qué poseo y qué debo?
2. ¿Cuánto cuesta realmente mi vida?
3. ¿Qué capacidad de ahorro tengo?
4. ¿Cómo afectan mis decisiones a mi futuro?
5. ¿Qué progreso estoy haciendo?

Su ciclo de aprendizaje es `Estimate -> Track -> Confirm -> Learn`. El producto debe seguir siendo
útil sin registrar cada transacción: el modelo financiero estimado es la base y el tracking mejora
su precisión.

## Principios funcionales

### Cost of Life

Cost of Life es la medida central de gastos. Se deriva de las definiciones y calendarios de gasto;
no debe existir un total anual manual paralelo. Alimenta capacidad de ahorro, seguridad financiera,
simulaciones, estrategia y progreso.

### Posiciones, flujos y tracking

- Activos y pasivos son posiciones observadas en un mes.
- Ingresos y gastos son flujos distribuidos en el calendario anual.
- Expense Tracker registra gasto real por periodo sin sustituir el modelo estimado.
- Reconciliar selecciona qué importe del mes se incorpora a los resultados; no debe contabilizar dos
  veces un mismo gasto.
- Invertir o transferir dinero no es Cost of Life.

Las fórmulas e invariantes se detallan en [FINANCIAL_ENGINE.md](FINANCIAL_ENGINE.md).

### Datos fuente y derivados

Los documentos de modelo son editables. El Financial Model es la única fuente de la situación
actual y del plan anual completo. `financialYears` solo conserva los meses registrados y el mes
abierto (nunca meses futuros); los meses cerrados preservan su estado y solo cambian mediante una
corrección histórica explícita. Progress compone el año actual con los registros hasta el mes abierto
más las estimaciones del modelo, con las posiciones vivas del modelo en el mes en curso (igual que el
Dashboard), y señala los ejercicios incompletos sin presentar sus totales
parciales como anuales. Las simulaciones guardan inputs y configuración, no sus resultados.

## Workspaces y colaboración

Un usuario puede pertenecer a varios workspaces. Cada workspace representa una economía personal o
compartida y toda lectura financiera se limita a él.

- `memberIds` determina membership.
- `members` conserva rol y perfil del miembro.
- El owner administra invitaciones y configuración sensible.
- Cada importe puede asignarse al conjunto o repartirse porcentualmente entre miembros.
- El scope de lectura permite ver el total o la participación de un miembro.

La autorización y las capacidades se documentan en [ACCESS_CONTROL.md](ACCESS_CONTROL.md).

## Módulos actuales

- **Home / Financial Position:** resumen de activos, pasivos, ingresos y Cost of Life.
- **Assets:** Cash, inversiones, inmuebles, vehículos y otros activos.
- **Liabilities:** hipotecas, préstamos y otras deudas.
- **Income:** salarios y otros ingresos, incluidos porcentajes disponibles o reinvertidos.
- **Expenses:** modelo de gastos y clasificaciones financieras.
- **Expense Tracker:** registro mensual y Monthly Summary.
- **Plan / What If:** reducción discrecional y ahorro adicional; disponible en Free.
- **Retirement Sustainability:** tercera sección de Plan (`/what-if/retirement`), con página propia y
  Pro como Your Strategy. Responde si el patrimonio financia la jubilación: gastos (Cost of Life y
  cuotas de deuda) cubiertos con ingresos de jubilación (dividendos netos, intereses de Cash, alquileres, pensión, otros),
  después ventas de la Investment portfolio y la Cash reserve; lo que no se cubre es Funding Shortfall.
  Todos los importes son nominales (del dinero de cada año). La cabecera tiene el botón Financial assumptions, que abre
  tres pestañas de menor a mayor complejidad: Returns (clases con saldo y Cash plegadas, con su
  rentabilidad neta y el detalle editable, e inflación), Income (fuentes de ingreso y Total annual
  income del primer año) y Advanced (secciones plegadas con su resumen: Portfolio allocation, Target annual withdrawal rate, destino del excedente, Capital
  gains tax rate y Cost Basis o plusvalía latente estimados; las ventas tributan solo por su
  plusvalía realizada). **Portfolio allocation** conserva la composición de Your Strategy (por defecto) o la redistribuye
  una única vez al empezar la jubilación entre Stock market, Fixed income, Crypto y Other assets, con un campo por clase. Si la
  suma no es 100 % lo avisa en rojo y la proyección conserva el último reparto válido. Muestra
  la cartera original, el impuesto estimado de las ventas y la cartera inicial resultante, que también aparecen en
  Retirement setup. No cambia Your Strategy ni la Cash reserve y no hay rebalanceos posteriores. La página muestra una banda
  determinista (años financiados, tasa de retirada media, cartera y cash finales), la proyección
  (solo resultados: gráfico con el selector Income & Expenses / Investments & Cash), el panel
  Retirement setup (escenario, año y duración; cartera y cash iniciales;
  Cost of Life editable, nunca inferior a las cuotas de deuda abiertas,
  Retirement income con acceso a sus fuentes, y el excedente o la necesidad de financiación anual) y
  «Detailed results» (totales con tasa de retirada inicial y máxima, desglose año a año con la
  necesidad neta de financiación y «How it works»). En mobile el setup se abre en un bottom sheet
  desde una card inicial con año y duración, que también da acceso a Assumptions. El botón **Monte Carlo** estima, con 10.000 simulaciones, la
  probabilidad de financiar todos los gastos de todos los años, su evolución y el rango de patrimonio, con
  volatilidades editables que no cambian Your Strategy. Un 100 % solo aparece si ninguna simulación falla; la evolución
  de la probabilidad pasa a «Detailed results» cuando no hay ningún déficit. **Escenarios guardados:** con el mismo selector que
  Your Strategy se crean (vinculados al modelo), cargan, duplican, renombran y eliminan hasta 10 escenarios, independientes de los de Your Strategy. Cada cambio se
  guarda en el escenario activo. Cada uno guarda su escenario de acumulación, elegido sin cambiar el activo de Your
  Strategy, y sus hipótesis por miembro seleccionado, también las volatilidades de Monte Carlo; nunca resultados. Si se elimina en Your Strategy el escenario de
  acumulación que usa, la proyección se detiene con un error hasta elegir otro y conserva las demás hipótesis. Plan muestra el escenario activo de
  Retirement. Contrato en
  [FINANCIAL_ENGINE.md](FINANCIAL_ENGINE.md#retirement-sustainability).
- **Your Strategy:** asignación futura entre Cash, inversión y deuda; requiere Pro. Incluye una
  simulación Monte Carlo que complementa la proyección determinista con la distribución del valor
  futuro y la probabilidad de cumplir la milestone Freedom. La vista de origen decide qué se simula,
  sin selector en el diálogo: Net Worth desde su proyección y las inversiones desde Freedom /
  Investment projection. No simula retiradas, no se presenta como probabilidad de éxito de
  una jubilación y no cambia milestones, Progress, What If ni el Financial Model.
  Your Strategy y Plan muestran un aviso fijo: las proyecciones son estimaciones ilustrativas, no
  garantías ni asesoramiento financiero.
  La parte asignada a deuda amortiza todas las deudas con modelo de amortización (salvo tarjetas de
  crédito), de mayor a menor interés. La página empieza
  con la card **Savings allocation** (ahorro actual, mensual o anual, y su reparto); su botón Edit y **Financial
  assumptions**, en la cabecera (en mobile, ambos al pie de la card), abren Settings, cuya pestaña **Debt payments** decide qué
  ocurre con la cuota de cada deuda al liquidarla: se ahorra o se sigue gastando (por defecto).
  En **Allocation**, cada porcentaje (el reparto y el mix de inversión) se edita sin modificar los demás; si la suma no
  es 100 % se avisa en rojo con el total actual y no se puede guardar.
  La pestaña **Assumptions** tiene dos vistas del mismo borrador. **Basic** (por defecto) muestra inflación, crecimiento
  de los ingresos, una rentabilidad anual neta por clase y la reinversión de las clases
  que generan rentas. **Advanced** muestra por clase apreciación, yield neto, reinversión y volatilidad, y el yield bruto con su impuesto
  cuando una cartera sincronizada los informa o el usuario los configura.
  Ambas indican el origen de cada hipótesis (Financial Model, estimado o propio) y permiten restaurarla.
  Your Strategy y Retirement reúnen sus incidencias en un contenedor plegable y fijo bajo el título, con acceso a cada
  elemento afectado: los **warnings** permiten simular y los **errors** dejan sin proyección. Sin incidencias no aparece.
  **Detailed results**, común a todos los resultados, incluye el flujo de cada año y «How it works», cuyo último
  apartado explica el resultado seleccionado (en mobile, todos). Si los gastos superan a los ingresos en algún mes, Your Strategy, Plan y
  Home indican cuándo y por cuánto, y no muestran cifras posteriores a esa fecha.
- **Progress:** historia financiera, métricas y milestones.
- **Financial Freedom:** años de Cost of Life cubiertos por **Available Wealth** = Cash + Investments +
  inmuebles de inversión (alquiler, terreno y otros), en bruto. No resta deudas: sus cuotas ya están
  en el Cost of Life y las gestiona Settings → Debt payments. Excluye la vivienda habitual y Business
  equity. No es patrimonio neto ni liquidez inmediata, ni garantiza un valor realizable. Net Worth
  conserva su definición neta. Ver
  [decisión](DECISIONS.md#financial-freedom--available-wealth-bruto).
- **Worthward Learn (app):** contenido contextual en Cash, inversiones e hipotecas; no aparece en
  todas las rutas.
- **Worthward Learn (web pública):** biblioteca editorial en `/learn/` de la landing, sin registro,
  con modelos interactivos del motor compartido. No documenta la app ni promociona Pro en los
  artículos. Solo muestra categorías con artículos publicados.
- **Pro:** compra, restauración, trial y estado de entitlement.
- **Demo:** workspace común de solo lectura con datos ficticios.

## Experiencia

La experiencia debe ser calmada, legible y centrada en magnitudes financieras. La navegación
principal prioriza posición, gastos, plan y progreso; configuración y cuenta permanecen fuera del
flujo principal.

No existe un wizard obligatorio. Si una cuenta todavía no tiene workspaces, `WelcomeEntry` ofrece
explorar el demo o crear uno. Después, las pantallas permiten completar el modelo progresivamente.
Los estados vacíos deben orientar sin bloquear el acceso al producto.

Al crear cualquier workspace (primero o adicional, Free o Pro, dentro de los límites vigentes) se
elige cómo empezar:

- **Quick start** (recomendado y preseleccionado): estructura preconfigurada con todos los importes a
  cero — Primary home, Cash & savings, Mortgage, un Salary mensual y 30 subcategorías de gasto en 8
  categorías, 7 de ellas activas en Expense Tracker. No vincula ítems, no inicia Milestones ni crea
  estrategias o históricos.
- **Blank workspace:** workspace vacío.

Home muestra desde el principio todas sus cards con esos ceros (ratios sin denominador como "—").
Para la guía inicial, en cambio, son estructura y no datos: un módulo no cuenta como completado hasta
que el usuario guarda alguno de sus ítems (un cero guardado cuenta) o registra un importe.

Ningún módulo ALIE es obligatorio: cada indicador se muestra cuando sus datos de entrada son
conocidos, "—" cuando son desconocidos o la métrica es indefinida, y `0` solo para un cero real. Net
worth es parcial si solo se conoce Assets o Liabilities. La guía inicial de Home es informativa,
minimizable y no desbloquea funcionalidades (ver
[`plans/active/progressive-financial-setup.md`](plans/active/progressive-financial-setup.md).

En Expenses, el onboarding propio solicita seleccionar al menos una categoría y crea las elegidas a
cero. El plan puede completarse progresivamente mediante un único configurador por categoría: una
estimación rápida se desglosa primero en estimaciones básicas por subcategoría; la frecuencia, el
calendario y los ítems se refinan después desde Level 2. No bloquea los demás módulos. Planning
muestra exclusivamente el modelo financiero vigente, incluida su distribución mensual y su coste
anual; no presenta importes registrados, reconciliados ni aplicados.

Expense Tracker centraliza la activación selectiva, la configuración del seguimiento, el registro y
la comparación entre Planned, Tracked y Effective. Solo permite activar gastos que ya
existen en Planning (totales simples, ítems y Unclassified, incluso a cero); crear gastos o desglosar
se hace en Planning. Una categoría simple se muestra con el nombre de la categoría; tras un
breakdown, su gasto pasa a Unclassified conservando ID, registros, decisiones y activación. Desactivar impide nuevas entradas, pero conserva estimaciones, registros y decisiones.
Un Unclassified activado muestra su tarjeta en Tracker con cualquier presupuesto, tenga o no
registros; solo Planning oculta un Unclassified vacío.
El registro diario selecciona automáticamente un único ítem elegible; el histórico permite corregir
entradas archivadas o desactivadas sin cambiar su identidad. En Record, cada subcategoría con seguimiento muestra lo registrado frente a lo planificado del
snapshot mensual y su historial de registros del mes y miembro seleccionados. El resumen compara registros y
estimaciones del mismo mes y conjunto de ítems, incluyendo histórico desactivado con registros.
Una observación sin ítem en el snapshot marca la cobertura como incompleta; Difference no significa
dinero disponible.

El coste anual del modelo vigente puede diferir intencionadamente de los gastos efectivos del
ejercicio: Planning describe el plan actual, mientras Tracker y las vistas históricas usan snapshots,
registros y reconciliación. Progress presenta únicamente el histórico registrado, el mes abierto y las estimaciones del modelo para
los meses restantes, e identifica los ejercicios incompletos. La pestaña **History** de Progress
(entre Evolution y Achievements) explora exclusivamente los registros de `financialYears`: año
natural, selector Assets/Liabilities/Income/Expenses, gráfico de doce barras mensuales (también
selector de mes) con KPI, y breakdown de la misma magnitud y periodo; la lista de
categorías es fija y se alinea en altura con el gráfico (con scroll); al elegir una categoría el
gráfico y el KPI la siguen y sus subcategorías aparecen en una card debajo; al elegir una
subcategoría se abre un diálogo con sus ítems. Año, mes y modo se conservan. Income y Expenses admiten
Monthly o Full year (suma de los meses **cerrados**, con su cobertura); Assets y Liabilities solo
muestran posiciones mensuales y nunca las suman. Solo son consultables los meses cerrados y el mes
abierto con registro; los meses sin registro o futuros no son seleccionables ni se muestran como
cero. Nunca se completa nada desde el Financial Model. History es de lectura en el demo. Además,
en el diálogo de ítems permite corregir el valor económico de ítems existentes de meses cerrados
(assets, liabilities, income y gastos no reconciliados), solo en un mes concreto y nunca sobre un
acumulado anual. Las correcciones nunca modifican el Financial Model; los gastos
reconciliados se corrigen en el Tracker del mes. No hay creación o borrado de ítems históricos,
cambios de categoría u ownership, edición masiva ni reapertura de meses.

- **Planning** representa exclusivamente el modelo vigente. Sus cambios afectan al mes corriente y a
  los futuros; nunca modifican automáticamente meses pasados, aunque pertenezcan al mismo ejercicio.
- **Tracker** registra gastos y selecciona qué importe se incorpora a los resultados. El usuario
  puede añadir, editar y eliminar registros de meses pasados, incluso con posición cerrada; no puede
  registrar ni decidir sobre meses futuros. No hay cierres, reaperturas ni bloqueos manuales.
- **FinancialYears** conserva resultados históricos y previsiones. Una corrección explícita afecta
  solo a los ítems implicados y a sus agregados; nunca a otros ítems, posiciones, ingresos ni meses.

El pasado no se modifica automáticamente, pero el usuario puede corregirlo explícitamente.

Monthly Summary (`view=review`) presenta únicamente ítems relevantes, incluyendo registros y
decisiones históricos de ítems archivados, desactivados o ya inexistentes en Planning. Cada ítem
muestra sus importes Planned y Tracked como selectores independientes: solo Planned es Use planned
(`model`), solo Tracked es Use tracked (`tracked`) y ambos Add both (`combined`). Siempre queda al
menos un origen seleccionado; pulsar el único activo no cambia nada. La opción es una selección
persistente del origen del gasto efectivo, no la aprobación de un importe: no hay estados de
revisión, confirmación global ni progreso. Las selecciones son un borrador local: los KPIs se
actualizan como previsualización y nada se escribe hasta pulsar Save changes, que guarda solo las
decisiones modificadas en una única operación (Discard las descarta; ambos están deshabilitados sin
cambios). Si el guardado falla, el borrador se conserva para reintentar; salir de la pantalla o
cambiar de mes con cambios sin guardar pide confirmación. Los registros nuevos recalculan el importe
sin volver a confirmar. Los gastos se agrupan como en Planning (categoría, subcategoría, ítems); una
subcategoría con varios ítems muestra totales y se expande (una a la vez) para elegir por ítem; si
difieren, indica Mixed sources, y con un solo ítem la fila usa el nombre de la subcategoría. Sin
registros se muestra un guion, distinto de un gasto cero; guardar Tracked sin registros exige
confirmar el cero. La explicación del alcance por miembro se muestra en un tooltip informativo. Total planned, Effective expenses y Difference from planning cubren los mismos ítems; Planned
procede del snapshot del mes. El selector de mes no ofrece meses futuros. Véase
[el contrato de Tracker](DATA_MODEL.md#tracking-y-reconciliación).

## Free y Pro

Free permite un primer workspace con hasta 100 elementos en el modelo, gestión financiera manual,
Plan y What If. Pro habilita workspaces adicionales, colaboración mediante invitaciones, Strategy,
modelos avanzados, sincronizaciones externas y actualización automática de valores. Los miembros
heredan las capacidades Pro del workspace, pero solo el owner puede invitar.

Una suscripción cancelada conserva Pro hasta el final del periodo pagado. Cuando termina el trial o
el entitlement efectivo, las páginas avanzadas y automatizaciones se suspenden, pero no se eliminan
modelos, parámetros, relaciones, conexiones ni estrategias. El último valor efectivo queda
congelado y la escritura financiera Free continúa disponible. El usuario puede trasladar
explícitamente un modelo conservado a gestión manual; recuperar Pro reactiva automáticamente solo
los elementos que todavía usan el modelo como fuente.

La propuesta histórica de convertir ciertos workspaces adicionales o compartidos en solo lectura
no está implementada y figura como decisión independiente en [DECISIONS.md](DECISIONS.md).

## Límites vigentes

- La UI solo ofrece `en-US`.
- El cambio de moneda modifica unidad y formato; no convierte importes.
- Google Sheets usa un enlace accesible y Google GViz, no OAuth.
- La SPA web usa rutas hash.
- Android es la plataforma nativa activa; iOS no forma parte de la implementación actual.
- Los dominios públicos finales siguen pendientes de la migración operativa de marca.
