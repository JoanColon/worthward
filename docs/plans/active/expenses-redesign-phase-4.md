# Expenses redesign — Fase 4: Monthly Review

## Estado

Implementación entregada; queda abierta la comprobación visual mobile y del sistema de diseño.
Véase [el informe de entrega](../completed/expenses-redesign-phase-4.md). No se inicia Fase 5.

## Alcance y criterios

- [x] 4A: relevancia por ítem, agrupación progresiva y estados derivados.
- [x] 4B: tres decisiones individuales y confirmación explícita de cero.
- [x] 4C: acciones agrupadas que preservan ausencia de registros y hacen visible la sustitución.
- [x] 4D: preview mediante reconciliador canónico, impacto mensual/anual y protección stale.
- [ ] 4E: histórico compartido, copy, responsive, tests, documentación y entrega.

## Decisiones de implementación

Reutilizar `mutateExpenseTracking`, `setReconciliation`, snapshots y el reconciliador compartido.
Enviar valores esperados del preview, no persistir versiones. Comparar dentro de la transacción;
rechazar cambios concurrentes y exigir nueva confirmación. Cero sin registros requiere confirmación
individual; acciones agrupadas tracked omiten ítems sin registros. Drafts son locales y nunca cambian
estimaciones fuente/futuras. Las decisiones afectan al ítem completo, aunque se visualice un scope.

## Riesgos y validación

Preservar ausencia/cero, desconocidos históricos, ownership, snapshot protegido, decisiones previas,
atomicidad y contexto al cambiar de periodo. Ejecutar suite, backend, Rules/emulador, lint/build y
flujos locales con múltiples ítems/categorías en desktop y mobile. Respetar todos los cambios locales
previos, no tocar PlanPage por formato, no migraciones ni escrituras remotas.

## Siguiente paso

Terminar la comprobación manual mobile y `/design-system` en la pestaña local de pruebas cuando
Chrome esté libre. Revisar funcional y visualmente la entrega antes de autorizar Fase 5. No quedan
pendientes de implementación financiera conocidos; los límites de validación constan en el informe.
