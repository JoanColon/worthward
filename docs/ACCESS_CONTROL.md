# Acceso, billing y seguridad

## Capas de control

Worthward separa:

1. **Visibilidad:** rutas, botones y gates de la SPA.
2. **Capacidad comercial:** funciones de `functions/shared/billing/entitlements.js`.
3. **Autorización:** Firestore Rules y validaciones de Functions/Admin SDK.

Ocultar una acción nunca sustituye la autorización efectiva.

## Autenticación

Firebase Auth admite email/contraseña y Google. El router espera la resolución de sesión. Las rutas
bajo `/home` requieren autenticación; los tokens de invitación pueden abrir su ruta pública y pedir
login antes de consumirse.

El trial exige además email verificado. No se documentan ni almacenan credenciales o secretos en el
repositorio.

## App Check

La app Android atestigua con Play Integrity y la web con reCAPTCHA Enterprise
(`src/firebase/app-check.js`); el SDK JS adjunta el token a Firestore, Functions y Auth. App Check
todavía no está exigido: antes de activar _Enforcement_ o `enforceAppCheck`, las métricas deben
mostrar que web y Android publicados llegan verificados, porque las versiones sin token quedarían
bloqueadas. App Check no sustituye Auth, Rules ni las validaciones del backend.

## Membership, roles y ownership

- `memberIds` determina quién pertenece al workspace.
- `members[uid].role` determina owner o member y conserva datos de presentación.
- Solo owner puede crear invitaciones o ejecutar operaciones reservadas.
- Ownership financiero reparte importes; no concede membership ni permisos.

Las consultas de workspaces usan `memberIds array-contains`. Una entrada en `members` sin
`memberIds` no autoriza acceso.

## Matriz de capacidades

| Capacidad                                    | Free                      | Pro                       |
| -------------------------------------------- | ------------------------- | ------------------------- |
| Primer workspace editable                    | Sí                        | Sí                        |
| Workspaces adicionales                       | No                        | Sí                        |
| Escritura financiera ordinaria               | Sí                        | Sí                        |
| Plan y What If                               | Sí                        | Sí                        |
| Elementos del modelo por workspace           | Hasta 100 en total        | Sin límite                |
| Strategy                                     | No                        | Sí                        |
| Modelos Cash, inmueble, préstamo y portfolio | No                        | Sí                        |
| Invitar miembros                             | No                        | Owner, máximo 5 miembros  |
| Miembro invitado                             | Hereda tier del workspace | Hereda tier del workspace |

Los miembros invitados no adquieren Pro para su cuenta ni para otros workspaces.

El límite de elementos suma activos, pasivos, ingresos y gastos, incluidas las estimaciones por
categoría y los restos de un desglose (`FREE_MODEL_ITEM_LIMIT`). Lo aplican `mutateFinancialModel` y
la planificación de gastos, dentro de la transacción y solo cuando la operación añade elementos: por
encima del límite se sigue pudiendo editar y borrar. El rechazo es `resource-exhausted` con
`details.reason: model-item-limit`, y el cliente muestra el paso a Pro. Dos altas simultáneas en
secciones distintas pueden superarlo en unos pocos elementos.

## Cuenta, workspace y entitlement

`users/{uid}/private/subscription` representa la cuenta y su compra. El backend combina suscripción y
trial para resolver el entitlement efectivo. Cada workspace propio guarda una proyección mínima:
`tier`, `expiresAt` y `lastProEndedAt`.

Las operaciones dentro de un workspace usan esa proyección, permitiendo que los invitados hereden
capacidades sin leer datos privados del owner. La expiración se evalúa contra el reloj; un documento
con `tier: pro` vencido no concede acceso.

El cliente solo puede leer su suscripción/trial. Todas las escrituras pertenecen a Functions.

## Google Play

Producto estable: `worthward_pro`; base plan actual: `annual`.

`verifyGooglePlaySubscription` valida purchase token, producto, paquete, cuenta ofuscada y estado con
Google Play. Evita asignar un token a dos cuentas, persiste `billingPurchases` y proyecta entitlement
en los workspaces del owner. `reconcileGooglePlaySubscriptions` repite la reconciliación de forma
programada.

