# Expenses redesign — Entrega de Fase 4: Monthly Review

## Estado

Implementación entregada el 5 de diciembre de 2026 para revisión funcional y visual. El cierre de
validación mobile y `/design-system` queda pendiente: la ventana local dejó de estar disponible y,
al recuperarla, Chrome estaba siendo utilizado por el usuario. No se interfiere con su pestaña de
datos en localhost:9000. No se inicia Fase 5 ni se presenta esta entrega como validación integral.

Se consultaron AGENTS, la documentación Markdown normativa, los contratos canónicos y las entregas
anteriores. No se recrearon prototipos ni se reabrió la arquitectura. Se respetan los cambios locales
de CSS, Planning y otras áreas. No hay commits, despliegues, migraciones ni escrituras remotas.

## Funcionalidades

- Resumen compacto Estimated/Recorded/Applied del mismo periodo, scope y conjunto relevante. Los
  importes confirmados permanecen separados de los drafts. Desconocidos se identifican mediante el
  snapshot histórico, no mediante la estimación actual; impiden una diferencia numérica engañosa.
- Presentación por categoría y subcategoría con expansión de múltiples ítems; un único ítem es
  accesible directamente. Se incluyen elegibles monitorizados, ítems con registros y decisiones
  existentes, también archivados o desactivados. No se exponen todos los ítems del modelo.
- Tres opciones individuales con resultado antes de seleccionar: Keep estimate, Use recorded
  expenses y Add recorded to estimate. Copy contextual sobre consecuencias, posible doble conteo,
  estimación desconocida, ausencia de registros y estimaciones futuras intactas.
- Confirmación individual de que no hubo gastos antes de preparar tracked sin entradas. No se
  convierte la ausencia en cero de forma automática. Una decisión model explícita queda reviewed.
- Acciones por subcategoría y acceso rápido para usar registros disponibles. Cada acción genera
  decisiones por itemId, informa cuántas opciones anteriores sustituye y permite refinarlas antes
  de guardar. Tracked agrupado omite los ítems sin registros, incluidas sus decisiones anteriores.
- Confirmación final única y atómica. Preview identificado como no guardado, total aplicado del mes,
  variación frente al aplicado anterior, diferencia frente al estimado comparable e impacto anual
  limitado a ese mes. No se multiplica por doce ni se modifican estimaciones futuras.
- Estados derivados unreviewed, reviewed, pending y draft; solo reviewed/pending son persistidos y
  ya existían. Corregir un registro mantiene la decisión y aplica inmediatamente el nuevo importe.
  Si desaparece la última entrada, pending no se presenta como una nueva confirmación de cero.
- Consulta y corrección de histórico mediante los componentes y operaciones de Tracker. Cambio de
  periodo/workspace descarta contexto visual anterior y evita aplicar respuestas a la nueva vista.

## Arquitectura y persistencia

`functions/shared/expenses/review.js` es un adaptador de relevancia, estado esperado, scope y
presentación. Todas las opciones, drafts y resultados usan `reconcileExpenseItems`; no hay una
segunda fórmula ni un segundo motor. No cambian las fórmulas, los IDs, el esquema v2 ni los contratos
materializados que consumen Dashboard, Plan, Progress, Strategy y milestones.

Se amplía el request existente `setReconciliation`:

- `expected`: inputs normalizados de snapshot, registros, decisiones y elegibilidad. Se comparan
  dentro de la transacción con las fuentes vigentes; no son un contador o versión persistida.
- `confirmedZeroItemIds`: confirmaciones individuales de ausencia para decisiones tracked sin
  entradas. Solo vive en el request y no añade estados al documento.

Un cambio concurrente devuelve `stale-review-preview` sin escribir. El cliente recarga y requiere
nueva elección/confirmación. La comparación excluye resultados financieros derivados para no
invalidarse por el desfase del listener anual después de un commit. Una revisión agrupada escribe
fuente mensual y proyección anual juntas, nunca mediante N requests independientes.
La recarga forzada invalida también las preferencias de tracking y vuelve a leer configuración y
categorías, evitando repetir el preview con elegibilidad almacenada en caché antes del conflicto.

Se reutilizan membership por memberIds, onboarding, demo read-only, guards referenciales, ownership,
snapshots protegidos y escritura server-owned. No se añaden gates Pro ni reglas de acceso nuevas.
El scope es de visualización: una decisión cambia el ítem completo para el workspace, como explica
la interfaz compartida. No se modifica Firestore Rules en esta fase; su diff local procede de Fase 3.

## Componentes y código afectado

Creados:

- `functions/shared/expenses/review.js`.
- `src/components/expenses/ExpenseReviewItem.vue`.
- `test/domain/financial/expense-review.test.js`.
- Este informe y el plan activo de Fase 4, conservado hasta cerrar la validación visual pendiente.

Modificados por Fase 4:

- `ExpenseReviewPanel.vue`, `ExpenseReviewDialog.vue`, `ExpenseTrackerPage.vue`: presentación,
  drafts, confirmación, histórico compartido y aislamiento del contexto.
- `src/config/expense-tracking-categories.js`: eliminación de agrupadores obsoletos de Review.
- `src/i18n/en-US/index.js`: copy centralizado y retirada de textos de la UI sustituida.
- `functions/features/expense-tracking/service.js`: precondición transaccional y confirmación cero.
- `src/services/firebase/expense-tracking.service.js`, `src/stores/expense-tracking-store.js`:
  transporte del request único y eliminación del wrapper individual innecesario.
