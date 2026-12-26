# Operación del demo

El contrato de seguridad del demo está en [`../ACCESS_CONTROL.md`](../ACCESS_CONTROL.md). Este
documento cubre validación y seed. La evidencia de la carga de 2026-11-27 está archivada en
[`../archive/demo-firestore-validation-2026-11-27.md`](../archive/demo-firestore-validation-2026-11-27.md).

## Estado actual: demo activo (fixture generado)

`worthward_demo` es un workspace compartido de una pareja (Alex, owner, y Emma, member; sus IDs siguen siendo `demo-alex` y `demo-sam`) con cinco
años completos (2022-01 … 2026-12): cuatro años cerrados, 2026 con once meses cerrados y el mes
abierto `current` en la fecha de referencia (`DEMO_REFERENCE_DATE`, `2026-12-15`). El historial
anterior de la instancia retirada (2026-12-07) no se reutiliza: el fixture se genera desde cero con
el contrato vigente.

- **Interruptor:** `DEMO_ACCESS_ENABLED` en `src/domain/access/demo-workspace.js` (único). En `true`,
  el onboarding ofrece la tarjeta de demo y `getUserWorkspaces` lista el workspace junto a los reales
  de cualquier usuario autenticado. En `false` no se ofrece ni se lee, y la protección permanece.
- **Se conserva:** ID reservado y helpers (`functions/shared/workspaces/demo.js`), guards de solo
  lectura en cliente, Rules y Functions, fecha de referencia, integración en onboarding
  (`WelcomeEntry`), `AppLayout`, `ProSection`, traducciones `welcome.demo.*` y `workspace.demo.*`, el
  seeder y los validadores de fixtures.
- **Producción:** el seed en producción es una operación aparte con autorización explícita (véase
  [Producción](#producción)). Mientras no se haya ejecutado, `DEMO_ACCESS_ENABLED = true` ofrece una
  tarjeta cuyo workspace aún no existe: no cargar la SPA en producción sin sembrarlo.

### Qué contiene

| Área            | Contenido                                                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Miembros        | `demo-alex` (owner) y `demo-sam` (member); ownership individual y compartido (50/50, 60/40)                                                                                         |
| Assets          | Hogar y piso en alquiler (inmueble v2, `valueSource: model`), portfolio conectado con cache v4, bonos, pensión, crypto, cuentas (Cash con modelo en el fondo de emergencia) y coche |
| Liabilities     | Hipoteca v2 del hogar (modelada), préstamo de coche, estudios y tarjeta (los tres liquidados)                                                                                       |
| Income          | Nóminas, bonus anual, freelance irregular desde 2023-06, alquiler (`propertyAssetId`) y dividendos (`portfolioAssetId`, sync, 60 % disponible)                                      |
| Expenses        | 41 ítems en 10 categorías: hipoteca sincronizada (`liabilityId`), alquiler anterior archivado, ítems irregulares, Unclassified de categoría y un total simple                       |
| Tracker         | Siete subcategorías activas desde 2024-07 con registros y decisiones `tracked`, `combined` y `model`; el mes abierto, parcial hasta el día 15                                       |
| Plan y Strategy | `whatIf` y tres escenarios de Strategy (`whatIfStrategies`)                                                                                                                         |
| Milestones      | `milestoneTracking.status: active` y achievements `achieved` que el cálculo del cliente confirma                                                                                    |

El historial de cada mes se construye con los mismos builders compartidos que usa el backend
(`buildPositionMonth`, `buildIncomeMonth`, `buildExpenseMonth`, `calculatePositionsAt`) y los ítems se
validan con `validatedCanonicalItem`; el generador solo inventa el hogar. El mes abierto reproduce
exactamente `applyModelToOpenMonth` sobre el modelo almacenado (lo comprueba
`test/functions/demo-fixture.test.js`). El generador es determinista (PRNG con semilla fija): una
regeneración sin cambios produce el mismo JSON.

### Regenerar el fixture

```bash
npm --prefix functions run build:demo-fixture -- --output /ruta/al/fixture.json
npm --prefix functions run seed:demo -- --input /ruta/al/fixture.json --dry-run
```

El generador está en `functions/scripts/lib/demo-fixture.mjs`. Cualquier cambio de contrato en
Assets, Liabilities, Income, Expenses, Tracker o `financialYears` debe reflejarse allí y en
`test/functions/demo-fixture.test.js`, que falla si el fixture incumple un validador o el cálculo
canónico. Cambiar la fecha de referencia exige regenerar el fixture y revisar
`DEMO_REFERENCE_DATE`, `DEMO_OBSERVED_MONTH` y `DEMO_FINANCIAL_YEAR`.

### Sustituir una instancia sembrada

1. Generar y validar el fixture (`--dry-run`).
2. Sembrarlo en un emulador vacío y verificar Dashboard, Progress, Plan, Strategy, Expenses/Tracker y
   Milestones.
3. Con autorización explícita y backup, ejecutar el seed en producción (ver [Producción](#producción)).
   Reemplazar una instancia existente exige además `--allow-overwrite`: el seed no borra documentos
   que el fixture nuevo ya no incluya, así que un cambio de IDs requiere borrar antes el subárbol.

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
- `whatIfStrategies` en `schemaVersion: 3`, sin hipótesis propias salvo las que el escenario quiera mostrar;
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
