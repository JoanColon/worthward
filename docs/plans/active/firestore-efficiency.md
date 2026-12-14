# Simplificación y eficiencia de Firestore y Functions

## Estado

Fases 1 a 3 implementadas el 2026-12-15, sin commit ni despliegue. Pasan tests unitarios, de
integración y de Rules contra el emulador, lint y build. Pendientes: recorrido manual en escritorio y
Android, y fases 4 y 5. No hay mediciones de producción.

## Objetivo

1. Eliminar complejidad para mejorar mantenibilidad y legibilidad.
2. Limitar, dentro de lo razonable, las lecturas de Firestore y las invocaciones de Functions.

Regla de decisión: un cambio entra si borra código o lo deja igual de simple. Si añade código, debe
ahorrar lecturas en una operación frecuente o que crece con los datos.

## Contexto y evidencia

| Trabajo evitable                                                                    | Dónde                                                               |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Cada operación del Tracker lee todo `modelExpenses`                                 | `functions/features/expense-tracking/service.js`                    |
| Mutaciones que leen los meses del Tracker del año y usan uno                        | `financial-model/service.js`, `financial-model/expense-planning.js` |
| Activar o desactivar tracking lee año, Tracker y pasivos y no los escribe           | `financial-model/expense-planning.js`                               |
| El trigger de `modelConfig` repite la proyección ya escrita en la misma transacción | `financial-years/triggers.js`                                       |
| Salir a Home o Account cierra los listeners; al volver se relee todo el modelo      | `src/layouts/AppLayout.vue`                                         |
| El foco de ventana recarga workspaces y preferencias habiendo ya un listener        | `src/layouts/AppLayout.vue`                                         |
| `ensureFinancialYear` en cada apertura, casi siempre sin nada que crear             | `src/stores/financial-years-store.js`                               |
| La misma información se carga con lectura puntual y con listener                    | stores de workspaces y años                                         |

Los writes no son un problema: cada edición escribe pocos documentos.

## Alcance y fases

Cada fase se puede entregar y validar por separado.

### Fase 1. Backend: leer solo lo que se usa (antes de publicar, riesgo bajo)

- [x] **Tracker.** `createEntry` lee solo el ítem referenciado; `updateEntry` y `deleteEntry` no leen
      `modelExpenses`; `setReconciliation` sigue leyendo la colección. De `5 + N` lecturas a 6 al
      crear y 5 al editar o borrar (N = gastos del modelo).
- [x] **Meses del Tracker.** Leer solo el documento del mes abierto. Excepción: `delete` y
      `deleteCategory` de gastos, que necesitan todo el histórico para proteger ítems registrados.
- [x] **`configureExpenseTracking`.** Sacarlo a una función propia: workspace, configuración de
      gastos, ítems de la subcategoría y preferencias. Devuelve solo `enabledSubcategories`; ajustar
      `planMutation` para que no sustituya el estado con esa respuesta.
- [x] **Trigger.** Borrar `financial-years/triggers.js`, su export en `functions/index.js`, sus
      aserciones en `test/functions/exports.test.js` y sus menciones en `ARCHITECTURE.md`.

Tests: en `expense-tracking-service.test.js`, `expense-planning-service.test.js` y
`financial-model-service.test.js`, comprobar qué rutas lee cada operación además del resultado.

Aceptación: mismos documentos escritos que antes; las lecturas anteriores, verificadas por test.

### Fase 2. Cliente: borrar trabajo (antes de publicar, riesgo bajo)

- [x] **Listeners.** No parar el modelo al navegar fuera del workspace. Pararlo al cerrar sesión, al
      cambiar de workspace y cuando el workspace desaparece de la lista (borrado, salida o
      expulsión).
- [x] **Foco.** Quitar `loadWorkspaces(true)` de `revalidateMilestonesOnResume`; conservar el reloj de
      entitlements y la revalidación de logros.
- [x] **Código sin consumidores.** `loadYear`, `yearMonths`, `getExpenseTrackingYear`, `itemsFor`,
      `totalFor`, `totalForItem` y `total` del Tracker, con sus tests.
- [x] **Portfolios.** Llamar a la sincronización al abrir solo si los assets cargados tienen alguna
      hoja conectada.

Aceptación: Dashboard → Account → Dashboard no crea suscripciones nuevas; volver de otra pestaña no
lanza consultas; borrar o abandonar un workspace no deja errores de permisos en pantalla.

### Fase 3. Una sola ruta de carga por dato (recomendable antes de publicar, riesgo medio)

