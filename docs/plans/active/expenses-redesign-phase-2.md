# Expenses redesign — Fase 2

## Estado

Autorizada. Lectura de especificación completada; implementación todavía pendiente.

## Objetivo y alcance

Implementar Planning según [la especificación aprobada](../../redesign/expenses/README.md).
Conservar los cambios locales de UI. No adelantar Tracker/Review ni ejecutar operaciones remotas.

## Fases y tareas pendientes

- [ ] 2A: onboarding parcial, blanco/cero y configuración atómica.
- [ ] 2B: navegación progresiva y ficha común Overview / Monthly / Settings.
- [ ] 2C: breakdown compartido cliente/servidor, preview concurrente e ítems inline.
- [ ] 2D: archive, restore y delete protegido.
- [ ] 2E: copy contextual, responsive, regresión y entrega.

## Riesgos y aceptación

Preservar snapshots anteriores, IDs, calendarios exactos, ownership y referencias; rechazar
previews obsoletos y relaciones hipotecarias incompatibles. Configuración, fuente y proyección
deben confirmarse en una transacción. No redistribuir al añadir ítems ordinarios.

## Validación

Tests dirigidos y suite completa, lint, build, Rules y pruebas locales desktop/mobile.
Registrar resultados reales al avanzar; los tres fallos de formato ajenos quedan fuera de alcance.

## Siguiente paso

Implementar 2A y el dominio transaccional reutilizado por 2C/2D.
