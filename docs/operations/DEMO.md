# Operación del demo

El contrato de seguridad del demo está en [`../ACCESS_CONTROL.md`](../ACCESS_CONTROL.md). Este
documento cubre validación y seed. La evidencia de la carga de 2026-11-27 está archivada en
[`../archive/demo-firestore-validation-2026-11-27.md`](../archive/demo-firestore-validation-2026-11-27.md).

## Estado actual: instancia retirada

La instancia `worthward_demo` se retira (fase 4/5 de la limpieza post-refactor); la funcionalidad de
demo y su infraestructura se conservan:

- **Se conserva:** ID reservado y helpers (`functions/shared/workspaces/demo.js`), guards de solo
  lectura en cliente, Rules y Functions, fecha de referencia, integración en onboarding
  (`WelcomeEntry`), `AppLayout`, `ProSection`, traducciones `welcome.demo.*` y `workspace.demo.*`, el
  seeder y los validadores de fixtures.
- **Acceso desactivado:** `DEMO_ACCESS_ENABLED` en `src/domain/access/demo-workspace.js` (único
  interruptor). En `false`, el onboarding no ofrece la tarjeta de demo (la de crear workspace ocupa
  la fila) y `getUserWorkspaces` no lee el documento del demo; un enlace directo a
  `/workspaces/worthward_demo` resuelve como workspace desconocido y redirige a Home.
- **Producción:** los 53 documentos de `workspaces/worthward_demo` se borraron el 2026-12-07 con
  backup local fuera del repo. `legacyMix` y la lectura de `valueSource` ausente se retiraron (véase
  [`../plans/completed/post-refactor-cleanup.md`](../plans/completed/post-refactor-cleanup.md)).

### Activar un nuevo demo

1. Preparar un fixture canónico (contrato de abajo) y validarlo con `seed:demo --dry-run`.
2. Sembrarlo en un emulador vacío y verificar Dashboard, Progress, Plan, Strategy y Expenses/Tracker.
3. Con autorización explícita y backup, ejecutar el seed create-only en producción (ver
   [Producción](#producción)).
4. Poner `DEMO_ACCESS_ENABLED = true`, ejecutar `npm test` y desplegar.

## Fixture canónico

El seed acepta únicamente un JSON con `workspaceId: "worthward_demo"` y documentos bajo
`workspaces/worthward_demo`, en el contrato vigente. El script no corrige datos:

- valida rutas, estructura y que exista el documento raíz del workspace;
- convierte marcadores `{ "$timestamp": "…" }` solo si son ISO-8601 UTC estrictos
  (`toISOString()`); cualquier otro formato se rechaza;
- es create-only por defecto, con `--dry-run` y `--allow-overwrite` explícito;
- rechaza producción salvo `--allow-production` y confirmación del proyecto exacto.

El fixture debe cumplir además:

- `financialYears` v2 con `assets.valuation` en inmuebles modelados (Real Estate v2), solo con meses
  registrados (`positionStatus: 'closed'` o el mes abierto `current`) y sin `projectionState`; el seeder
  rechaza meses sin estado o con metadatos de proyección heredados;
- `valueSource` explícito en inmueble, hipoteca y portfolio controladores;
- escenarios de Strategy con `investmentMix` solo de distribución y `investmentReturns`;
- achievements con `status` y timestamps canónicos;
- el contrato canónico de Expenses y Tracker v2 (validado antes de conectar):
  `entryMode`, Unclassified con nivel, reconciliaciones con solo `decision`, un snapshot mensual por
  periodo del Tracker y `source`/`actual`/`effective` coherentes con el reconciliador.

`test/functions/seed-demo.test.js` protege el seeder con un fixture mínimo canónico.

## Validación en seco

```bash
npm --prefix functions run seed:demo -- \
  --input /ruta/al/fixture.json \
  --dry-run
```

Revisa número de documentos y rutas antes de escribir.

## Seed y preview local

1. Arranca emuladores:

   ```bash
   npm run emulators:start
   ```

2. Carga el fixture:

   ```bash
   npm run emulators:seed-demo -- --input /ruta/al/fixture.json
   ```

3. Arranca la SPA conectada:

   ```bash
   npm run dev:emulators
   ```

4. Crea un usuario en Auth Emulator y valida:

   - el demo aparece sin membership ordinaria;
   - All y scopes de miembros muestran datos coherentes;
   - Setup y acciones persistentes no están disponibles;
   - What If/Strategy cambian solo en memoria;
   - recargar restaura el fixture;
   - las escrituras son rechazadas.

## Checks automatizados

```bash
npm test
npm run test:rules
npm run lint:check
npm run build
```

Incluye tests del ID reservado, servicios Admin SDK, store financiero, portfolio y reglas de lectura/
escritura. Un gate de UI no basta para considerar protegido el demo.

## Producción

Una carga o sustitución en producción requiere autorización explícita para ese proyecto, revisión del
dry-run, Rules/Functions desplegadas y smoke test posterior. Usa IDs de proyecto literales y evita
variables o defaults ambiguos. El seed no debe sobrescribir un demo existente salvo aprobación
específica y backup/plan de recuperación.
