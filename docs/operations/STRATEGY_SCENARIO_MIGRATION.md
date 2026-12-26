# Migración de los escenarios de Your Strategy

Adapta los escenarios guardados en `workspaces/{id}/modelConfig/whatIfStrategies` al contrato que
amortiza todas las deudas (ver [`../plans/active/strategy-debt-freed-cash-flow.md`](../plans/active/strategy-debt-freed-cash-flow.md)):
cada escenario gana `freedDebtPayments` (`spend` por defecto) y pierde `selectedLiabilityId`.
También pierde `investmentYields` (rentabilidad por dividendos manual): el yield procede solo del
modelo financiero (ver [`../FINANCIAL_ENGINE.md`](../FINANCIAL_ENGINE.md)).

No cambia ningún otro campo, escenario, ID, `updatedAt` ni `updatedBy`. Un escenario que ya cumple el
contrato se deja como está, y el script es idempotente.

La app ya no lee `selectedLiabilityId` ni `investmentYields`: el normalizador los descarta. Aun así, la migración se aplica
cuando la versión que lo retira esté desplegada, para que ningún cliente antiguo lo siga usando.

Los comandos se ejecutan desde `functions/`. Contra producción añade
`--project cost-of-life-f23b2 --credential firebase-cli`. El backup contiene datos financieros: el
script exige que viva fuera del repositorio.

## 1. Dry-run (solo lectura)

```bash
node scripts/migrate-strategy-scenarios.mjs apply --project <id> [--workspace <id>]
```

Lista, por workspace, los escenarios que cambiarían y qué campo se añade o se quita. Sin
`--workspace` incluye todos salvo el demo. Un documento sin `scenarios` aparece como bloqueo y no se
escribe nada.

## 2. Aplicar

```bash
WORTHWARD_TRANSITION_CONFIRM=<id> node scripts/migrate-strategy-scenarios.mjs apply \
  --project <id> --backup-dir <directorio> --apply
```

Guarda y verifica un backup de cada documento antes de escribir. Cada documento se escribe en una
transacción y solo si no cambió desde la lectura; `status: "partial"` indica conflictos: se repite el
dry-run y se vuelve a ejecutar.

## 3. Deshacer

```bash
node scripts/migrate-strategy-scenarios.mjs restore --project <id> --backup <archivo> [--apply]
```

Sin `--apply` solo informa. Los documentos editados después de la migración se dejan intactos.