- Tests de dominio de tracking, Functions, cliente, store y Rules/concurrencia.
- Documentación canónica y estado del rediseño, detallados abajo.

Se mantienen los nombres de los dos componentes de Review existentes, sustituyendo su lógica
anterior. Se eliminan diálogo agregado por subcategoría, estados y handlers anteriores de la página,
helpers de agrupación antiguos, wrapper individual y copy obsoleto. No se borran otros archivos de
aplicación ni cambios del usuario.

Reutilización: AppPageHeader y navegación/periodo existentes, AppCard, AppFormDialog,
AppConfirmDialog, AppEmptyState, expansión y menús Quasar, ExpenseRecentEntries y editor de Tracker,
servicio/store y callable transaccional existentes. SCSS específico usa tokens, breakpoints y roles
tipográficos comunes, sin nueva paleta ni modificaciones de foundation.

## Validación automatizada

- `npm test`: **599 aprobados**, 14 omitidos de la suite de Rules, ejecutada separadamente.
- `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx vitest run test/security/firestore-demo.rules.test.js`:
  **14 aprobados** contra el emulador local, incluidas carreras reales con otra revisión y con una
  corrección de registros. También se conserva la carrera con borrado referencial.
- ESLint completo de `src*`: correcto. `npm --prefix functions run lint`: correcto.
- `npm run build`: correcto; aviso habitual de chunks grandes, sin error de compilación.
- `npm run lint:check`: falla únicamente por Prettier en `src/pages/PlanPage.vue`, preexistente y
  expresamente fuera de alcance. No se modifica ese archivo para conseguir un check verde.
- `git diff --check -- src functions test docs firestore.rules`: correcto.

Cobertura añadida: referencia 120/135 tracked + 80 model = 215, opciones y refinamientos, ausencia y
cero, model reviewed, unknown histórico, ownership diferente entre modelo y registros, miembro con
importe cero frente a ausencia, relevancia por ítem y total mensual fuera del subconjunto comparable,
preview transportable, invalidación por cambios, validación de cero antes de cualquier escritura,
conservación de calendarios/snapshot histórico, atomicidad, rechazo sin escrituras parciales y
fallos de store sin reemplazar la caché. La suite existente cubre correcciones, borrado del último
registro, cambio de contexto, onboarding, Planning, breakdown, archivo, demo, permisos y consumidores
financieros; no se afirma haber repetido todos esos flujos manualmente en esta fase.

## Comprobación manual local

Workspace ficticio `review-preview`, proyecto de emuladores `worthward-local`, SPA localhost:9001.
Creado con un script temporal protegido contra otro host/proyecto y contra sobrescritura; no se
tocan datos reales, demo remoto ni el workspace del usuario. Dos miembros y seis ítems: dos coches
en una subcategoría, groceries, restaurante archivado/desactivado con histórico, teléfono con
estimación desconocida y un ítem no monitorizado que no debe aparecer en Review.

Comprobado en desktop:

1. Relevancia, expansión de los dos coches, acceso directo de subcategoría con un ítem, restaurante
   histórico visible, desconocido y estados reviewed/pending/unreviewed diferenciados.
2. Acción global sobre registros: selecciona cuatro ítems, omite el coche sin entradas e informa
   sustitución de dos decisiones previas. Preview de todo el mes 575, variación +30 limitada al mes.
   Applied guardado permanece separado hasta confirmar; guardado real por callable exitoso.
3. Las tres opciones del coche sin registros muestran 80 / 0 / 80. Elegir tracked exige confirmar
   que no hubo gastos. Preparar cero y cancelar el preview no modifica la revisión guardada.
4. Confirmar model explícito para ese coche conserva 80 y termina con cinco ítems reviewed.

Se observaron capturas durante estas pruebas, pero no se exportaron archivos PNG al repositorio.
No se declara validado visualmente mobile, `/design-system`, teclado completo, combined guardado,
edición histórica desde el nuevo diálogo ni stale entre dos ventanas: estos últimos comportamientos
financieros se cubren automáticamente, pero falta completar su inspección visual integrada.

## Documentación y preparación de Fase 5

Actualizados PRODUCT, ARCHITECTURE, DATA_MODEL, FINANCIAL_ENGINE, ACCESS_CONTROL y DECISIONS con el
comportamiento y el contrato de request. TECHNICAL_SPEC, IMPLEMENTATION_PLAN y README del rediseño
enlazan esta entrega. No cambia el sistema de diseño compartido ni se sustituye UX_COPY.

No se detecta un bloqueo arquitectónico o decisión funcional nueva. Permanecen las limitaciones de
tamaño/contención del documento mensual existentes; enviar los inputs esperados añade tráfico del
mes, no almacenamiento duplicado. Un cambio irrelevante para una decisión particular puede exigir
reconfirmar el mes completo: se prioriza una precondición sencilla y segura sin versiones por ítem.

La implementación está preparada para revisión, no para declarar cerrada la validación integral.
Antes de autorizar Fase 5 deben completarse la comprobación mobile y la revisión funcional/visual de
esta entrega y de los ajustes abiertos de Planning/Tracker. No se avanza a Fase 5 automáticamente.
