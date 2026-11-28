# Ciclo de vida Pro y suspensión de modelos

## Estado

Fase 1 completada y cinco decisiones funcionales aprobadas el 28 de noviembre de 2026. Fase 2
implementada y validada localmente salvo la suite de Rules indicada al final. No se han desplegado
cambios.

## Objetivo

Mantener Worthward Free plenamente manual y reservar para Pro las automatizaciones, modelos
avanzados y Strategy, sin eliminar modelos ni alterar periodos financieros cerrados cuando termina
el entitlement de un workspace.

## Contexto y evidencia

- `ProFeatureGate.vue` monta hoy el `router-view` aunque la ruta esté bloqueada.
- El acceso efectivo de invitados procede de `workspace.entitlement`, pero el temporizador del
  layout se alimenta del vencimiento de la cuenta conectada.
- `PlanPage.vue` calcula resultados de Strategy sin condicionar la simulación al Pro del workspace.
- `valueSource` ya representa `manual` o `model` en assets. Los inmuebles v2 lo fuerzan a `model`;
  liabilities y portfolios todavía no tienen un contrato equivalente.
- `calculatePositionsAt()` calcula inmuebles e hipotecas por la mera presencia de `detail` y la
  fecha solicitada.
- `refreshModeledPositions()` persiste esos cálculos sin comprobar entitlement ni fuente efectiva.
- Las sincronizaciones de portfolios y el cierre mensual no comprueban Pro. Una respuesta de
  Google Sheets puede persistirse sin revalidar entitlement o autoridad después del fetch.
- Los gastos hipotecarios y dividendos enlazados conservan relaciones, pero su automatización se
  decide actualmente por la existencia del vínculo, no por la autoridad efectiva del modelo origen.
- Los meses cerrados de `financialYears` ya se preservan; esta garantía debe mantenerse al resolver
  posiciones suspendidas.

## Alcance

- Rutas y previews Pro, mensajes de bloqueo y caducidad reactiva por workspace.
- Estado efectivo `manual`, `active` o `paused` para inmueble, hipoteca y portfolio.
- Suspensión de cálculos, escrituras y sincronizaciones; conservación del último valor efectivo.
- Cambio explícito a gestión manual y reanudación segura.
- Autoridad derivada sobre gasto hipotecario y dividendos vinculados.
- Proyección anual, cierre mensual, historial, concurrencia, demo y workspaces compartidos.
- Tests de dominio, servicios, Functions, seguridad, router/UI y ciclo completo.

## Fuera de alcance

- Convertir workspaces adicionales o compartidos en solo lectura al perder Pro (P-001).
- Cambiar fórmulas financieras, crear OAuth para Sheets o rediseñar la aplicación.
- Añadir capitalización automática a Cash.
- Crear colecciones de modelos suspendidos o duplicar documentos financieros.
- Reconstruir meses cerrados o desplegar a producción.

## Contrato técnico propuesto

### Entitlement del workspace

Extender la proyección existente, sin crear una colección nueva:

```js
entitlement: {
  tier: 'free' | 'pro',
  expiresAt: Timestamp | null,
  lastProEndedAt: Timestamp | null,
  updatedAt: Timestamp,
}
```

`lastProEndedAt` registra el instante autoritativo de la última pérdida de Pro. No concede acceso ni
describe el motivo comercial. El acceso continúa dependiendo exclusivamente de `tier` y
`expiresAt` contra el reloj.

Reglas de escritura:

- vencimiento natural: usar el `expiresAt` efectivo que terminó;
- revocación o pérdida inmediata: usar el instante autoritativo de la transición backend;
- reconciliación tardía: conservar la fecha efectiva anterior, no la hora del job si se conoce;
- reactivación: conservar `lastProEndedAt` como historia mínima; un Pro vigente lo ignora;
- trial expirado todavía proyectado como `tier: pro`: su `expiresAt` vencido ya actúa como corte y se
  copia a `lastProEndedAt` cuando una reconciliación materialice Free.

La fecha efectiva de cálculo suspendido será:

```text
cutoff = entitlement Pro vencido ? expiresAt : lastProEndedAt
effective date = min(fecha solicitada, cutoff)
```

Esta referencia permite congelar modelos deterministas sin escribir masivamente todos los
documentos cuando termina Pro.

### Autoridad persistida y estado derivado

Reutilizar `valueSource` como decisión de autoridad en los documentos que tengan un modelo capaz de
controlar su valor L2:

```text
valueSource = model | manual
```

No persistir `paused`. Resolverlo en una utilidad compartida según:

```text
sin modelo controlador                         -> manual
modelo + valueSource manual                    -> manual
modelo + valueSource model + workspace Pro     -> active
modelo + valueSource model + workspace Free    -> paused
```

Compatibilidad para documentos sin el campo:

- inmueble con `detail.realEstate.schemaVersion === 2`: `model`;
- hipoteca con `detail.mortgage.schemaVersion === 2`: `model`;
- portfolio con conexión válida a Google Sheets: `model`;
- Cash, modelos simples y cualquier otro documento: `manual`.

