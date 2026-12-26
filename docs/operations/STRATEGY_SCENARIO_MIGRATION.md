# Migración de los escenarios de Your Strategy

Convierte `workspaces/{id}/modelConfig/whatIfStrategies` de `schemaVersion: 2` a `3`. Las reglas de conversión están
en el [contrato](../plans/completed/dynamic-strategy-contract.md#8-migración-v2--v3) y los campos, en
[`DATA_MODEL.md`](../DATA_MODEL.md).

Solo cambian `schemaVersion` y los campos sustituidos de cada escenario. IDs, nombres, orden, escenario activo,
`updatedAt` y `updatedBy` se conservan. Un documento en versión 3 no se toca, así que se puede repetir.

Ejecutada en producción el 2026-12-26. La guía se conserva para restaurar el backup o migrar un documento antiguo.

El script lee también el Financial Model de cada workspace, sin escribirlo, para separar cada rentabilidad total en
apreciación y renta. El resultado depende de las rentas vinculadas en ese momento.

Los comandos se ejecutan desde `functions/`, con el repositorio completo. Contra producción añade
`--project cost-of-life-f23b2 --credential firebase-cli`. El backup contiene datos financieros: el script exige que
viva fuera del repositorio.

## Orden de publicación

Cada paso contra producción necesita autorización expresa.

1. Dry-run y revisión.
2. Publicar las Rules. Desde aquí, las apps antiguas no pueden guardar estrategias y no sobrescriben las migradas.
3. Repetir el dry-run y aplicar, con backup.
4. Publicar Functions y app sin demora. Hasta entonces, la app antigua muestra las estrategias migradas con
   rentabilidades por defecto; después, la nueva da error con las que no estén migradas.
5. Volver a cargar el demo ([`DEMO.md`](DEMO.md)): el script no lo incluye.

## 1. Dry-run (solo lectura)

```bash
node scripts/migrate-strategy-scenarios.mjs apply --project <id> [--workspace <id>]
```

Sin `--workspace` incluye todos los workspaces salvo el demo. Por escenario muestra las hipótesis resultantes y, por
clase, el total guardado, el yield bruto y la apreciación. `appreciationPercent: null` significa que el total era el
estimado y pasa a seguir al modelo.

`review` lista lo que conviene revisar; no impide migrar:

| Aviso                   | Significado                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `negative-appreciation` | El total guardado es menor que la renta vinculada: la apreciación queda negativa.     |
| `income-above-estimate` | La renta supera al estimado de la clase: la apreciación queda en 0 % y sube el total. |
| `unused-tax-removed`    | Había un impuesto guardado que no se aplicaba y se elimina.                           |

`blockers` impide migrar: versión desconocida, documento sin escenarios, escenario sin id o un valor fuera de rango. Un
bloqueo detiene toda la ejecución. Se corrige el documento o se migran los demás con `--workspace`.

## 2. Aplicar

```bash
WORTHWARD_TRANSITION_CONFIRM=<id> node scripts/migrate-strategy-scenarios.mjs apply \
  --project <id> --backup-dir <directorio> --apply
```

Guarda y verifica un backup de cada documento antes de escribir. Cada documento se escribe en una transacción y solo si
no cambió desde la lectura; `status: "partial"` indica conflictos: se repite el dry-run y se vuelve a ejecutar.

## 3. Deshacer

```bash
node scripts/migrate-strategy-scenarios.mjs restore --project <id> --backup <archivo> [--apply]
```

Sin `--apply` solo informa. Los documentos editados después de la migración se dejan intactos. Deshacer exige volver
también a las Rules y la app anteriores.
