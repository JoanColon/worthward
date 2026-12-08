# Transición de datos del historial financiero (Fase 7C)

Procedimiento único y controlado que retira los datos heredados de la materialización anual. Plan y
resultados: `docs/plans/active/financial-model-history-decoupling.md`. Sin esta transición la
aplicación funciona igual: el código 7B ignora esos datos.

## Cuándo ejecutarla

Solo después de desplegar el backend nuevo: el anterior reescribe `projectionState` y los meses 01–09 en
cada operación, así que cualquier borrado previo podría revertirse. La transición no requiere
compatibilidad con clientes Android anteriores (decisión del propietario).

## Comandos de producción (desde `functions/`)

```bash
cd functions
firebase firestore:databases:list --project cost-of-life-f23b2 >/dev/null   # refresca la sesión de la CLI
WS=$(node -e "const t=JSON.parse(require('fs').readFileSync(process.env.HOME+'/.config/configstore/firebase-tools.json')).tokens.access_token;fetch('https://firestore.googleapis.com/v1/projects/cost-of-life-f23b2/databases/(default)/documents/workspaces?pageSize=5',{headers:{Authorization:'Bearer '+t}}).then(r=>r.json()).then(j=>{if((j.documents||[]).length!==1)throw new Error('se esperaba un único workspace');console.log(j.documents[0].name.split('/').pop())})")

# 1. Dry-run: debe dar ok:true, blockers:[] y counts 9 / 1 / 2 / 3
node scripts/transition-financial-history.mjs --project cost-of-life-f23b2 --workspace "$WS" --credential firebase-cli

# 2. Aplicar: copia verificada + borrado + postvalidación (status "applied")
mkdir -p ~/worthward-backups
WORTHWARD_TRANSITION_CONFIRM=cost-of-life-f23b2 node scripts/transition-financial-history.mjs \
  --project cost-of-life-f23b2 --workspace "$WS" --credential firebase-cli \
  --apply --backup-dir ~/worthward-backups

# 3. Postvalidación independiente: debe dar ok:true, documents:[] y todos los counts a 0 salvo preservedMonths:3
node scripts/transition-financial-history.mjs --project cost-of-life-f23b2 --workspace "$WS" --credential firebase-cli
```

El paso 2 imprime `postValidation` (`ok: true`: rutas borradas ausentes y todo lo demás idéntico a la
copia) y la ruta del JSON. Si el estado final es `blocked` o `failed` (código de salida 2) no se ha
perdido nada que la copia no contenga.

Restauración (solo si hiciera falta; dry-run primero, `--apply` escribe):

```bash
node scripts/transition-financial-history.mjs --project cost-of-life-f23b2 --credential firebase-cli --restore ~/worthward-backups/<copia>.json
node scripts/transition-financial-history.mjs --project cost-of-life-f23b2 --credential firebase-cli --restore ~/worthward-backups/<copia>.json --apply
```

## Alcance exclusivo

En `workspaces/{workspace}/financialYears/2026`: `months.01`–`months.09` y `projectionState`. En el
asset de portfolio: `detail.portfolio.sync.financialProjectionDirty` y `pendingSections`. Octubre,
noviembre y diciembre y cualquier otro dato no se tocan.

## Script

`functions/scripts/transition-financial-history.mjs` (lógica en `functions/scripts/lib/`).

```bash
# Dry-run (por defecto): lee y valida, no escribe
node scripts/transition-financial-history.mjs --project cost-of-life-f23b2 --workspace <id>

# Aplicar (copia verificada primero; requiere confirmación explícita del proyecto)
WORTHWARD_TRANSITION_CONFIRM=cost-of-life-f23b2 node scripts/transition-financial-history.mjs \
  --project cost-of-life-f23b2 --workspace <id> --apply --backup-dir <directorio fuera del repo>

# Restaurar (dry-run por defecto; --apply escribe)
node scripts/transition-financial-history.mjs --project cost-of-life-f23b2 --restore <copia.json> [--apply]
```

Credenciales: Application Default Credentials estándar, o `--credential firebase-cli` para derivarlas
de `firebase login` (fichero temporal con permisos 0600 que se elimina al terminar). En un emulador
(`FIRESTORE_EMULATOR_HOST`) solo acepta un proyecto distinto del de producción.

- **Bloqueos (detienen sin escribir):** versión distinta de 2, año distinto, claves de mes
  inesperadas, mes 01–09 con estado de observación, ítem de gasto reconciliado en 01–09, documento de
  Tracker de 2026-01…09, meses 10/11 no cerrados o 12 ausente.
- **Copia:** JSON con `updateTime` y SHA-256 por documento y de todo el fichero, `wx` y 0600, fuera
  del repositorio, releído y verificado antes de escribir. Sin copia verificada no hay escritura.
- **Escritura:** una transacción por documento con precondición `lastUpdateTime`; solo rutas
  explícitas con `FieldValue.delete()`; se rechaza si los datos a borrar difieren de la copia.
  Idempotente. Postvalidación campo a campo contra la copia.
- **Restauración:** solo las rutas borradas, por documento; una ruta ausente se recrea, una igual se
  omite y una distinta (cambio legítimo posterior) nunca se sobrescribe.
- Los informes contienen recuentos, rutas, hashes y el id de proyecto; no importes ni el id del
  workspace.

## Pruebas

`test/integration/history-transition.emulator.test.js` (ver `docs/TESTING.md`).