El cliente nunca concede Pro basándose únicamente en el resultado local de compra.

## Trial promocional

- duración: 30 días;
- activación manual y una vez por cuenta;
- requiere autenticación y email verificado;
- no se inicia si ya existe un Pro no procedente del trial;
- una activación repetida durante el trial es idempotente;
- al crearse, proyecta Pro sobre workspaces propios activos;
- al expirar, permanece consumido y no elegible;
- el aviso final se reclama una sola vez mediante callable.

La suscripción pagada tiene prioridad sobre un trial activo sin borrar su historia.

## Pérdida de Pro

Comportamiento implementado:

- no elimina workspaces, miembros ni datos;
- mantiene lectura y escritura financiera ordinaria para miembros;
- bloquea nuevos workspaces adicionales e invitaciones;
- desmonta las páginas Pro y bloquea Strategy y mutaciones avanzadas;
- suspende cálculos de modelos, sincronizaciones externas y su autoridad sobre flujos vinculados;
- congela los modelos deterministas en la fecha efectiva de pérdida y conserva el último valor
  importado de portfolios;
- permite una transición backend limitada a gestión manual que conserva `detail`, conexiones y
  relaciones;
- recuperar Pro reactiva los modelos que siguen siendo fuente; los elegidos como manuales requieren
  una reanudación explícita.

Los vínculos financieros (vincular, consultar y desvincular Portfolio–Dividends, Real
estate–Rental/Mortgage y Mortgage–Mortgage payment) forman parte del Financial Model básico y no
requieren Pro. Activar o mantener su automatización (`portfolioIncomeSync`, `mortgagePaymentSync`)
conserva las restricciones Pro: activarla exige Pro y una fuente compatible; perder Pro conserva la
relación y el flag configurado, y suspende la automatización efectiva.

`lastProEndedAt` conserva la fecha de corte tras materializar Free. Un vencimiento natural usa el
`expiresAt` terminado; una revocación inmediata usa el instante autoritativo del backend. El cliente
observa el entitlement de cada workspace y actualiza el gate al vencer, pero Functions vuelve a
validarlo y no confía en el estado enviado por la SPA. Una compra cancelada aún vigente mantiene Pro
hasta `expiresAt`.

La visión histórica describía además solo lectura para algunos workspaces. No está implementado;
consulta la decisión pendiente en [DECISIONS.md](DECISIONS.md).

## Firestore Rules

Rules permite:

- preferencias propias con whitelist de campos;
- lectura de workspaces por membership y lectura autenticada del demo;
- lectura de modelos y años por membership/demo;
- achievements para miembros de workspace activo;
- What If para miembros;
- Strategy solo con entitlement Pro no expirado.

Crear una invitación exige owner y Pro tanto en el gate callable como dentro de la transacción que
la persiste. Aceptarla vuelve a comprobar en la misma transacción el entitlement efectivo y el
límite vigente de miembros; una comprobación previa nunca concede capacidad después de caducar Pro.

`listWorkspaceInvites` y `revokeWorkspaceInvite` son exclusivas del owner y no dependen de Pro (un
owner sin Pro debe poder revocar). El listado devuelve solo invitaciones `pending` no caducadas, sin
token (solo se guarda su hash); revocar marca `status: 'revoked'`, tras lo cual la invitación deja de
poder consultarse o aceptarse. Una invitación `accepted` es ya una membership y no se revoca.

El owner es permanente: no se transfiere ni puede abandonar su workspace (solo eliminarlo con
`deleteWorkspace`). `removeWorkspaceMember` es la única operación de retirada de miembros: el owner
expulsa a otro miembro, un miembro sale por sí mismo y `deleteAccount` la reutiliza. En una
transacción pasa todo el ownership del miembro al owner, reconstruye el mes abierto y revoca la
membership (Rules solo reconocen `memberIds`). Una invitación aceptada por un antiguo miembro lo
reincorpora y borra su entrada de `formerMembers`.

