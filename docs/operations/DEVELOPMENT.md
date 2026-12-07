# Desarrollo local

## Requisitos

- Node.js `^22.12`, `^24` o `>=26`.
- Yarn Classic para SPA y `src-capacitor/` según la convención vigente.
- npm para `functions/`.
- Firebase CLI para emuladores.
- Chrome para Google Auth web.
- Java 21, Android Studio y SDK 36 para Android.

`.java-version` fija Java 21 para herramientas compatibles.

## Instalación

```bash
yarn install --frozen-lockfile
yarn --cwd src-capacitor install --frozen-lockfile
npm --prefix functions ci
```

La raíz contiene dos lockfiles. No los regeneres ni elimines hasta resolver P-002 en
[`../DECISIONS.md`](../DECISIONS.md).

## SPA conectada a Firebase configurado

```bash
yarn dev
```

La configuración pública del SDK vive en `src/firebase/firebase.js`. `VITE_APP_URL` es opcional para
el origen de invitaciones en Capacitor. Un arranque normal no usa emuladores.

## Emuladores integrados

Terminal 1:

```bash
npm run emulators:start
```

Terminal 2, opcionalmente carga el demo:

```bash
npm run emulators:seed-demo -- --input /ruta/al/fixture.json
```

Terminal 3:

```bash
npm run dev:emulators
```

Ese script activa `VITE_USE_FIREBASE_EMULATORS=true` y usa `worthward-local`. El SDK conecta Auth
9099, Firestore 8080 y Functions 5001 en `127.0.0.1`. Solo se permite en desarrollo web; Capacitor
queda excluido.

La UI de emuladores usa el puerto 4000. Los datos en memoria desaparecen al detener la suite si no
se configura import/export.

## Validación ordinaria

```bash
npm run lint:check
npm test
npm run build
```

Usa `npm run test:rules` para autorización/demo. Consulta [`../TESTING.md`](../TESTING.md) para
seleccionar checks proporcionales.

## Android local

```bash
npm run android:dev
npm run android:sync
```

Confirma `java -version` antes de Gradle. No modifiques archivos generados en `android/build`,
`app/build`, `src-capacitor/www` o caches para resolver una tarea de código fuente.

## Reset puntual de Expenses Tracker (solo desarrollo)

`functions/scripts/reset-expense-tracker.mjs` elimina los datos de Tracker (`expenseTracking/*`,
`modelConfig/expenseTracking`, subcolecciones huérfanas) y restablece los valores derivados de
Tracker en `financialYears` mediante `applyTrackingMonth` con un mes vacío; no reimplementa
fórmulas ni toca Planning, posiciones ni otros módulos.

```bash
npm --prefix functions run reset:expense-tracker -- --project PROJECT_ID            # dry-run
WORTHWARD_TRACKER_RESET_CONFIRM=PROJECT_ID npm --prefix functions run \
  reset:expense-tracker -- --project PROJECT_ID --apply [--workspace ID] [--allow-closed-periods]
npm --prefix functions run reset:expense-tracker -- --project PROJECT_ID --restore FILE --apply
```

Es idempotente. Escribe un backup por workspace en `~/worthward-backups/` (fuera del repo) antes
de modificar y verifica después que no quedan datos de Tracker, que Planning y los totales
estimados no cambiaron y que `effective == estimated`. Los meses anteriores al corriente solo se
modifican con `--allow-closed-periods`. Reporta, sin modificarlas, las referencias antiguas de
Planning (`isRemainingEstimate`, `remainingEstimateLevel`, `${categoryId}_other`); para corregirlas
véase «Normalización del modelo de Expenses».

## Limpieza puntual de usuarios y workspaces

`functions/scripts/cleanup-users-workspaces.mjs` conserva una lista explícita de usuarios
(`--keep-user`), todos sus workspaces y `worthward_demo`, y elimina el resto reutilizando
`deleteWorkspaceData` y `deleteAccountData`. Dry-run por defecto.

```bash
npm --prefix functions run cleanup:users-workspaces -- --project PROJECT_ID \
  --keep-user UID_A --keep-user UID_B                      # dry-run
WORTHWARD_CLEANUP_CONFIRM=PROJECT_ID npm --prefix functions run cleanup:users-workspaces -- \
  --project PROJECT_ID --keep-user UID_A --keep-user UID_B \
  --apply --expect-users N --expect-workspaces M            # recuentos del dry-run
```

Escribe un backup en `~/worthward-backups/user-cleanup/` antes de borrar y se restaura con
`--restore FILE --apply`. Authentication no es restaurable. Se niega a ejecutar si un workspace
conservado perdería a su propietario, y verifica después un plan vacío y datos conservados
idénticos. No cancela suscripciones de Google Play fuera de Firestore.

## Normalización del modelo de Expenses (datos heredados)

`functions/scripts/normalize-expense-model.mjs` lleva los documentos persistidos de Planning al
contrato actual sin cambiar importes, calendarios, ownership, necessity ni `itemId`:

- `entryMode` ausente pasa a `detailed`;
- `${categoryId}_other` pasa a `${categoryId}_unclassified` en `modelExpenses`, en los snapshots de
  `financialYears` (solo la clave de subcategoría; el subárbol se mueve íntegro) y en
  `modelConfig/expenseTracking`;
- un residual detallado recibe `isUnclassified: true` y `unclassifiedLevel`, y
  `isRemainingEstimate`/`remainingEstimateLevel` se eliminan.

```bash
npm --prefix functions run normalize:expense-model -- --project PROJECT_ID --workspace ID            # dry-run
WORTHWARD_NORMALIZE_CONFIRM=PROJECT_ID npm --prefix functions run normalize:expense-model -- \
  --project PROJECT_ID --workspace ID --apply [--allow-closed-periods]
npm --prefix functions run normalize:expense-model -- --project PROJECT_ID --restore FILE --apply
```

Es idempotente y el dry-run es el modo por defecto. `--apply` exige `--workspace`, escribe un backup
en `~/worthward-backups/expense-model-normalization/` y comprueba después que los valores de los
snapshots no cambiaron, que no quedan identificadores antiguos y que Planning cumple el contrato
(`contractViolations`: un total simple es el único item activo; un residual detallado está
marcado; ningún gasto conocido vive en Unclassified). Los ids antiguos en
meses anteriores al corriente solo se renombran con `--allow-closed-periods`. Un item ambiguo o con
`entryMode` no soportado se informa como bloqueo y no se modifica.
