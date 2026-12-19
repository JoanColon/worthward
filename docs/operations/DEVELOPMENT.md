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

La raíz usa Yarn y `yarn.lock` es su único lockfile (P-002, cerrada en
[`../DECISIONS.md`](../DECISIONS.md)). No uses `npm install` ni `npm audit fix` en la raíz: npm
reescribe `yarn.lock`. Para auditar usa `yarn audit`.

### Vulnerabilidades conocidas y alcanzabilidad (revisadas 2026-12-13)

Las correcciones restantes exigen saltos mayores (`firebase` 13, `firebase-admin` 14) y se evalúan en
ramas separadas con la suite completa. `re2js` y `websocket-driver` se fuerzan mediante
`resolutions` (transitivas, no dependencias directas).

| Ámbito       | Paquete                                                                                                                                                 | Severidad   | Alcanzabilidad                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Raíz         | `@grpc/grpc-js` < 1.13.6 vía `firebase` (2 altas: `getAuthContext` con certificados; 2 bajas: mensajes de error del servidor)                           | Alta / baja | Ambas afectan al **servidor** gRPC con mTLS/handlers. El SPA y la app Capacitor ejecutan el SDK web en el navegador (fetch/WebChannel), que no carga `@grpc/grpc-js`. No alcanzable en producción.                    |
| Raíz         | `vite` 8.3.2 (vía `@quasar/app-vite`)                                                                                                                   | Dev         | Solo servidor de desarrollo; no forma parte del bundle.                                                                                                                                                               |
| `functions/` | `firebase-admin` 14 → `@google-cloud/*`, `google-gax`, `retry-request`, `teeny-request`, `gaxios`, `uuid`, `glob`, `minimatch`, `rimraf` (12 moderadas) | Moderada    | `uuid` (límite de buffer en v3/v5/v6 con `buf`), `glob`/`minimatch`/`rimraf` (patrones controlados por el atacante) solo son explotables si se pasan entradas externas; Functions no las pasa. Sin altas ni críticas. |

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

Terminal 2, opcionalmente carga un fixture canónico de demo (véase `operations/DEMO.md`):

```bash
npm --prefix functions run build:demo-fixture -- --output /ruta/al/fixture.json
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

## Tareas de VS Code

`.vscode/tasks.json` agrupa las operaciones habituales. Ejecútalas con Command Palette →
**Tasks: Run Task**:

- **Export sources for ChatGPT**: `npm run export:chatgpt`; genera `src.zip`, `functions.zip`,
  `test.zip` y `docs.zip`, y copia `firestore.rules`, `firestore.indexes.json`, `AGENTS.md`,
  `README.md` y `package.json` en `~/Downloads/Worthward-ChatGPT` (sustituye la exportación previa).
  Usa el working tree actual, excluye `node_modules`, secretos, `.env`, logs, cachés, backups y
  artefactos, valida los ZIP y abre la carpeta en Finder.
- **Run all tests**: `npm test`.
- **Run Firestore Rules tests**: `npm run test:rules`.
- **Lint all**: `npm run lint:check` (solo verificación).
- **Production build**: `npm run build`.
- **Pre-release validation**: lint, tests, Rules tests y build en secuencia; se detiene en el primer
  fallo. No despliega.

## Android local

```bash
npm run android:dev
npm run android:sync
```

Confirma `java -version` antes de Gradle. No modifiques archivos generados en `android/build`,
`app/build`, `src-capacitor/www` o caches para resolver una tarea de código fuente.

`android:dev` usa el proveedor de depuración de App Check. Busca el token en Logcat (filtro
`DebugAppCheckProvider`) y regístralo en Firebase Console → App Check → app Android → _Manage debug
tokens_. No lo guardes en el repositorio. Las builds sin modo desarrollo usan Play Integrity.

`npm run dev` (web, sin emuladores) también usa depuración: el token aparece en la consola del
navegador y se registra igual en la app web. La clave reCAPTCHA Enterprise no admite `localhost`.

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
