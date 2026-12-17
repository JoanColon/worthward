# Migración al contrato de snapshots mensuales

Completa los workspaces existentes con los campos que exige
[`financialYears`](../DATA_MODEL.md#financialyearsyyyy): vínculos, ownership, capital original y
`moduleStatus` en cada mes, y la decisión de sync explícita en los vínculos del modelo. No cambia
importes, IDs, estados de mes ni `updatedAt` de los documentos `model*`.

Los comandos se ejecutan desde `functions/`. Contra producción añade
`--project cost-of-life-f23b2 --credential firebase-cli`. Mapeos y backups contienen datos
financieros: el script exige que vivan fuera del repositorio.

## 1. Preparar (solo lectura)

```bash
node scripts/migrate-snapshot-contract.mjs prepare --project <id> --out <directorio> [--workspace <id>]
```

Por workspace genera `<id>.review.md` (para leer) y `<id>.mapping.json` (lo que se aplicará). Un
mapeo existente no se sobrescribe. Sin `--workspace` incluye todos salvo el demo.

## 2. Revisar

Los meses cerrados nunca registraron estos datos: el mapeo propone valores y hay que confirmarlos.
Se corrigen editando `value` en `history`, `moduleStatus` o `model`. Para que un valor cambie solo en
algunos meses, divide la entrada en dos con distintos `periods`. `null` significa desconocido o sin
vínculo. El mes abierto no aparece: se completa desde el modelo vigente.

## 3. Comprobar (solo lectura)

```bash
node scripts/migrate-snapshot-contract.mjs apply --project <id> --mapping <archivo.mapping.json>
```

Lista los documentos y campos que se escribirían, o los bloqueos (un vínculo a un ítem que no existía
ese mes, un ownership que no suma 100, un valor sin revisar). Con un solo bloqueo no se escribe nada.

## 4. Aplicar

```bash
WORTHWARD_TRANSITION_CONFIRM=<id> node scripts/migrate-snapshot-contract.mjs apply \
  --project <id> --mapping <archivo.mapping.json> --backup-dir <directorio> --apply
```

Guarda y verifica un backup de cada documento antes de escribir. Cada documento se escribe en una
transacción y solo si no cambió desde la lectura; `status: "partial"` indica conflictos: se vuelve a
ejecutar `prepare` en otro directorio. Es idempotente.

## 5. Deshacer

```bash
node scripts/migrate-snapshot-contract.mjs restore --project <id> --backup <archivo> [--apply]
```

Sin `--apply` solo informa. Los documentos editados después de la migración se dejan intactos.

## Orden en producción

1. Preparar y revisar el mapeo.
2. Desplegar Functions.
3. Aplicar la migración a continuación, sin esperar. Si hubo actividad entre medias, `apply` sin
   `--apply` dirá si falta revisar algo.
4. Desplegar Hosting. Antes de migrar, la app nueva no excluiría la hipoteca de la vivienda habitual
   del Financial Freedom de los meses cerrados.
5. Regenerar el demo según [DEMO.md](DEMO.md).

Evita hacerlo el día 1 de mes, mientras corre el cierre mensual.