Las nuevas escrituras normalizarán el campo; no se requiere migración previa. Cash conserva su saldo
manual: sus parámetros Pro no se consideran un modelo controlador de L2.

### Metadatos del valor L2

No duplicar el importe congelado. `currentValue` o `balance` conserva el valor base y el resolver
produce el efectivo cuando el modelo está activo o pausado. Al pasar explícitamente a manual se
materializa el valor efectivo de corte en el campo L2.

Si durante la implementación los metadatos actuales no permiten distinguir una observación manual
de un traslado de modelo, añadir opcionalmente al documento controlador:

```js
valueAsOfDate: 'YYYY-MM-DD'
valueAsOfKind: 'observed' | 'model_snapshot'
```

No son una segunda fuente de valor. `model_snapshot` identifica el valor trasladado al pasar a
manual; una edición manual posterior cambia ambos metadatos a la fecha observada y `observed`.
Portfolio reutilizará además `cache.dataUpdatedAt`; la hipoteca conserva `balanceAnchor` para
reconciliación. La necesidad de estos dos campos se confirmará con tests de proyección antes de
persistirlos.

## Transiciones aprobables

### Pérdida de Pro

- El backend registra o conserva la fecha de corte del entitlement.
- No modifica `valueSource`, modelos, relaciones ni estrategias.
- Inmueble e hipoteca con fuente `model` pasan a `paused` por derivación y se calculan como máximo a
  la fecha de corte.
- Portfolio deja de sincronizar y conserva `currentValue`, cache, URL y dividendos importados.
- El gasto hipotecario conserva su último calendario persistido como gasto Free recurrente, sin
  volver a derivarlo del modelo suspendido.
- El ingreso de dividendos conserva su último cálculo persistido, sin nuevas importaciones.
- Reconstrucciones causadas por operaciones Free usan el valor congelado y no activan L3.

### Switch to manual management

Operación backend explícita y transaccional; no se implementa como actualización ordinaria del
documento completo:

1. comprobar membership, demo, modelo anterior y estado final permitido;
2. resolver el valor efectivo a la fecha de corte;
3. escribirlo en `currentValue` o `balance` y cambiar `valueSource` a `manual`;
4. preservar `detail`, URL/cache y todas las relaciones;
5. desbloquear el L2 y los campos editables de documentos vinculados;
6. reconstruir únicamente secciones abiertas afectadas.

La relación (`liabilityId` o `portfolioAssetId`) permanece, pero deja de conceder autoridad
automática mientras el origen sea manual.

### Recuperación de Pro

- Los documentos todavía `model` vuelven de `paused` a `active` automáticamente.
- Los documentos `manual` continúan manuales hasta una acción explícita.
- Inmueble: `Resume original model` muestra primero el valor derivado y, al confirmar, cambia a
  `model`; no crea un anclaje ni altera compra/fecha.
- Hipoteca: `Use latest balance` valida y crea un nuevo `balanceAnchor` con la observación manual;
  `Resume original model` conserva el anclaje previo y muestra el saldo resultante antes de
  confirmar. Ninguna opción modifica cuota, interés o plazo silenciosamente.
- Portfolio: la reanudación mantiene `manual` hasta que el fetch termine y una transacción revalide
  Pro, URL, vínculo y estado anterior. Solo entonces actualiza valoración/dividendos y cambia a
  `model`; un fallo deja todo en manual.

Los meses cerrados durante Free no se reconstruyen. Tras reactivar, el valor corriente puede volver
al resultado contractual actual del modelo, pero solo se aplica hacia la posición abierta y futura.

## Seguridad y concurrencia

- La resolución compartida vive en `functions/shared/`; el backend obtiene siempre el entitlement
  desde el workspace.
- `mutateFinancialModel` debe autorizar comparando documento anterior y resultado final. Un cliente
  Free no puede borrar/parcializar `detail` para eludir el gate.
- La transición a manual puede estar disponible en Free, pero solo mediante la operación limitada
  que conserva L3.
- Toda sincronización de Sheets comprueba Pro y `valueSource === model` antes del fetch y vuelve a
  leer workspace y asset en una transacción antes de persistir.
- Una respuesta iniciada antes de caducar Pro o antes de cambiar a manual se descarta.
- Los schedules omiten demo y automatizaciones de workspaces Free; el cierre mensual continúa sin
  requerir una sincronización premium exitosa.
- Los miembros heredan el entitlement del workspace. La cuenta del miembro nunca concede Pro al
  workspace del owner.

## UI y mensajes

- El gate renderiza alternativamente bloqueo o `router-view`; nunca ambos. Mientras workspace y
  entitlement no estén resueltos muestra loading, no contenido Pro.
- El timer se programa desde `activeWorkspace.entitlement.expiresAt` y se refresca al cambiar de
  workspace, recuperar foco o volver de background.
- El owner puede recibir mensajes de trial/suscripción usando sus documentos privados. Un miembro
  cuyo owner perdió Pro recibe siempre el mensaje genérico del workspace y no un CTA de compra
  individual.
