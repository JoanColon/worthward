# Operación del demo

El contrato de seguridad del demo está en [`../ACCESS_CONTROL.md`](../ACCESS_CONTROL.md). Este
documento cubre validación y seed. La evidencia de la carga de 2026-11-27 está archivada en
[`../archive/demo-firestore-validation-2026-11-27.md`](../archive/demo-firestore-validation-2026-11-27.md).

## Fixture

El seed acepta un JSON con documentos bajo `workspaces/worthward_demo`. El script:

- valida rutas y estructura conocida;
- normaliza marcadores de timestamp;
- adapta el scenario demo estable cuando corresponde;
- es create-only por defecto;
- exige `--allow-overwrite` para reemplazar datos;
- rechaza producción salvo autorización técnica explícita adicional.

También valida el contrato canónico de Expenses y Tracker antes de conectar con Firestore:

- `modelExpenses.entryMode` canónico;
- Tracker v2 sin totales ni jerarquía derivada persistida, con reconciliaciones que contienen solo
  `decision`;
- un `financialYears/{YYYY}` v2 y un snapshot mensual correspondiente para cada periodo del Tracker;
- referencias de Tracker presentes en ese snapshot (pueden no existir ya en el modelo vigente);
- `source`, `actual` y `effective` de cada ítem coherentes con su decisión según el reconciliador
  canónico.

La existencia de flags de producción no constituye aprobación para usarlos.

## Validación en seco

```bash
npm --prefix functions run seed:demo -- \
  --input /ruta/al/fixture.json \
  --dry-run
```

Revisa número de documentos, rutas, correcciones y warnings antes de escribir.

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

## Regeneración independiente

Regenerar `worthward_demo` nunca recorre ni modifica workspaces reales. No existe una fixture completa versionada en este repositorio: debe
prepararse el JSON operativo con todos los documentos deseados del demo y validarse primero con el
seeder actual.

Procedimiento preparado:

1. Actualizar la fixture externa para que Expenses, `expenseTracking`, reconciliaciones y
   `financialYears` cumplan las validaciones anteriores.
2. Ejecutar `seed:demo --dry-run` y cargarla en un emulador vacío.
3. Verificar Expenses/Tracker, scopes de ambos miembros, reconciliaciones y los doce meses de 2026.
4. Crear un backup administrado del demo remoto y comprobar su recuperación.
5. Con autorización independiente, eliminar recursivamente solo `workspaces/worthward_demo`, volver
   a sembrarlo con la fixture validada y hacer el smoke test.

`--allow-overwrite` por sí solo no constituye una regeneración completa, porque no elimina
documentos antiguos que ya no estén en la fixture. La eliminación del árbol reservado y el seed
deben pertenecer a la misma ventana operativa. Ninguno de estos pasos se ejecuta sobre producción como parte de esta preparación.
