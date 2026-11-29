# Estabilización de preproducción

## Estado

Implementación y validación automática completadas el 29 de noviembre de 2026 sobre la base limpia
`2432c71`. Queda únicamente la revisión visual manual del demo y Dashboard en desktop y móvil: la
build local se generó correctamente, pero el entorno de automatización no obtuvo autorización para
controlar el navegador.

## Objetivo

Cerrar los hallazgos confirmados de fiabilidad, autorización, integridad financiera y experiencia
read-only antes de producción sin rediseñar el ciclo de vida Pro ni alterar meses financieros
cerrados.

## Decisiones aprobadas

- El cierre mensual no depende del éxito de Google Sheets.
- Si una sincronización externa falla, el cierre usa el último valor efectivo persistido y conserva
  su fecha, procedencia y condición de valoración desactualizada; no lo presenta como observación
  nueva.
- No se incorporan colas ni infraestructura distribuida para la escala inicial.
- Las reglas se endurecen de forma selectiva y las mutaciones financieras canónicas continúan en
  sus fronteras actuales.
- Las fórmulas de Freedom solo cambiarán si los tests demuestran un error.

## Alcance

1. Concurrencia de Google Sheets y autoridad de `financialProjectionDirty`.
2. Cierre mensual tolerante a fallos externos, idempotente y trazable.
3. Validación de `modelConfig`, `expenseTracking` y `achievements` en Rules y consumidores.
4. Autorización transaccional de creación y aceptación de invitaciones.
5. Onboarding que distingue datos válidos a cero de ausencia de información.
6. Semántica interactiva coherente en el workspace demo.
7. Regresiones de Freedom, milestones y Strategy.

## Fuera de alcance

- Despliegues, datos reales, OAuth para Sheets o infraestructura de colas.
- Recalcular meses cerrados o cambiar fórmulas financieras aprobadas sin evidencia.
- Rediseñar pantallas, stores o el ciclo de vida Pro.

## Riesgos

- Una sincronización puede actualizar documento fuente y fallar antes de reconstruir la proyección.
- Los documentos directos existentes requieren compatibilidad al endurecer Rules.
- La fecha de una valoración externa no siempre está disponible en la hoja; el sistema debe
  distinguir al menos último fetch válido de fecha de cierre.
- El repositorio necesita Firebase Emulator para validar Rules; el entorno puede requerir permiso
  para abrir puertos locales.

## Fases

### Fase 1 — Portfolio y cierre mensual

- [x] Versionar cada resultado de sincronización y sus metadatos posteriores.
- [x] Revalidar ingresos de dividendos dentro de la transacción.
- [x] Impedir que operaciones antiguas limpien dirty state o escriban errores tardíos.
- [x] Desacoplar el cierre del éxito de Sheets y conservar metadatos de valoración.
- [x] Añadir trazabilidad global y por workspace al schedule.
- [x] Cubrir concurrencia, fallo externo, cierre parcial e idempotencia.

### Fase 2 — Rules e invitaciones

- [x] Validar IDs y shapes de escrituras directas compatibles.
- [x] Hacer consumidores tolerantes a shapes históricas incorrectas sin retry infinito.
- [x] Revalidar entitlement, ownership y límite dentro de transacciones de invitación.
- [x] Añadir tests unitarios y de Firebase Emulator.

### Fase 3 — Onboarding y demo

- [x] Separar presencia de información de signo o magnitud total.
- [x] Cubrir saldos cero, deuda amortizada, módulos vacíos y no aplicables.
- [x] Retirar affordances y eventos muertos en demo conservando navegación L3 válida.
- [ ] Revisar visualmente demo y Dashboard en desktop y móvil.

### Fase 4 — Freedom y release checks

- [x] Cubrir mes cero, umbral, horizonte, coste ausente, negativos, ownership y achievements.
- [x] Corregir solo discrepancias demostradas.
- [x] Ejecutar lint, suite completa, Rules y build.

## Criterios de aceptación

- Ninguna respuesta externa obsoleta modifica una fuente o dirty state posterior.
- Un portfolio inaccesible no impide cerrar el mes del workspace.
- La fecha/procedencia de una valoración reutilizada no se confunde con la fecha del cierre.
- Workspaces fallidos o pendientes son identificables en logs.
- Un cliente modificado no persiste shapes financieras peligrosas ni dispara retries permanentes.
- Pro no puede eludirse mediante carreras de invitaciones.
- Información válida a cero habilita los indicadores correspondientes.
- El demo solo expone semántica interactiva cuando existe una acción válida.
- Freedom mantiene coherencia entre Progress y Strategy en todos los bordes cubiertos.

## Validación

- Tests focalizados de portfolio y financial years: 38 aprobados.
- `npm run lint:check`: aprobado.
- `npm test`: 67 archivos aprobados, 1 omitido; 509 tests aprobados, 8 omitidos.
- Suite de Rules contra Firebase Emulator activo: 8 tests aprobados.
- `npm run build`: aprobado; conserva el warning previo de chunks superiores a 500 kB.
- Revisión manual del demo y Dashboard: pendiente por falta de autorización del navegador en el
  entorno de automatización; `npm run dev` tampoco pudo usarse por límite `EMFILE`, aunque la build
  se sirvió correctamente mediante Vite Preview.

## Siguiente paso

Revisar visualmente demo y Dashboard en desktop y anchos móviles; si no aparecen regresiones, mover
este plan a `completed/`.