- Plan mantiene el punto de entrada comercial, pero no carga configuración Strategy ni construye
  resultados personalizados sin Pro del workspace.
- What If permanece Free.

## Dependencias y riesgos

- Billing y trial escriben hoy proyecciones de entitlement por caminos distintos; ambos deben usar
  una única transición que preserve la fecha de corte.
- El schedule de cierre mensual sincroniza todos los portfolios y actualmente convierte un fallo de
  Sheets en fallo de cierre. Deben desacoplarse para Free.
- Los normalizadores cliente reconstruyen objetos completos; podrían borrar campos avanzados si no
  se separa la mutación básica de la transición de autoridad.
- Un workspace puede tener muchos modelos. La derivación por fecha evita una escritura masiva al
  vencer, pero exige pasar contexto de gestión a todas las rutas de cálculo.
- La granularidad histórica es mensual. Una pérdida y recuperación dentro del mismo mes no genera
  dos posiciones intramensuales; la posición abierta refleja el último estado válido y los cierres
  anteriores permanecen intactos.

## Fases de implementación propuestas

1. Contrato compartido y compatibilidad: resolver estado, fecha efectiva y fallbacks legacy.
2. Entitlements: transición autoritativa, timer por workspace y mensajes fiables.
3. Gate y Strategy: desmontaje real de rutas y eliminación de previews Pro en Free.
4. Suspensión backend: cálculos fechados, rebuilds, schedules y portfolio con revalidación.
5. Gestión manual: operación segura, forms L2 y relaciones de expenses/income.
6. Reanudación: inmueble, hipoteca y portfolio con reconciliación específica.
7. Histórico, cierre mensual y ciclo integrado; documentación canónica.

Cada bloque debe terminar con tests focalizados. No se integrará una transición que permita dos
fuentes activas, aunque eso obligue a mantener el bloque tras un flag interno hasta completarlo.

## Criterios de aceptación

- Ninguna ruta Pro monta su página cuando el workspace no tiene Pro.
- Ningún cálculo, rebuild, schedule o respuesta externa avanza un modelo pausado.
- El valor pausado coincide con el efectivo en la fecha autoritativa de pérdida.
- Free permite editar L2 solo después de la transición explícita a manual cuando existía autoridad
  de modelo.
- Cambiar a manual conserva todos los detalles y vínculos L3.
- Reactivar Pro no cambia automáticamente documentos elegidos como manuales.
- Reanudar no sobrescribe observaciones sin preview/confirmación y validación.
- What If, Progress y cierre mensual funcionan en Free.
- Meses cerrados y demo permanecen inmutables.
- Owner/member, expiración offline, carreras de Sheets y varios ciclos Pro-Free-Pro están cubiertos.

## Validación prevista

- Tests unitarios de resolución de estado, cutoff y compatibilidad legacy.
- Tests de billing/trial para cancelación vigente, expiración, revocación y ciclos repetidos.
- Tests de `financial-model`, `financial-years`, mortgage, real estate y portfolio.
- Tests de servicios/stores/router y montaje/desmontaje del gate.
- Tests de Rules/callables para owner, member, Free, Pro, expirado y demo.
- Ciclo integrado con emuladores.
- `npm run lint:check`, `npm test`, `npm run test:rules` y `npm run build`.
- Revisión manual de `/design-system` y páginas afectadas a 360, 390, 768, 1024 y 1440 px.

## Decisiones aprobadas

1. `lastProEndedAt` será la referencia temporal mínima del workspace.
2. `valueSource` representará la decisión de autoridad también para hipoteca y portfolio, con los
   fallbacks legacy descritos.
3. Al reactivar automáticamente un modelo pausado puede reaparecer su valor contractual actual, sin
   rellenar ni reescribir los meses Free cerrados.
4. Un gasto hipotecario pausado continúa como recurrente por el último importe persistido, incluso
   si el calendario contractual habría terminado durante Free.
5. `valueAsOfDate/valueAsOfKind` solo se añadirán si los tests demuestran que los metadatos actuales
   no distinguen correctamente observación y traslado.

## Resultado de fase 2

- Contrato compartido, cutoff de entitlement y compatibilidad legacy implementados.
- Gates, mensajes, expiración reactiva por workspace y Strategy en Free adaptados.
- Cálculos, reconstrucciones, cierre y sincronización de portfolios respetan pausa y concurrencia.
- Cambio a manual y reanudación específica de inmueble, hipoteca y portfolio implementados.
- Gastos hipotecarios y dividendos vinculados derivan autoridad del modelo origen.
- No fueron necesarios `valueAsOfDate/valueAsOfKind`: el cutoff, `balanceAnchor`, fechas de cache y
  metadatos de `financialYears` distinguen los casos cubiertos sin duplicar el valor.

Validación local registrada: `npm run lint:check`, `npm test` (495 tests) y `npm run build`. La suite
`npm run test:rules` no pudo iniciar el emulador porque el entorno restringido denegó los puertos
locales (`EPERM`); no llegó a ejecutar tests. La revisión visual manual multidispositivo queda
pendiente y no se ha desplegado.
