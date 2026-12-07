# Limpieza y consolidación post-refactor

## Estado

Completado el 2026-12-07. Se desplegó la versión con `DEMO_ACCESS_ENABLED = false`, se borraron los
53 documentos de `workspaces/worthward_demo` (backup local fuera del repo) y se retiraron `legacyMix`
y la lectura de `valueSource` ausente. Las decisiones permanentes están en
[`../../DECISIONS.md`](../../DECISIONS.md), [`../../DATA_MODEL.md`](../../DATA_MODEL.md),
[`../../FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`../../operations/DEMO.md`](../../operations/DEMO.md).

## Compatibilidades que se conservan

| Ubicación                                  | Motivo                             | Condición                                   |
| ------------------------------------------ | ---------------------------------- | ------------------------------------------- |
| `financialYears` v1 y `source` por subcat. | Interpretar periodos cerrados      | Nunca: histórico inmutable                  |
| `necessity: null`                          | Gastos históricos no editados (10) | Decisión de producto sobre su clasificación |
| `contract.js`, `fixture-validation.js`     | Rechazan contratos obsoletos       | No se retiran                               |

## Datos redundantes (sin impacto, no se migran)

- 9 documentos del workspace real con un campo `id` igual al ID del documento (el productor ya no lo
  persiste).
- `modelConfig/income` con `schemaVersion: 2` en el workspace real.
- Cinco subcategorías con `source: tracked` y `actual: null` en meses no recalculados.

## Resultado de la fase 5

- Test de Rules corregido: el fixture esperaba que Tracker creara el gasto de Planning; Tracker solo
  conmuta preferencias, así que el test precarga gastos elegibles. Suite completa 14/14.
- i18n: 228 claves huérfanas eliminadas (solo existe `en-US`); las 466 restantes sin referencia
  literal se construyen dinámicamente y se conservan.
- CSS: no hay selectores huérfanos reales; los candidatos de la fase 1 (`chart-shell`,
  `welcome-shell`, `app-card__*`, `badge-*`) siguen aplicando. Se eliminaron `milestone-title--*`,
  `financial-kpi-overview__badge` y el estilo `with-period`.
- Código: se retiró el modo `breakdown` de `NetWorthHistoryChart` y los props sin consumidor
  (`badgeLabel`, `formattedPeriod`, `showClose`, `firstWorkspace`, `initialSubcategoryId`,
  `initialLegendLimit`).
- Dependencias: `@intlify/unplugin-vue-i18n` y `vite-plugin-checker` se usan desde `quasar.config.js`
  (cadenas); se conservan.