- [x] **Años.** `financial-years-store` usa solo el listener: fuera `getFinancialYear` y los mapas de
      peticiones. Llama a `ensureFinancialYear` únicamente si el documento del año en curso,
      confirmado por el servidor, no tiene el mes abierto; también al cambiar de día.
- [x] **Apertura.** `AppLayout` sustituye `ensureOpenMonth` por esa carga. Eliminar el parámetro
      `refresh` de la callable, que el cliente no envía.
- [x] **Tracker.** Listener sobre el documento del mes en lugar de `getDoc` forzado. Desaparecen las
      recargas al navegar y la conversión de fechas de la respuesta, y en workspaces compartidos se
      ven los gastos de otros miembros.
- [x] **Workspaces.** El primer resultado del listener es la carga inicial. Ignorar un resultado vacío
      que venga solo de la caché, como hace `model-subscriptions.service.js`. Tras un error, permitir
      volver a suscribirse.

Aceptación: navegar Dashboard ↔ Tracker no relee el mes; abrir un workspace con el mes creado no
invoca ninguna función de años; un mes ausente se sigue creando.

### Desviaciones al implementar

- Workspaces conserva la consulta inicial: el listener se abre antes y el SDK la sirve desde él. Es
  más simple que rehacer la carga y mantiene el comportamiento sin conexión.
- `syncOpenMonth` pasó a ser `ensureOpenMonth`: sin el trigger ni `refresh`, refrescar un mes
  existente no tenía ningún llamador.
- El store de años mantiene una suscripción por año consultado, no una que cambie de año.
- `mutateExpenseTracking` ya no devuelve el mes; cliente y Functions deben desplegarse juntos.

### Fase 4. Stores del modelo (puede esperar, riesgo medio)

- [ ] **Sin parches manuales.** Dejar que el listener actualice el estado tras una mutación. Empezar
      por `expenses-store`, donde además la respuesta sustituye todos los gastos y puede pisar un
      cambio reciente de otro miembro.
- [ ] **Ciclo común.** Si lo anterior funciona, llevar a `model-watch.js` la carga, el estado y el
      reset que hoy se repiten en los cuatro stores.

Riesgo: el listener puede llegar después de la respuesta de la callable. Revisar onboarding, alta de
categorías y breakdown. Si algún flujo depende del estado inmediato, conservar ahí el parche.

### Fase 5. Cierre mensual (antes de tener muchos usuarios)

El cierre recorre todos los workspaces con concurrencia 3 y un máximo de 540 s. Con una duración
supuesta de 1 s por workspace, se cortaría hacia los 1.500.

- [ ] Medir la duración real por workspace con los logs existentes.
- [ ] Repartir el trabajo (una tarea por workspace o lotes paginados) asegurando que termina el día 1:
      un cierre posterior pasa a ser `recovery`.

## Fuera de alcance

| Descartado                                        | Motivo                                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Escribir el Tracker directamente desde el cliente | Rules no valida bien listas y `financialYears` es de servidor; la fase 1 logra casi todo el ahorro |
| Persistir `financialYears` solo al cierre         | Ahorra poco y un cierre fallido perdería el mes                                                    |
| Un documento por sección o por mes                | Exige migración                                                                                    |
| Escribir solo el campo del mes en el año          | Se factura una escritura igualmente                                                                |
| Caché por periodos del Tracker o de preferencias  | Añade estado para ahorrar una o dos lecturas                                                       |
| Carga parcial de los cuatro módulos               | Los listeners ya se reutilizan                                                                     |
| Caché persistente en web                          | Guarda datos financieros en el navegador                                                           |
| Claims para evitar el `get()` de Rules            | Complica la autorización                                                                           |
| Instancias permanentes de Functions               | Coste fijo sin latencia medida                                                                     |

## Dependencias y riesgos

- Sin el trigger, una edición manual de `modelConfig` desde la consola ya no refresca el mes.
- El despliegue lo hace el usuario; Functions y hosting van juntos, y al retirar el trigger Firebase
  pedirá confirmar su borrado.

## Validación

Por fase: `npm run lint:check`, `npm test`, `npm run build` y los tests de `test/integration` contra
el emulador. Las fases 2 a 4 requieren además recorrido manual en escritorio y Android.
`npm run test:rules` solo si cambian Rules, que este plan no prevé.

## Cuestiones abiertas

- Fase 5: tareas por workspace o lotes, según la medición.

## Siguiente paso

Recorrido manual de las fases 1 a 3 y commit. Después, decidir la fase 4.
