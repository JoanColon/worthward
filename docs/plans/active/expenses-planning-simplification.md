# Expenses Planning — Simplificación de setup y configuración

## Estado

Implementado y validado el 5 de diciembre de 2026.

## Objetivo

Simplificar onboarding y configuración de Expenses sin alterar las reglas de Cost of Life,
reconciliación o protección histórica. El usuario selecciona categorías, las recibe a cero y puede
configurar categoría, subcategorías e ítems dentro de un único diálogo con un borrador común.

## Alcance

- selector visual múltiple para onboarding y alta posterior;
- estimaciones simples mensuales o anuales con distribución rápida;
- un único diálogo contextual de categoría;
- breakdown de categoría a subcategorías y de General a ítems;
- creación directa de ítems desde cero sin persistir un General intermedio;
- reutilización contextual de `ExpenseForm`;
- persistencia atómica de la configuración completa;
- eliminación de `estimateStatus` y adaptaciones técnicas mínimas en Tracker y Review;
- documentación, tests y validación visual desktop/mobile.

Quedan fuera el rediseño funcional o visual de Tracker, Monthly Review, registro real y
reconciliación.

## Decisiones aprobadas

- `monthlyAmounts` sigue siendo la representación financiera autoritativa.
- Cambiar la unidad conserva el total y la distribución temporal; editar importe o distribución sí
  regenera el calendario.
- Los selectores son aditivos para datos persistidos. Una selección nueva del borrador puede
  descartarse antes de guardar.
- El General original conserva ID, propiedades e histórico al desglosarse; el residual se calcula
  mes a mes y se oculta al agotarse.
- `ExpenseCategoryPage` permanece como consulta y comparte configurador con `ExpensesPage`.
- Categorías sin elementos activos pueden reactivarse sin restaurar archivados.
- El borrador y la transacción son específicos de Expenses; no se crea un framework genérico.

## Bloques

1. Helpers compartidos de estimación rápida, distribución anual exacta y representación de
   calendarios.
2. Contrato sin `estimateStatus`, incluyendo snapshots, Tracker, Review, fixtures y documentación.
3. Onboarding/alta de categorías a cero y reactivación segura.
4. Operación atómica de configuración de categoría y breakdown de subcategoría a ítems.
5. `ExpenseEstimateInput`, borrador y diálogo contextual único.
6. Adaptación contextual de `ExpenseForm` e integración en las páginas existentes.
7. Tests, lint, build, Rules, emuladores y capturas desktop/mobile.

## Invariantes y gates

- Ninguna navegación interna escribe en Firestore.
- Cancelar descarta todo el borrador.
- Una configuración concurrentemente obsoleta no se confirma.
- No se duplican General, residual e ítems.
- Calendarios personalizados no se redistribuyen al abrir, cambiar unidad o guardar otros campos.
- Meses anteriores al corriente permanecen byte-equivalentes salvo una corrección explícita de
  Tracker.
- IDs con tracking, review, hipoteca o histórico no se eliminan ni reasignan.
- Ausencia de registros reales sigue siendo distinta de cero real confirmado.
- Demo continúa siendo read-only y no aparecen nuevos gates Pro.

## Validación realizada

```bash
npm run lint:check
npm test
npm run build
npm run test:rules
```

La cobertura automatizada incluye onboarding, estimaciones rápidas, breakdown, creación directa de
ítems y persistencia atómica. La revisión manual cubrió desktop, 390 px, scroll y footer estable.

- `npm test`: 604 tests pasados y 14 omitidos.
- `npm run build`: build SPA completada.
- Rules: 14 escenarios pasados contra el emulador local.
- ESLint de SPA y Functions: completado sin errores.
- Revisión visual: configurador comprobado en desktop y viewport responsive de 390 px; el diálogo
  mantiene cabecera/footer y scroll interior.
- `npm run lint:check` solo conserva un aviso de Prettier previo en `src/pages/PlanPage.vue`, fuera de
  este alcance.

## Correcciones tras revisión (5 de diciembre de 2026)

La revisión con la app real sobre emuladores detectó defectos que la validación anterior no cubrió:

- las claves `expenses.quickEstimate.*` estaban definidas bajo `assets` y la UI mostraba claves sin
  traducir;
- cancelar un ítem nuevo dejaba un ítem sin nombre en el borrador y el guardado fallaba con
  `An item name is required`;
- la vista de ítems mostraba el General implícito a cero antes de añadir ítems;
- la estimación simple de categoría aparecía como subcategoría `Other` marcada y bloqueada en el
  breakdown; ahora se muestra como `Remaining estimate` solo si es positiva;
- `ExpenseForm` abría un anual repartido como pago en enero y no redistribuía al editar el importe;
  ahora ofrece `Spread over 12 months`, derivado de `monthlyAmounts`, sin nuevo campo persistido;
- la fila de categoría de `ExpensesPage` desbordaba su grid de tres columnas.

Pendiente de decisión: `ExpenseCategoryPage` mantiene en paralelo el diálogo antiguo de alta de
subcategoría y `ExpenseBreakdownDialog`.
