# Plan de implementación aprobado

> **Especificación congelada.** Describe el diseño aprobado del rediseño de Expenses y puede
> mencionar nombres anteriores (`isRemainingEstimate`, `remainingEstimateLevel`, subcategoría
> `Other`, «Remaining estimate»). El contrato vigente está en [`DATA_MODEL.md`](../../DATA_MODEL.md),
> [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`DECISIONS.md`](../../DECISIONS.md)
> («Expenses — Unclassified como concepto único»); ante cualquier diferencia prevalecen esos documentos.

Cada fase debe terminar con contratos coherentes y tests verdes. El refactor local de CSS y sistema
de diseño se conserva y no se mezcla con cambios financieros ajenos.

## Fase 0 — Contratos y documentación

Estado: completada y aprobada.

- Consolidar `PRODUCT_SPEC`, `TECHNICAL_SPEC`, `ACCEPTANCE_TESTS` y UX copy.
- Cerrar contratos canónicos de modelo, tracking, reconciliación y `financialYears`.
- Resolver histórico permanente, residual agotado, integridad referencial y concurrencia de
  breakdown.

Gate: documentación sin alternativas pendientes ni requisitos de formatos anteriores.

## Fase 1 — Dominio y persistencia canónica

Estado: implementada; véase el
[`informe de entrega`](../../plans/completed/expenses-redesign-phase-1.md).

- Implementar conjuntamente el modelo canónico, documento plano de Tracker, reconciliación por ítem,
  función financiera compartida, servicios, stores, callable de mutación, Rules y proyección.
- Eliminar `subcategory.source` de `financialYears`, conservando `source` por ítem.
- Adaptar coverage/history y la UI de review existente al contrato por ítem, sin adelantar el
  rediseño visual de Fase 4.
- Aplicar la frontera de snapshots históricos a toda mutación y reconstrucción de Expenses.
- Hacer server-owned las mutaciones de Tracker para validar referencias, permisos y concurrencia.
- Escribir Tracker y su mes materializado en una transacción y retirar el trigger redundante.
- Adaptar tests antes de cambiar escritores. No dejar en ningún commit un escritor nuevo con un motor
  o lector que espere el formato anterior.

Gate: formato único end-to-end; model/tracked/combined, reviewed/pending, ownership, concurrencia y
rebuild/actualización transaccional producen resultados consistentes.

## Fase 2 — Expense Planning

Estado: implementada y entregada para revisión funcional/visual; véase el
[`informe de entrega`](../../plans/completed/expenses-redesign-phase-2.md). Revisión visual abierta.

- Onboarding obligatorio y atómico.
- Navegación simple/detallada y ficha financiera común.
- Breakdown y Continue breakdown con la misma operación transaccional.
- General ordinario, warning de doble contabilización y residual agotado oculto.
- Archive/Restore y Delete protegido.

Gate: meses anteriores permanecen idénticos tras archive, breakdown y una mutación ordinaria
posterior; no hay doble conteo ni pérdida de calendarios o propiedades.

## Fase 3 — Expense Tracker UX

Estado: implementada y entregada para revisión funcional/visual. Véase el
[informe de entrega](../../plans/completed/expenses-redesign-phase-3.md).

- Gate de onboarding y activación guiada por subcategoría.
- Creación guiada de categoría/subcategoría/General.
- Registro rápido por ítem y separación entre elegibilidad nueva y corrección histórica.
- Desactivación sin pérdida de entradas o revisiones.

Gate: residual, archivado, demo, permisos, ownership y workspace compartido cumplen el contrato.

## Fase 4 — Monthly Review UX

Estado: implementación entregada para revisión; cierre visual mobile pendiente. Véase el
[informe de entrega](../../plans/completed/expenses-redesign-phase-4.md). No se inicia Fase 5.

- Decisiones individuales y acciones agrupadas.
- Estado reviewed/pending, cero explícito y consecuencias financieras visibles.
- Copy contextual y preview del mes aplicado.

Gate: UI y motor comparten exactamente las mismas decisiones y cifras.

## Fase 5 — Integración

- Suite completa, Rules, emuladores y regresión financiera.
- Dashboard, Plan, Progress, Strategy, milestones y cambio de año.
- Seeders, fixtures y demo exclusivamente canónicos.
- Adaptar `functions/scripts/seed-demo.mjs`, validar primero con dry-run/emulador y no sobrescribir
  ningún demo remoto sin autorización separada.
- Free/Pro, owner/member/no miembro, desktop, mobile, teclado y copy contextual.
- Actualizar documentación canónica del repositorio cuando cambien contratos productivos.

No ejecutar migraciones, borrar datos, regenerar entornos remotos ni desplegar sin autorización
separada.