`deleteAccount` elimina los workspaces propios (compartidos incluidos, sin transferirlos) y sale de
los ajenos con `displayName` anonimizado. Es reanudable: un reintento solo encuentra lo que quedó
pendiente y un workspace que su owner ya está borrando se ignora.

`updateWorkspaceSettings`: solo el owner cambia la divisa, y debe enviar `confirmNoConversion: true`
(los importes existentes no se convierten); cada miembro solo puede cambiar su propio nombre y
avatar, y el owner los de cualquiera. El servidor lo impone y valida iniciales y color; la UI solo
oculta controles.

Rules deniega:

- escritura cliente de modelos fuente, `expenseTracking` y `financialYears`;
- escritura cliente de `modelConfig/expenses`, `assets`, `liabilities` e `income`, cuya configuración
  (categorías, valores simples y ownership) se confirma con el modelo y la proyección mediante
  callable; solo `whatIf`, `whatIfStrategies` y `retirementScenarios` (estas dos requieren Pro) son del cliente;
- acceso cliente a invitaciones y compras;
- escritura en el demo;
- acceso no contemplado mediante fallback final.

Rules no replica todo el schema financiero. Functions valida relaciones, atomicidad, modelos
avanzados y operaciones privilegiadas.

`correctFinancialHistoryValue` corrige un valor histórico: exige autenticación, membership con
`canWrite` (no es una capacidad Pro), rechaza el demo y revalida membership, mes cerrado anterior al
calendario e ítem existente dentro de la transacción. `financialYears` sigue siendo de solo lectura
para el cliente (Rules sin cambios).

Tracker se muta mediante `mutateExpenseTracking`, que verifica membership, workspace activo,
onboarding, referencias y ownership dentro de la transacción. Registrar requiere un ítem activo
(total simple, detallado o Unclassified, con cualquier presupuesto), de categoría habilitada y de
subcategoría activada (`isExpenseTrackingEligible`, compartido con el cliente). Corregir una entrada existente conserva su `itemId`
y permite archivo/desactivación. Ninguna de estas operaciones concede Pro y el demo se rechaza antes
de cualquier escritura.

La revisión individual o agrupada usa esa misma frontera: valida todos los IDs antes de escribir,
compara los inputs esperados del preview dentro de la transacción y exige confirmación explícita
para aplicar tracked sin entradas. El scope de visualización no limita la decisión a un miembro:
la decisión afecta al ítem completo y el reconciliador distribuye su importe por ownership.
No se añaden capacidades comerciales ni permisos especiales para Monthly Summary.

Las preferencias de Tracker también son server-owned. Rules rechaza create/update de
`modelConfig/expenseTracking`; `configureExpenseTracking` usa la misma validación de membership,
workspace activo y demo de las operaciones transaccionales del modelo. No añade un gate Pro.

## Demo

`worthward_demo` es un workspace reservado:

- cualquier usuario autenticado puede leer el árbol soportado;
- no requiere membership ordinaria;
- no aparece como workspace real ni cuenta para límites;
- su selección es de sesión y no se guarda en preferencias;
- proyecta visibilidad contextual Pro sin modificar la cuenta;
- todas las escrituras se bloquean en UI, servicios, Rules y Admin SDK;
- triggers, schedules y mantenimiento automático lo omiten;
- What If, Strategy y Retirement se pueden explorar en memoria, sin persistencia.

La oferta del demo en la UI depende de `DEMO_ACCESS_ENABLED` (activo): el workspace se lista junto a
los reales de cualquier usuario autenticado. Desactivada, la instancia no se carga ni se ofrece, pero
toda la protección anterior permanece. El procedimiento operativo y el estado de la instancia están en
[operations/DEMO.md](operations/DEMO.md).

## Revisión de seguridad

Cuando cambie una operación:

1. identifica quién puede leer, escribir y ver;
2. diferencia owner, member, no miembro, demo, Free y Pro;
3. revisa cliente, Rules y Functions;
4. confirma que datos del cliente no conceden derechos;
5. añade tests unitarios y, si intervienen Rules, `npm run test:rules`;
6. prueba expiración y conservación de datos.
