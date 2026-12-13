# MVP Release Readiness — Auditoría técnica y de producto

- **Fecha:** 2026-12-12 · **Base:** `main` @ `c098d36` (+ cambios locales previos en `build.gradle` e `InvestmentPortfolioPage.vue`, no auditados como cambio).
- **Naturaleza:** auditoría de solo lectura. No se modificó código, datos ni producción. La única escritura es este documento.
- **Estado del documento:** propuesta de plan; no es fuente normativa (véase `AGENTS.md`). **Revisión 2 (2026-12-13):** decisiones de Fase 0, verificaciones en emulador y plan por fases (sección 0 y capítulos 9-10).

## Alcance real y límites de la evidencia

| Comprobación                                                              | Resultado                                                                    |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run lint:check` (Prettier + ESLint SPA + ESLint Functions)           | OK                                                                           |
| `npm test`                                                                | 98 ficheros OK, 6 omitidos · 991 tests OK, 50 omitidos (son los de emulador) |
| `npm run test:rules` (emulador Firestore)                                 | 14/14 OK                                                                     |
| `npx vitest run test/integration` bajo emulador Firestore                 | 5 ficheros, 36/36 OK                                                         |
| `npm run build`                                                           | OK (`dist/spa`)                                                              |
| `npm audit --omit=dev` (raíz y `functions/`)                              | Hallazgos altos/críticos; ver SEC-06                                         |
| Fuzz propio de reparto temporal (20 000 casos, `/scratchpad`, no en repo) | 0 violaciones; ver "No issue"                                                |
| Reproducción de `allocateMoneyByOwnership`                                | Defecto reproducido (FIN-02)                                                 |

**No realizado, y por qué:**

- **Validación en navegador.** No hay sesión autenticada ni dataset en emulador para recorrer los flujos; el capítulo 5 se basa en lectura de código, i18n y estructura. Cada valoración UX va marcada _inferida_.
- Android/Capacitor, billing real contra Google Play, Google Sheets real y consola de Firebase (backups, alertas, cuotas): sin acceso. Se marcan _pendiente de verificación_.
- Recuperación del demo workspace: excluida a petición.
- No hay herramienta de cobertura instalada; no se puede dar un porcentaje.
- Efecto lateral: el test de Rules reescribe `firestore-debug.log`, que está versionado. Lo restauré con `git checkout -- firestore-debug.log` (ver ARQ-05).

---

## 0. Revisión 2 (2026-12-13): decisiones de producto y verificaciones adicionales

Esta sección prevalece sobre el resto del documento cuando haya diferencias. El capítulo 9 (plan por fases) y el capítulo 10 (criterios) se han reescrito con ella; los hallazgos de los capítulos 2-7 conservan su texto original salvo las notas "**Rev. 2**".

### 0.1 Decisiones de producto adoptadas (Fase 0 cerrada)

| #   | Decisión                                                                                                                                                                                                                                                                                                                          | Hallazgos afectados    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| D-A | **Métricas no calculables:** se muestra "—". Se distinguen tres estados: **desconocido** (no hay información suficiente), **cero explícito** (el usuario declaró 0) y **parcial** (hay información pero incompleta). FIN-01 se integra en el cambio de adopción progresiva del modelo ALIE; no habrá una implementación paralela. | FIN-01, FIN-06, FIN-08 |
| D-B | **Moneda y ajustes:** solo el owner cambia la moneda, con confirmación explícita de que los importes existentes no se convierten. Cada miembro edita solo su propio nombre.                                                                                                                                                       | WS-01, FIN-05          |
| D-C | **Miembros (sustituida por D-013):** owner permanente; salida, expulsión y eliminación de cuenta pasan el ownership vigente del miembro al owner; revocación de invitaciones. Sin transferencia de owner ni resolución de ownership. El histórico se conserva.                                                                    | WS-02, SEC-07          |
| D-D | **Límite de gastos:** sin máximo arbitrario. Revisión 3: la simulación acotada al caso objetivo (1-2 miembros) muestra holgura; protección mínima de una sola comprobación de tamaño anual proyectado (900 KiB) al añadir gastos, sin reestructurar `financialYears` (ver 0.2.3).                                                 | FIN-04                 |
| D-E | **Idioma:** lanzamiento solo en inglés; se mantiene Vue I18n y todo texto visible debe ser traducible (ver I18N-01).                                                                                                                                                                                                              | UX-03, I18N-01         |

Criterios de trabajo añadidos: no dividir ficheros por tamaño ni refactorizar sin beneficio concreto (ARQ-01, ARQ-02 y ARQ-04 pasan a "condicionados"); la consolidación SCSS elimina duplicidades reales y refuerza contratos existentes, sin rediseñar.

**Nota sobre ALIE.** El plan de "adopción progresiva" ALIE al que se refiere D-A **no existe en el repositorio**: `docs/plans/active/` solo contiene `alie-financial-links.md` y `alie-forms-and-payment-distribution.md`, y ninguno define estados desconocido/cero/parcial. Antes de implementar la Fase 2 hay que incorporar ese plan a `docs/plans/active/`; este documento solo fija la dependencia y los criterios.

### 0.2 Verificaciones adicionales ejecutadas

#### 0.2.1 SEC-01 reproducido en emulador → reclasificado a **P0**

Prueba desechable (Firestore Emulator, reglas reales de `firestore.rules`, Admin SDK para `syncOpenMonth`; el fichero de test se eliminó tras ejecutarla). Un miembro **no owner** escribe `modelConfig/assets.categories.cash` con el mismo `updateDoc` que usa `position-model.service.js`:

| Escritura del cliente                                | Resultado de Rules |
| ---------------------------------------------------- | ------------------ |
| `manualValue: -5000`                                 | **Aceptada**       |
| `manualValue: 'abc'`                                 | **Aceptada**       |
| `manualValue: 1e15`                                  | **Aceptada**       |
| ownership con miembro inexistente (`ghost`)          | **Aceptada**       |
| campo arbitrario de 1 KB en la categoría             | **Aceptada**       |
| `manualValue: 2000` con ownership que suma solo 30 % | **Aceptada**       |

Divergencia modelo ↔ `financialYears` (mes de partida: `cash.total = 1000`, 500/500):

1. Tras la escritura directa y **antes** de que corra el trigger, el mes abierto sigue en `total: 1000`, mientras el modelo ya dice 2000. La ventana existe siempre; se prolonga si el trigger falla o reintenta (SEC-04).
2. Al ejecutar `syncOpenMonth` (lo que hace el trigger): el mes pasa a `total: 2000, memberValues: { m: 2000 }`. Con un ownership inválido (30 %), `allocateMoneyByOwnership` asigna **todo** el importe al único titular listado y `n` pasa a 0: se **normaliza en silencio** una asignación inválida en lugar de rechazarla.
3. Rules acepta valores negativos, no numéricos y de 1e15; su proyección posterior no se ejecutó en la prueba (por lectura de `roundMoneyOrZero`, un texto pasaría a 0 y un negativo se propagaría). El servicio cliente valida, pero el cliente no es una frontera de confianza.

**Reclasificación.** Cumple el criterio acordado ("si se confirma → P0"): hay corrupción reproducible del dato financiero y de la proyección, y contradice la invariante de `AGENTS.md`. Matices honestos: el actor es un miembro del propio workspace (no hay fuga entre workspaces); la UI normal no puede producir los valores inválidos; y no se ejecutó el trigger real (Functions Emulator no levantado), solo su función de sincronización. Aun así, la ventana de inconsistencia con usuarios válidos es real y la ruta es la única de valores financieros fuera de la transacción atómica.

#### 0.2.2 Vulnerabilidades de dependencias: triaje

Versiones instaladas, tipo de dependencia y alcanzabilidad. "Alcanzable" se evalúa sobre el código desplegado (bundle del navegador o runtime de Functions), no sobre el simple hecho de que el paquete esté instalado.

**SPA (raíz, `--omit=dev`)**

| Paquete (instalada)                                                    | Tipo                        | Advisory                                                     | Alcanzabilidad en ejecución                                                                                                                       | Actualización                                                                         |
| ---------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `vue-i18n` 11.4.13 (+ `@intlify/*`)                                    | Directa / transitivas       | XSS por `escapeParameter` y `srcdoc`; sanitizador incompleto | **No alcanzable hoy:** 0 mensajes con HTML, 0 `v-html`, 0 `<i18n-t>`, `escapeParameter` no se usa. Riesgo latente si se añaden mensajes con HTML. | **Semver compatible** (`^11.3.0` admite 11.4.29). Actualizar y fijar.                 |
| `firebase` 12.19.0 → `@firebase/firestore`, `@grpc/grpc-js` 1.9.16     | Directa / transitivas       | `@grpc/grpc-js` < 1.13.6 (fuga de contexto de auth, errores) | **No alcanzable en el navegador:** `grpc-js` no aparece en `dist/spa/assets`. Es la rama Node de la librería.                                     | Solo con `firebase` 13.5.0 (**major**). Evaluar en rama aparte con la suite completa. |
| `re2js` 2.8.6 (vía `@firebase/firestore`)                              | Transitiva                  | DoS cuadrático en lookbehind                                 | **Presente en el bundle** (`RE2JS*` en `dist`), pero la app no usa consultas con regex; no hay entrada de usuario hacia él.                       | Semver compatible (≥ 2.8.7).                                                          |
| `websocket-driver` 0.7.5 (vía `faye-websocket` ← `@firebase/database`) | Transitiva                  | DoS en servidor de WebSocket                                 | **No alcanzable:** no está en el bundle (0 coincidencias) y la app no usa Realtime Database.                                                      | Semver compatible.                                                                    |
| `vite` 8.3.2 (`launch-editor`)                                         | Transitiva de **build/dev** | Inyección de argumentos del editor (dev server)              | No llega a producción; riesgo solo en la máquina de desarrollo.                                                                                   | Semver compatible.                                                                    |

**Functions (`functions/`, `--omit=dev`)**

| Paquete (instalada)                                                      | Tipo                                  | Advisory                                         | Alcanzabilidad                                                                                                                        | Actualización                                                  |
| ------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `body-parser` 2.3.0 (`firebase-functions` → `express` 5.2.1)             | Transitiva                            | DoS por bytes tras el cuerpo (< 2.4.0)           | **Alcanzable:** parsea los cuerpos de las callables. Mitigado parcialmente por los límites de la plataforma; severidad real moderada. | Semver compatible (actualizar `firebase-functions`/`express`). |
| `cross-spawn` 7.0.6 (`googleapis` → `gaxios` → `rimraf` → `glob`)        | Transitiva                            | Inyección de comandos **solo en Windows**        | No alcanzable: Functions corre en Linux y la cadena es de limpieza de ficheros.                                                       | Semver compatible.                                             |
| `qs` 6.16.0, `uuid` 9.0.1, `fast-xml-parser` 5.11.2, `minimatch`, `glob` | Transitivas                           | DoS/validación en usos concretos                 | No se usan las rutas afectadas (`qs.stringify` con `comma`, `uuid` con buffer propio, XML de entrada externa). Bajo.                  | Semver compatible.                                             |
| `websocket-driver` 0.7.5                                                 | Transitiva (RTDB de `firebase-admin`) | DoS de servidor WebSocket                        | No alcanzable: Functions no abre servidor WebSocket ni usa RTDB.                                                                      | Semver compatible.                                             |
| `firebase-admin` 13.10.0 → `@google-cloud/*`, `google-gax`               | Directa / transitivas                 | Moderadas encadenadas por `uuid`/`teeny-request` | Bajo (mismo `uuid`).                                                                                                                  | Solo con `firebase-admin` 14.6.0 (**major**). Rama aparte.     |

**Conclusión.** Ninguna vulnerabilidad es explotable hoy con el código desplegado, salvo la moderada de `body-parser` en Functions. Pasa de P1 a **P1 acotado**: actualizaciones compatibles (sin `--force`), ramas aparte para `firebase` 13 y `firebase-admin` 14, y una política que impida entrar nuevas altas alcanzables. Hallazgo colateral: **`npm audit fix --dry-run` reescribió `yarn.lock`** (se restauró con `git checkout`); npm sincroniza ambos lockfiles, lo que refuerza REL-01 (elegir un solo gestor antes de tocar dependencias).

#### 0.2.3 Tamaño de `financialYears/{año}` (Revisión 3: simulación corregida y acotada al caso objetivo)

**Aclaraciones sobre la simulación anterior (Revisión 2), con corrección de errores propios:**

| Pregunta                                                         | Respuesta                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ¿Los 80 gastos eran totales o por miembro?                       | **Totales del workspace** (ítems de `modelExpenses`). No se multiplicaban por miembro.                                                                                                                                                                                                                                                                                                                                                                                                  |
| ¿Se simulaba ownership de los cinco miembros en todos los ítems? | **Sí, y era el peor caso, no uno realista:** cada ítem compartido a partes iguales entre todos los miembros. Con 5 miembros eso no representa el caso objetivo (individuales y parejas).                                                                                                                                                                                                                                                                                                |
| ¿Afectan los registros individuales del Tracker?                 | **No por su número.** Las entradas viven en `expenseTracking/{período}`. El año solo guarda, por ítem, `actual`, `effective`, `actualMemberValues` y la decisión efectiva; 3 o 30 entradas pesan igual. Lo que cuenta es **cuántos ítems tienen tracking** y cuántos propietarios tienen. **Corrección:** la simulación anterior dio a las entradas un ownership vacío y por eso subestimó el tracking (+1-2 %); con ownership real es **+15-30 %** si todos los ítems tienen tracking. |
| ¿Hay datos redundantes de miembros sin ownership?                | **No.** `allocate()` reparte solo entre los titulares de `ownership.shares`; un gasto individual guarda una clave por mapa. Sí hay redundancia estructural: cada ítem repite tres mapas (`memberValues`, `estimatedMemberValues`, `actualMemberValues`) y sus agregados por subcategoría, y **nombre, notas e IDs se copian en cada uno de los 12 meses**. El UID de 28 caracteres pesa, pero el coste dominante es la repetición mensual del ítem, no los miembros.                    |

**Metodología.** Builders reales (`buildPositionMonth`, `buildIncomeMonth`, `buildExpenseMonth`) y tamaño según la regla de almacenamiento de Firestore (nombre de campo + valor; cadena = bytes + 1; número = 8; mapas sin sobrecoste). Año completo (12 meses persistidos, el máximo posible en diciembre). Modelo ALIE representativo, constante en todos los escenarios: vivienda habitual, cuentas corrientes y de ahorro, dos carteras con Google Sheets (con metadatos de `valuation`), plan de pensiones, coche y otros activos (7 con 1 miembro, 9 con 2); hipoteca, préstamo de coche y tarjeta; salarios, alquiler, dividendos, pensión y otros ingresos (5 con 1 miembro, 7 con 2). Los vínculos ALIE (`portfolioAssetId`, `propertyAssetId`, `liabilityId`, sync) **no se persisten en el año**; solo cuentan los ítems que añaden.

Ownership realista con 2 miembros: 50 % de los gastos compartidos 50/50, 20 % compartidos 60/40, 20 % solo del miembro A y 10 % solo del B. Con 1 miembro, todo es individual.

**KiB por documento anual (límite: 1 024 KiB)**

| Escenario              | A · Realista, sin tracking | B · Realista, 50 % de ítems con tracking | C · Realista, 100 % con tracking + textos largos | D · Peor caso: todo compartido por todos, 100 % tracking, textos largos |
| ---------------------- | -------------------------- | ---------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------- |
| 1 miembro, 30 gastos   | 209                        | 241                                      | 275                                              | 275                                                                     |
| 1 miembro, 60 gastos   | 335                        | 385                                      | 460                                              | 460                                                                     |
| 2 miembros, 30 gastos  | 267                        | 317                                      | 351                                              | 376                                                                     |
| 2 miembros, 50 gastos  | 384                        | 463                                      | 520                                              | 557                                                                     |
| 2 miembros, 80 gastos  | 503                        | 582                                      | 704                                              | 740                                                                     |
| 2 miembros, 100 gastos | 580                        | 659                                      | 822                                              | 862                                                                     |
| 2 miembros, 120 gastos | 654                        | 753                                      | 937                                              | 985                                                                     |

Punto de 1 MiB con ownership realista, 100 % tracking y textos largos (configuración C): **~180 gastos con 1 miembro y ~135 con 2 miembros**. Coste marginal: ~4,2-4,3 KiB por gasto y año, con un fijo del modelo ALIE de ~80 KiB (1 miembro) a ~140 KiB (2 miembros).

**Lecturas**

1. **La estructura actual soporta holgadamente el uso previsto.** Hasta 80 gastos con 2 miembros el peor caso absoluto (D) es 740 KiB (72 % del límite) y el realista 503-704 KiB. Hasta 60 gastos con 1 miembro, 335-460 KiB (≤ 45 %).
2. **El margen se estrecha solo a partir de ~100-120 gastos con 2 miembros.** 120 gastos con todo en tracking y textos largos llega a 937-985 KiB (92-96 %). Es un uso excepcional, pero posible para quien desglosa mucho.
3. **El peor caso (D) solo añade un 5-10 % sobre el realista con 2 miembros.** El ownership no es el factor determinante; sí lo son el número de ítems, el tracking y el texto. La estimación anterior de "200 gastos = 961 KiB" no es aplicable al caso objetivo, y la de "5 miembros supera 1 MiB con 80 gastos" solo era válida con ownership total entre cinco (peor caso no objetivo).
4. **El documento crece con el año.** En diciembre alcanza su máximo; un workspace sano en primavera puede acercarse al límite a final de año solo si ya está cerca del 60 % proyectado.
5. **No hay fundamento para reestructurar `financialYears` en el MVP.** El criterio de revisión se mantiene como señal posterior: si el 5 % de los workspaces reales supera 600 KiB proyectados, se reabre la decisión.

**Protección mínima propuesta (sustituye a los tres umbrales de la Revisión 2).**

- **Una sola comprobación, un solo umbral.** Función `projectedFinancialYearBytes(year)` en `functions/shared/` (la misma regla de tamaño de la simulación) = tamaño actual + meses restantes × tamaño del último mes persistido. Se evalúa **solo** en las operaciones que añaden ítems de gasto (`create`, `breakdownExpense`, `saveExpenseCategoryConfiguration`, `setupExpenses`, `addExpenseCategory`) y rechaza con `resource-exhausted` si supera **900 KiB** (≈12 % de margen). Sin umbral de aviso, sin comprobación al aceptar invitaciones, sin tocar el cierre mensual ni el trigger.
- Mensaje: "This workspace has reached the maximum size for the records of this year. Archive or merge expense items to add more." (en `i18n`).
- Esfuerzo estimado: una función pura, una llamada en cada una de las operaciones citadas y un test de propiedad contra la simulación. Sin cambio de esquema.
- **Alternativa aún más simple, si se prefiere no estimar:** tope de **100 gastos activos por workspace** (peor caso medido con 2 miembros: 862 KiB). Es menos exacta (ignora activos, ingresos y tracking) y no protege con 3 o más miembros; por eso se recomienda la comprobación proyectada.
- **Prioridad:** FIN-04 pasa de **P1 a P2**. No bloquea la RC con el uso objetivo, pero la protección es barata y se recomienda como último punto de la Fase 1 (o primero de la Fase 5). Sin ella el fallo es un error opaco; con ella, un mensaje comprensible.

#### 0.2.4 Traducibilidad (decisión D-E)

Barrido de plantillas `.vue` (texto visible fuera de `{{ }}` y atributos literales `label/title/placeholder/aria-label`): **231 literales**, distribuidos en `InvestmentLearnTopic.vue` (110), `CashLearnTopic.vue` (55), `DesignSystemPage.vue` (60, solo desarrollo y exento), `LearnDataSourceToggle.vue` (3) y 3 sueltos en `WhatIfStrategyPage`, `PlanPage` y `StrategyAllocationRow`. Más 16 literales en scripts (`InvestmentLearnTopic`). `MortgageLearnTopic.vue` sí usa `t()`. Se registra como **I18N-01 (P1)** en el capítulo 7.

---

## 1. Resumen ejecutivo

**Valoración: Worthward no está listo para una release candidate hoy, pero está cerca.** En la Revisión 2, SEC-01 se reproduce en emulador y pasa a P0. Hay 10 P1, y varios afectan a la integridad del dato o a operar con usuarios reales. Con ese bloque cerrado, lo restante es P2 y puede ir después del lanzamiento.

El núcleo financiero es sólido. El reparto temporal, el cierre mensual idempotente, la autorización de entitlements en servidor y la separación modelo/tracking/historia resisten el análisis y los tests. Los problemas están en los bordes:

1. **Una vía de escritura cliente evita la frontera atómica documentada** (SEC-01).
2. **Las métricas muestran 0 donde deberían mostrar "no calculable"** (FIN-01).
3. **El documento anual `financialYears` no tiene guarda de tamaño** (FIN-04; rebajado a P2 en la Revisión 3: el uso objetivo tiene holgura).
4. **Los workspaces compartidos carecen de gestión mínima de miembros y de permisos de owner** (WS-01, WS-02).
5. **No hay CI, lockfile único, golden test ni E2E** (REL-01, TST-01, TST-02).
6. **Backups y monitorización no están documentados** (OPS-01).

| P0  | P1  | P2  | No issue |
| --- | --- | --- | -------- |
| 1   | 10  | 28  | 6        |

**Hallazgos P1 (bloque pre-RC):**

| ID     | Resumen                                                                                     |
| ------ | ------------------------------------------------------------------------------------------- |
| SEC-01 | Valores y ownership de categorías simples se escriben desde el cliente y se proyectan async |
| FIN-01 | Savings rate, Cost ratio, Safety y Funded years devuelven 0 con denominador no válido       |
| WS-01  | `updateWorkspaceSettings` permite a cualquier miembro cambiar moneda y nombres de todos     |
| WS-02  | No hay forma de expulsar a un miembro, salir de un workspace ni revocar una invitación      |
| SEC-06 | `npm audit` con 1 crítica y 11 altas (raíz, prod) y 2 críticas (Functions) sin triaje       |
| REL-01 | Dos lockfiles raíz y ausencia total de CI                                                   |
| TST-01 | No existe validación financiera integral con resultados calculados fuera del motor          |
| OPS-01 | Backups/PITR, alertas, monitorización de errores y presupuesto no están documentados        |
| TST-02 | No hay E2E de los flujos críticos                                                           |

---

## 2. Motor financiero e integridad funcional

### Qué se revisó

- Funciones de `functions/shared/{core,positions,expenses,income,assets,liabilities,plan,progress}`.
- Mutaciones atómicas (`mutateFinancialModel`, `mutateExpenseTracking`, `correctFinancialHistoryValue`).
- Ciclo del mes abierto y cierre (`financial-years/service.js`, `projection.js`, `close-month.schedule.js`).
- Consumo en Dashboard, Progress, Plan, What If y Strategy.

### Estado general

La regla de "una implementación canónica" se cumple en lo esencial. Los cálculos de ingresos, gastos, hipoteca, inmueble, reconciliación y simulación están en `functions/shared/`. Los Vue solo orquestan, con las salvedades de ARQ-02 y ARQ-04.

El cierre mensual es correcto: transacción única, idempotente, no fabrica meses, no reescribe cerrados y degrada a `recovery` cuando es tardío.

### FIN-01 · P1 (Rev. 2: Fase 2, dentro de ALIE) · Métricas que devuelven 0 con denominador no válido

- **Problema.** `calculateSavingsRatePercent`, `calculateCostOfLifeRatioPercent`, `calculateSafetyCoverageMonths` y `calculateFundedYears` devuelven `0` si el denominador es ≤ 0. Cero significa dos cosas distintas, "resultado real cero" y "no calculable". `calculateLiabilityOverviewMetrics` ya usa `null`, así que el contrato es inconsistente.
- **Evidencia.**
  - `functions/shared/positions/metrics.js:20-41`.
  - `src/components/dashboard/CostOfLifeCard.vue:102-113`: `Number(...) || 0` fuerza el valor y pinta "0 % spent / 0 % saved".
  - Contraste: `src/domain/milestones/calculations.js` pasa `relevant: annualCostOfLife > 0`, así que los milestones sí lo gestionan.
  - `src/domain/financial/history.js:198` propaga `yearsFunded: 0`.
- **Caso reproducible.** Workspace con gastos de 24 000 €/año y sin ingresos aún (onboarding parcial o hogar con ingresos no registrados): Dashboard muestra "0 % spent" y "0 % saved" en lugar de "—" o "sin ingresos". Es lo contrario de la realidad: el gasto no tiene cobertura.
- **Impacto.** Cifra clave de la pantalla principal engañosa en modelos incompletos, que son el estado normal de un usuario nuevo. Responde al punto 3 y al punto 11 de la auditoría previa.
- **Solución.** Las funciones devuelven `null` cuando el denominador no es válido. Los consumidores muestran "—" (patrón ya usado en `WorkspaceDashboardPage.vue:~230` para `wealthChange`). Mantener 0 solo cuando el cálculo es válido. Actualizar la frase "produce cero o ausencia" de `docs/FINANCIAL_ENGINE.md`.
- **Aceptación.** Tests en `test/domain/progress-metrics.test.js` para income 0, cost 0 y negativos. El Dashboard con ingresos 0 y gastos > 0 no muestra "0 %". Milestones sin regresión.
- **Estado inicial:** Abierto. **Decisión de producto:** es un cambio de contrato de métricas y requiere aprobación (AGENTS.md).

### FIN-02 · P1 (Rev. 2: Fase 1) · Reparto por ownership puede producir un importe negativo

- **Problema.** `allocateMoneyByOwnership` redondea cada cuota con `Math.round` y asigna el resto a la última. Si el redondeo de las primeras cuotas supera el total, el resto es negativo.
- **Evidencia.** `functions/shared/core/ownership.js:10-27`. Reproducido con `allocateMoneyByOwnership(0.02, 4×25 %)` → `{0.01, 0.01, 0.01, −0.01}`. Barrido de 1 200 combinaciones: 2 fallos (importes de 0,02 €).
- **Impacto.** Confirma el punto 1 de la auditoría previa. La suma total sigue siendo exacta y el caso exige ≤ 2 céntimos con 4+ socios, así que el impacto práctico es mínimo. Pero un `memberValue` negativo rompe el invariante "no negativo" de `normalizeNonNegativeMoneyOrNull` y puede ensuciar scopes por miembro.
- **Solución.** Método de mayor resto (como ya hace `scaleMonthlyPattern`) en lugar de redondeo independiente y resto final. Función única y canónica.
- **Aceptación.** Test de propiedad: para total en céntimos 0…500 y repartos 25×4, 20×5, 33,333/33,333/33,334, 50/25/25: suma exacta y todos ≥ 0.
- **Estado inicial:** Confirmado.

### FIN-04 · P2 (Rev. 3: protección mínima, ver 0.2.3) · Documento `financialYears/{año}` sin guarda de tamaño

> **Rev. 3:** las cifras de este apartado (440 B/ítem/mes, 200 ítems ≈ 961 KiB, 5 miembros) corresponden al peor caso con ownership total y quedan **sustituidas por 0.2.3**; no describen el uso objetivo.

- **Problema.** Cada mes persiste una instantánea completa de cada ítem (nombre, notas, estimated/actual/effective, `memberValues` ×3). Doce meses viven en un único documento. No hay límite de ítems por workspace ni comprobación previa de tamaño.
- **Evidencia.**
  - Medición con los builders reales (`month-builders.js`), 2 miembros: ~440 B/ítem/mes en JSON → 50 ítems ≈ 297 KiB/año, 100 ≈ 518 KiB, **200 ≈ 961 KiB**. Con 3 miembros, 100 ítems ≈ 615 KiB. Y ahí aún no se suman assets, liabilities ni income. El límite de Firestore es 1 MiB.
  - No existe tope de ítems: `grep` de límites en `functions/features/financial-model/service.js` solo encuentra `MAX_TRANSACTION_WRITES` (línea 83).
  - `functions/features/financial-model/callable.js:24` convierte cualquier error en `failed-precondition` con el mensaje crudo.
- **Caso reproducible.** Hogar con ~200 gastos detallados y 3 miembros: la mutación que supere 1 MiB falla dentro de la transacción. Esa es la misma transacción que escribe el modelo, así que la app deja de aceptar altas con un error opaco. El trigger y el cierre también dejarían de poder escribir el año.
- **Impacto.** Confirma parcialmente el punto 13. Es improbable en el usuario típico (30–80 ítems) pero catastrófico y no recuperable sin intervención para usuarios intensivos. Probable en un MVP con usuarios que desglosan gastos.
- **Solución (pre-RC).** (a) Límite de ítems de gasto por workspace con mensaje de producto claro, p. ej. ≤ 120. (b) Estimación de tamaño antes de escribir y error tipado `resource-exhausted`. (c) Alerta si un año supera ~700 KiB.
  **Solución (post-RC, P2).** Persistir cada mes como documento propio (`financialYears/{año}/months/{MM}`), con migración. Requiere decisión de arquitectura.
- **Aceptación.** Test de servicio que fija el límite y el error; al llegar al límite, UI informa sin dejar un estado parcial; documentación del límite en `DATA_MODEL.md`.
- **Estado inicial:** Parcialmente confirmado (tamaño medido; límite real de uso por usuarios no medido en datos de producción).

### FIN-05 · P2 · Cambio de moneda sin conversión

- Véase WS-01 para la parte de permisos.
- **Problema.** `updateWorkspaceSettings` solo cambia `currency`. Todos los importes persistidos, el histórico y las hojas de Google siguen en la divisa anterior.
- **Evidencia.** `functions/features/workspaces/service.js:277-325`; el UI advierte "Changing currency changes the display only" (`src/i18n/en-US/index.js:639`, `SetupPage.vue:71`).
- **Evaluación.** **Parcialmente confirmado (punto 2).** Es una decisión de producto aprobada y comunicada, no un defecto del motor. El riesgo es que se pueda hacer por error, sin confirmación y cualquier miembro. Solución: confirmación explícita al guardar con la divisa cambiada (WS-01) y, post-lanzamiento, valorar bloquear el cambio si ya hay historia.
- **Estado inicial:** Decisión de producto + mejora.

### FIN-06 · P2 · Relación de métricas y "modelo anual / ejercicio efectivo / histórico"

- **Evaluación (punto 4): parcialmente confirmado, es decisión de producto documentada.** `DECISIONS.md` (Expenses Planning) establece que el coste anual del modelo vigente puede diferir del efectivo del ejercicio. Planning muestra el modelo, Dashboard el efectivo del mes abierto y Progress el histórico. No hay defecto de cálculo.
- El riesgo es de comprensión: tres cifras de "coste anual" legítimamente distintas con la etiqueta cercana. **Pendiente de verificación en navegador** que cada pantalla rotule su base ("Planned" / "This year so far" / "Closed months").
- **Estado inicial:** Pendiente de verificación (UX).

### FIN-07 · P2 · Fecha local del navegador frente a calendario financiero Europe/Madrid

- **Problema.** `localToday()` está copiada 6 veces y usa la hora local del navegador. El backend y `currentFinancialMonth` usan Europe/Madrid.
- **Evidencia.** `src/pages/{PlanPage:549, WhatIfPage:597, WhatIfStrategyPage:2228, WorkspaceDashboardPage:838, MortgageDetailPage:767, RealEstateModelPage:448}.vue`.
- **Impacto.** Solo afecta a etiquetas de fecha estimada y a la edad de los modelos en las horas de desfase de un usuario fuera de España; los selectores de mes del motor sí usan Madrid. Riesgo bajo, pero es lógica duplicada.
- **Solución.** Una utilidad compartida que delegue en `dateInFinancialTimeZone`.
- **Aceptación.** Un único consumidor en cada página; test con zona horaria simulada.
- **Estado inicial:** Confirmado.

### FIN-08 · P2 · Porcentajes duplicados con redondeos distintos

- **Evidencia.** El canónico es `calculateFinancialSharePercent` (1 decimal). Reimplementaciones: `ExpensesPage.vue:394`, `ExpenseCategoryPage.vue:611`, `DividendCompositionChart.vue:114`, `RealEstateModelPage.vue:302`, `SavingsCapacityBreakdown.vue:157`, `ProgressPage.vue:730`, `WhatIfStrategyPage.vue:1828`; además `calculateSavingsRatePercent` redondea a entero.
- **Impacto.** Cifras equivalentes pueden mostrar 1 decimal en una pantalla y entero en otra. No es una regla financiera nueva, pero rompe "una implementación por regla".
- **Solución.** Que las pantallas de reparto usen el canónico; documentar la política de redondeo de presentación. Sin cambios de fórmula.
- **Estado inicial:** Confirmado.

### No issue (motor)

- **NI-01 · Reparto temporal.** `spreadAnnualAmount`, `scaleMonthlyPattern` y `splitIncomeByDisposablePercentage` suman exactamente (0 violaciones en 20 000 casos aleatorios). Trabajan en céntimos con mayor resto.
- **NI-02 · Cierre mensual.** Transacción única, ordinario frente a `recovery`, sin fabricar meses, `applyModelToOpenMonth` no reescribe cerrados; reintentos idempotentes. Cubierto por `monthly-rollover.emulator.test.js` (rollovers simultáneos).
- **NI-03 · Doble contabilización hipoteca/inmueble.** La exclusión del patrimonio invertible depende solo de `mortgageLiabilityId` en `primary_home`; equity y deuda no se restan dos veces (`FINANCIAL_ENGINE.md`, tests de dominio).
- **NI-04 · What If independiente de Strategy.** Verificado en el código de `plan/what-if.js` y en la página.
- **NI-05 · Pro en servidor.** `assertAdvancedModelAccess` y `assertAdvancedModelDeletionAccess` se evalúan dentro de la transacción con el entitlement del workspace; no confían en el cliente.
- **NI-06 · Combined en el Tracker.** "Planned + Tracked" suma por definición (opción explícita, no doble contabilización accidental); ver UX-01 para la claridad.

---

## 3. Arquitectura y calidad del código

**Capas.** `functions/shared` (motor puro) → `functions/features` (servicios + callables) → `src/domain` (adaptadores) → stores/services → pages. La dirección de dependencias es coherente; `functions/shared/README.md` la documenta y la respeta.

**Código muerto.** Bajo. Un script propio de exports sin consumidores encontró 18 sobre 640. De ellos, 8 están en `functions/scripts/lib/history-transition.mjs` (script operativo de transición), el resto son constantes y helpers menores (`MONTH_KEYS`, `isFlowSection`, `adjustInvestmentMix`, `placeAnnualAmountInMonth`, `FINANCIAL_LINK_ROLES`…). No hay componentes `.vue` sin referencias. Los exports usados solo por tests (51) son en su mayoría helpers testeables internos y no son un problema.

### ARQ-01 · P2 · `functions/features/financial-model/service.js` mezcla tres responsabilidades

- **Evidencia (1 963 líneas).** `mutateFinancialModel` ocupa las líneas 107-566 y es una sola transacción que valida, aplica relaciones y proyecta. Después se suman: validación canónica de ítems (568-880); sincronización de relaciones hipoteca/dividendo/gasto (880-1300); y `mutateExpensePlanning` (1625-fin), que es otra frontera transaccional con su propia lectura de año, tracking y liabilities.
- **Evaluación (punto 5, parcial).** El tamaño no es el problema. Lo son estas responsabilidades separables que cambian por motivos distintos: (1) esquema canónico por sección, (2) relaciones ALIE (el plan `alie-financial-links` sigue activo y añadirá más), (3) planificación de gastos.
- **Solución.** Extraer (1) a `canonical-items.js` y (3) a `expense-planning.service.js`, sin cambiar contratos ni transacciones. Hacerlo después de cerrar ALIE y no antes de la RC.
- **Aceptación.** `mutateFinancialModel` < ~400 líneas; los tests existentes pasan sin tocar; sin imports circulares.
- **Estado inicial:** Parcialmente confirmado.

### ARQ-02 · P2 · `WhatIfStrategyPage.vue` ensambla los "outcomes" de milestones dentro de la página

- **Evidencia.** `src/pages/WhatIfStrategyPage.vue` (3 189 líneas: plantilla 1 169, script 1 102, estilos 918; ~128 declaraciones `const`/`function`). La matemática pesada sí está compartida (`strategy-simulation.js`). Pero las líneas ~1700-1840 construyen el view-model de cada milestone (mes alcanzado, `currentNetInvestableWealth = freedom.currentValue * annualCost`, porcentaje proyectado de patrimonio, estado `positive/progress/negative`) en la propia página.
- **Evaluación (puntos 5 y 10, parcial).** La concentración es real. Pero las otras cuatro páginas del punto 5 son otra cosa:
  - **`AchievementsPanel.vue`:** script de 402 líneas, **1 242 líneas de estilos**; el problema es CSS (CSS-04), no lógica.
  - **`IncomeForm.vue`:** 666 líneas de script, formulario con tres métodos de distribución. Complejidad de dominio, no mezcla de capas. **Refutado como problema de arquitectura.**
  - **`InvestmentPortfolioPage.vue`** y **`MortgageDetailPage.vue`:** 439 y 385 líneas de script, 491 y 393 de CSS. Tamaño razonable para su función; el estilo local es el hallazgo (CSS-04).
- **Solución.** Mover la construcción de outcomes a un módulo `src/domain/plan/strategy-outcomes.js` testeable. No dividir la página por líneas.
- **Aceptación.** Test del módulo de outcomes; la página reduce su script en ~300 líneas; sin cambios de resultado.
- **Estado inicial:** Parcialmente confirmado.

### ARQ-03 · P2 · `callable.js` colapsa todos los errores en `failed-precondition`

- **Evidencia.** `functions/features/financial-model/callable.js:24` (también `workspaces/callable.js` en `deleteWorkspace`, sin `try/catch`).
- **Impacto.** Errores de contención, tamaño de documento o internos llegan al cliente como errores de validación con mensaje crudo. Dificulta el feedback correcto y la monitorización (FIN-04).
- **Solución.** Mapa de códigos como en `workspaces/callable.js:callableError`, reutilizado. Las excepciones internas se registran y se devuelven como `internal`.
- **Estado inicial:** Confirmado.

### ARQ-04 · P2 · Dos formas de importar el motor compartido desde `src/`

- **Evidencia.** `WhatIfStrategyPage.vue:1199-1220` importa con ruta relativa `../../functions/shared/...`; otros usan alias `@/domain/...`. Es coherente en dirección, no en convención.
- **Solución.** Un alias (`@shared`) en Quasar/Vite y Vitest. Bajo valor; hacerlo con otro cambio.
- **Estado inicial:** Confirmado, menor.

### ARQ-05 · P2 · Artefactos de entorno versionados y tres convenciones de eslint

- **Evidencia.** `firestore-debug.log` está en `git ls-files` y no está en `.gitignore` (solo `firebase-debug.log*`); un `npm run test:rules` lo modifica. `functions/` usa ESLint 8 con config legacy; la raíz, ESLint 10 flat.
- **Solución.** `git rm --cached firestore-debug.log` y añadir `firestore-debug.log` al `.gitignore`.
- **Estado inicial:** Confirmado.

### Compatibilidades legacy

`DECISIONS.md` ya retiró las compatibilidades de contratos (Real Estate v1, `valueSource` ausente, `legacyMix`, `*_other`). Se mantienen los `financialYears` históricos v1 y `necessity: null`. **No se propone retirar nada más.** Los validadores que rechazan formatos obsoletos son correctos.

---

## 4. SCSS y sistema de diseño

**Escala.** 2 523 líneas de SCSS global (el mayor es `_financial-list.scss`, 620). Los estilos locales `<style>` superan ese volumen solo en seis ficheros: `AchievementsPanel` 1 242, `WhatIfStrategyPage` 918, `InvestmentPortfolioPage` 491, `InvestmentLearnTopic` 442, `MortgageLearnTopic` 412, `MortgageDetailPage` 393.

Base sana: ~2 145 usos de `var(--…)`, tokens de color, espaciado y radios definidos (`_tokens.scss`), roles tipográficos (`_typography.scss`) y primitivas `Ui/Layout` (`AppCard`, `AppFormDialog`, `AppConfirmDialog`, `AppEmptyState`, `AppPeriodSwitch`, `AppPageHeader`, `ProFeatureGate`). El problema es la evasión de esa base, no su ausencia.

### CSS-01 · P2 · Tipografía fuera de los roles definidos

- **Evidencia.** 384 declaraciones `font-size: <px|rem>` fuera de `_typography.scss` (51 en `AchievementsPanel`, 23 en `InvestmentPortfolioPage`, 23 en `InvestmentLearnTopic`, **21 en `_mixins.scss`**). Valores distintos y casi iguales: `0.72`, `0.75`, `0.78`, `0.8`, `0.82`, `0.9`, `1.05`, `1.2`, `1.55rem`…
- **Impacto.** Escala tipográfica fragmentada y no responsive (los tokens usan `clamp`). Incumple AGENTS ("usa los roles de `_typography.scss`").
- **Canónica.** `_typography.scss` + `--font-size-*`. Los mixins de `_mixins.scss` deberían ser los primeros en consumir tokens, porque propagan el valor.
- **Solución.** Mapear cada valor al rol más cercano (caption, row-title, card-subtitle…). Empezar por `_mixins.scss`. Crear un rol nuevo solo si hay ≥ 3 usos sin rol equivalente.
- **Aceptación.** `grep` de `font-size:\s*[0-9.]+(px|rem)` fuera de `_typography.scss` y de `_tokens.scss` ≤ ~30 (excepciones comentadas).
- **Estado inicial:** Confirmado.

### CSS-02 · P2 · Breakpoints hardcoded y no coherentes

- **Evidencia.** 74 `@media` con px literal frente a ~27 usos de tokens de `_breakpoints.scss`. Anchos literales distintos: 760 (22×), 599 (15×), 699, 900, 800, 850, 520, 420, 360, 1023, 1024, 1440, 700, 761.
- **Impacto.** El mismo cambio de layout ocurre en anchos distintos según la pantalla (p. ej. 760 frente a 750 frente a 800 frente a 850). Es la causa más probable de irregularidades "desktop/mobile" entre páginas. **Inferido; no observado en navegador.**
- **Solución.** Definir 3-4 breakpoints canónicos (tokens ya existentes: `$xs-max 599`, `$sm-max 699`, `$content-compact-max 760`, `$desktop-min 1024`) y mapear. Los 800/850/900 deben decidir a cuál de ellos pertenecen.
- **Aceptación.** Ningún `@media` con px literal fuera de `_breakpoints.scss`.
- **Estado inicial:** Confirmado.

### CSS-03 · P2 · Colores hardcoded y segunda fuente de verdad en JS

- **Evidencia.**
  - Hex/rgba fuera de tokens: `AchievementsPanel` 27 hex + 16 rgba; `DividendCompositionChart` 13; `WhatIfStrategyPage` 12; `RealEstateModelPage` 12; `InvestmentLearnTopic` 11; `CashModelPage` 4.
  - `src/config/chart-theme.js` repite la paleta (`#172b40`, `#345f8d`, `#25866f`, `#bb6268`, …) y `EXPENSE_CATEGORY_COLORS` duplica `src/css/themes/_expense-categories.scss`. Hay dos fuentes para los mismos valores.
- **Impacto.** Cambiar un color exige tocar SCSS, JS y varios `.vue`. Hoy el riesgo es mantenimiento, no corrupción visual.
- **Canónica.** `_tokens.scss` para UI; ECharts necesita literales, así que `chart-theme.js` debería leer `getComputedStyle(document.documentElement).getPropertyValue('--color-…')` o generarse desde los tokens.
- **Solución.** (1) Sustituir los literales de `.vue` por tokens o por `_milestone-tones.scss`. (2) Un solo origen para paleta de gráficos y categorías de gasto.
- **Aceptación.** Hex/rgba fuera de `_tokens.scss`, `quasar.variables.scss` y `chart-theme.js` = 0.
- **Estado inicial:** Confirmado (punto 8).

### CSS-04 · P2 · Estilos locales duplicados y probablemente muertos

- **Evidencia (heurística propia, no ejecutada por un linter CSS).**
  - 593 bloques con ≥ 4 declaraciones: **25 grupos con cuerpo idéntico en más de un fichero.** Ejemplos reales:
    - `.state` idéntico en `IncomePage`, `IncomeCategoryPage` y `WhatIfPage` (existe el mixin `financial-page-states`).
    - `.cash-lesson__eyebrow`, `.lesson-eyebrow` y `.mortgage-lesson__eyebrow` (7 declaraciones iguales; `LearnLessonSection` debería ser la canónica).
    - Tarjetas de `DividendCompositionChart` y `HistoricDividendsChart`; avatares de `MemberScopeSelector` y `OwnershipEditor`.
  - ~45 selectores definidos y no referenciados en su propio `.vue` ni en ningún otro fichero (p. ej. `MilestoneBadge` 8, `InvestmentPortfolioPage` 8). Pueden incluir clases generadas dinámicamente; revisar uno a uno.
  - 173 `:deep()` y 35 `!important` repartidos; `_quasar-overrides.scss` tiene solo 134 líneas.
  - Tres mixins de diálogo (`financial-dialog-card`, `financial-category-dialog-card`, `financial-simple-dialog`) y además `AppFormDialog`: cuatro rutas para un diálogo.
- **Evaluación (punto 7: confirmado).** La acumulación está en Strategy, Achievements, Investments, Mortgage y Learn. La causa común es que las composiciones propias de feature (badges, cards de resultado, lecciones) no tienen primitiva compartida.
- **Qué debe ser canónico.**
  - Learn → `LearnLessonSection`/`LearnContent` y `_financial-form.scss`.
  - Badges y tonos de milestone → `_milestone-tones.scss` (28 líneas hoy; debería absorber los 1 242 de `AchievementsPanel` que sean tono/tamaño).
  - Estados → `financial-page-states`.
  - Diálogos → `AppFormDialog` + `AppConfirmDialog`; los mixins deberían delegar en ellos.
- **Aceptación.** Eliminar los grupos duplicados y los selectores sin uso confirmados; objetivo orientativo: reducir los estilos locales de los seis ficheros mayores un 30 %; `npm run lint:check` y revisión visual a 360/390/768/1024/1440 px.
- **Estado inicial:** Confirmado.

### CSS-05 · P2 · `/design-system` no es representativo

- **Evidencia.** `DesignSystemPage.vue` (515 líneas, solo `import.meta.env.DEV`). Cubre tipografía, cards/controles/estados, KPI nivel 1 y 2, listas de fuente, registro mes/progreso y tabla/roles de color. Solo importa `AppEmptyState` y `AppPeriodSwitch`.
- **Faltan.** `AppFormDialog`, `AppConfirmDialog` y bottom sheets, inputs/toggles de formulario, `ProFeatureGate`, badges de milestone, barras financieras y gráficos, loading y error.
- **Solución.** Añadir las secciones que cubren los componentes realmente reutilizados. No ampliar a features concretas.
- **Aceptación.** Cada componente de `components/ui` y `components/layout` aparece con sus estados.
- **Estado inicial:** Confirmado.

### CSS-06 · P2 · Accesibilidad CSS

- **Evidencia.** 0 apariciones de `prefers-reduced-motion`; 212 `aria-label`; 61 usos de focus (`focus-visible`/`focus-ring`). Contraste no medido.
- **Solución.** Respetar `prefers-reduced-motion` en transiciones y animaciones de gráficos. Verificar contraste de `--color-muted` (`#607387`) sobre `--color-surface-muted`.
- **Estado inicial:** Pendiente de verificación (sin navegador).

No se propone cambiar la identidad visual ni la paleta.

---

## 5. UX/UI y flujos de trabajo

> **Todo este capítulo es inferido del código, las rutas y el i18n.** No se ejecutó la SPA en un navegador. Debe validarse con una sesión real antes de la RC (criterio de aceptación AC-07).

**Estructura de información.** `/home` → workspace con Dashboard, Assets, Liabilities, Income, Expenses (Planning + Tracker), Progress, Achievements, Plan, What If, What If Strategy, Account/Pro. El modelo es consistente (nivel 1 por sección → categoría → detalle), con un diseño por primitivas compartidas y rutas coherentes.

**Flujos con riesgo de comprensión (inferidos):**

### UX-01 · P2 · Planned / Tracked / Combined

- **Evidencia.** Dos selectores independientes por ítem con "siempre uno activo" (`src/domain/financial/expense-summary.js:19`: ambos activos = `combined`). Único texto de ayuda localizado: `i18n/en-US/index.js:2500` ("Select planned expenses, tracked expenses or both…"). No se encontró un ejemplo numérico ni microcopy de "Add both".
- **Evaluación (punto 9): parcialmente confirmado, pendiente de ver el UI.** "Both" suma planificado y registrado: correcto para gasto extra, engañoso si el usuario registra el mismo gasto que ya estaba planificado. Es el único camino hacia una doble contabilización accidental del producto.
- **Solución.** Etiquetas descriptivas ("Count planned", "Count tracked", "Count both: planned + tracked") y una línea de resultado ("Effective: 500 € + 300 € = 800 €") en la propia fila. Sin cambios de motor.
- **Aceptación.** Test de usuario con 3 personas nuevas: ninguna selecciona "both" sin entender que suma.
- **Estado inicial:** Pendiente de verificación.

### UX-02 · P2 · Your Strategy: complejidad de configuración

- **Evidencia.** Escenarios (máx. 10), mix de inversión, rentabilidades por tipo, inflación, override de Cash, deuda seleccionada, horizonte, colchón y outcomes de milestones en una sola página de 3 189 líneas; Pro.
- **Evaluación (punto 10): no verificable sin UI.** Decisión de producto: What If (Free) y Strategy (Pro) están separados precisamente para absorber esa complejidad. La reducción de carga cognitiva es un ejercicio de diseño, no de código.
- **Recomendación.** Valores por defecto razonables para escenario nuevo, "Advanced" plegado para rentabilidades/inflación, y un resumen de resultado arriba. Medir primero con 3-5 usuarios.
- **Estado inicial:** Pendiente de verificación.

### UX-03 · Cerrado (Rev. 2) · Idioma único

> **Rev. 2:** decisión D-E, lanzamiento solo en inglés; véase I18N-01.

- Solo existe `en-US` (`src/i18n/`), con moneda por defecto EUR y calendario Europe/Madrid. Si el lanzamiento apunta a España, falta `es`. Decisión de producto.
- **Estado inicial:** Decisión de producto.

### UX-04 · P2 · Gestión de errores y feedback de guardado

- **Evidencia.** Hay notificaciones en 58 sitios y 79 `catch` en pages/components; el contrato del callable devuelve el mensaje crudo (ARQ-03). No se pudo verificar la ruta fallida real.
- **Solución.** Una pasada por las acciones recurrentes (registrar gasto, guardar, cambiar mes) validando loading, éxito y error con el emulador.
- **Estado inicial:** Pendiente de verificación.

**Puntos fuertes observados en el diseño** (no validados visualmente): Tracker sin meses futuros y con borrador local de reconciliación y aviso al salir con cambios; diálogo único de configuración de gastos con guardado atómico y comparación de estado esperado; onboarding que distingue "a cero" de "sin datos"; modelo Pro que no destruye datos.

**Workspaces compartidos.** Funcional para invitar y aceptar. Faltan las acciones básicas de administración (WS-01, WS-02), que sí son bloqueantes para un uso compartido real.

---

## 6. Seguridad y persistencia

**Aislamiento entre workspaces.** Correcto. Rules exigen `memberIds`; los callables revalidan membership y capacidades dentro de la transacción; el demo está bloqueado en Rules, servicios y triggers; invitaciones indexadas por hash SHA-256 de un token de 256 bits; Pro no es escribible por el cliente (`entitlement` solo lo escribe Functions). Los 14 tests de Rules y los 36 de integración pasan.

### SEC-01 · **P0 (Rev. 2)** · Los valores de categorías simples escapan a la frontera atómica

> **Rev. 2:** reproducido en emulador y reclasificado a P0; véase 0.2.1. Plan en la Fase 1.

- **Problema.** `updateSimplePositionValue`, `updateSimplePositionOwnership` y `updatePositionCategories` escriben `modelConfig/{assets|liabilities|income}` desde el cliente (`writeBatch`/`runTransaction` del SDK web). Ese documento contiene `manualValue` y `ownership` de categorías sin ítems, es decir, valores financieros. La proyección a `financialYears` la hace después un trigger asíncrono. Rules solo valida las **claves** de `categories`, no `manualValue`, ownership ni tipos.
- **Evidencia.**
  - `src/services/firebase/position-model.service.js:34-105`; usado por `assets.service.js`, `liabilities.service.js` e `income.service.js`.
  - `firestore.rules:87-115` (solo `categories.keys().hasOnly(...)`) y `:252-258` (permite a cualquier miembro).
  - `functions/features/financial-years/triggers.js:11` (`onModelConfigWritten`, `retry: true`).
  - El test `test/security/firestore-demo.rules.test.js:528` solo comprueba claves inesperadas, no valores.
  - **Contradice** `AGENTS.md` ("Las mutaciones del modelo se escriben junto con el mes abierto de `financialYears` en una misma transacción"), `DECISIONS.md` D-005 ("activos, pasivos, ingresos y gastos se mutan mediante callable") y `ACCESS_CONTROL.md` (solo `modelConfig/expenses` figura como server-owned).
- **Caso reproducible (por lectura de Rules; no ejecutado con emulador).** Un miembro puede escribir `categories.cash.manualValue = -5e9` o un `ownership` cuyo porcentaje no suma 100: Rules lo acepta; el trigger lo proyecta; Dashboard muestra un patrimonio erróneo. Mientras el trigger no corra (o falle, o reintente), el modelo y el mes abierto divergen. Con `ownership` inválido `allocate()` devuelve `{}` y los scopes por miembro pierden ese valor.
- **Impacto.** No cruza workspaces (el atacante es un miembro), pero rompe el invariante de integridad más importante del producto y la ventana de inconsistencia es real. Es la **única** ruta de escritura de valores financieros fuera de la frontera atómica.
- **Solución.** Operación `setSimplePositionValue/Ownership/Categories` en `mutateFinancialModel` con validación canónica y escritura atómica con el mes abierto; Rules deniega `create/update` en `modelConfig/{assets|liabilities|income}` (queda `whatIf`/`whatIfStrategies`). El trigger `onModelConfigWritten` deja de ser necesario para estas secciones.
- **Aceptación.**
  - Test de Rules: escribir `assets/liabilities/income` desde cliente falla.
  - Test de servicio: valor negativo/no numérico y ownership inválido rechazados.
  - Test de integración: tras la mutación, el mes abierto y el modelo coinciden en la misma transacción.
  - `ACCESS_CONTROL.md` y D-005 actualizados.
- **Estado inicial:** Confirmado por lectura de código y Rules.

### WS-01 · P1 (Rev. 2: Fase 3) · `updateWorkspaceSettings`: cualquier miembro cambia moneda y nombres de todos

- **Problema.** La callable exige `canWrite`, que es `isMember`, y el servicio solo `isWorkspaceMember`. No hay comprobación de owner. Un invitado puede cambiar la divisa del workspace y renombrar al resto, incluido el owner.
- **Evidencia.** `functions/features/workspaces/callable.js:149-168` (`'canWrite'`), `service.js:277-325`, `shared/billing/entitlements.js:223` (`canWrite: isMember`). `ACCESS_CONTROL.md` define "operaciones reservadas" al owner pero no enumera esta.
- **Evaluación (punto 12): confirmado.**
- **Impacto.** Con FIN-05, un miembro puede alterar silenciosamente la lectura monetaria de todo el historial.
- **Solución.** Moneda solo owner. Cada miembro cambia su propio nombre; el owner puede cambiar todos. Confirmación explícita al cambiar la divisa si ya existen datos.
- **Aceptación.** Tests de servicio: member no puede cambiar `currency` ni nombres ajenos; owner puede. UI oculta los controles correspondientes (la autorización sigue en servidor).
- **Estado inicial:** Confirmado.

### WS-02 · P1 (Rev. 2: Fase 3) · Sin gestión mínima de miembros e invitaciones

- **Problema.** No existe expulsar miembro, abandonar workspace ni revocar/listar invitaciones. Solo `createWorkspaceInvite`, `getWorkspaceInvite` y `acceptWorkspaceInvite`. La única salida de un invitado es borrar su cuenta (`deleteAccount`); un owner con miembros no puede borrar su cuenta hasta borrar el workspace.
- **Evidencia.** Búsqueda en `src/` y `functions/` de remove/leave: sin resultados. `firestore.rules` deniega `workspaceInvites`. `functions/features/accounts/service.js:11-30`.
- **Impacto.** Si se invita a la persona equivocada o termina una relación, no hay remedio sin intervención manual. Las invitaciones aceptadas siguen concediendo membership.
- **Solución.** `removeWorkspaceMember` (owner expulsa; miembro sale) y `revokeWorkspaceInvite`, con reasignación o limpieza de `ownership` de ese miembro en los ítems y el mes abierto (ver SEC-07). Sin nuevas capacidades comerciales.
- **Aceptación.** Tests de servicio y Rules; tras expulsar, no hay `memberId` huérfano en ownership abierto ni en el scope.
- **Estado inicial:** Confirmado. **Decisión de producto necesaria:** qué pasa con la parte de ownership del miembro que sale.

### SEC-06 · P1 acotado (Rev. 2: ver 0.2.2) · Vulnerabilidades de dependencias

- **Evidencia.** `npm audit --omit=dev`: raíz 12 (1 crítica, 11 altas), incluidas directas `firebase` y `vue-i18n` y transitivas `@grpc/grpc-js`, `@intlify/*`, `re2js`, `vite`, `websocket-driver`; `functions/` 17 (2 críticas: `cross-spawn`, `websocket-driver`; 1 alta `body-parser`).
- **Evaluación.** Muchas serán inalcanzables (herramientas de build o rutas de servidor no usadas), pero hoy no hay triaje ni política.
- **Solución.** Revisar cada una (alcanzable en runtime del navegador o de Functions: sí/no), actualizar lo directo y documentar excepciones.
- **Aceptación.** `npm audit --omit=dev --audit-level=high` sin hallazgos alcanzables o con excepciones documentadas en `docs/operations/`.
- **Estado inicial:** Pendiente de verificación (alcanzabilidad).

### Hallazgos P2 de seguridad y persistencia

- **SEC-02 · P2 · Escrituras cliente aceptadas por Rules sin validar verdad.**
  - `achievements` (un miembro puede crear un logro `achieved` válido en forma) y `whatIfStrategies.scenarios` (solo `size ≤ 10`).
  - Efecto: cosmético o de preferencias, no de integridad financiera.
  - Aun así, documentar que el logro es dato de presentación, no dato verificado.
- **SEC-03 · P2 · Sin App Check ni límites por función.**
  - No hay `enforceAppCheck`/`consumeAppCheckToken` en ninguna callable.
  - `getWorkspaceInvite` es pública (token de 256 bits, no enumerable).
  - `setGlobalOptions({ maxInstances: 10 })` limita el coste, no el abuso.
  - Solución: App Check en las callables autenticadas cuando el cliente móvil/web lo soporte.
- **SEC-04 · P2 · Trigger con reintento infinito.**
  - `onModelConfigWritten` usa `retry: true`.
  - Si `syncOpenMonth` lanza por datos inválidos (p. ej. `assertTrackingReferences`), Firebase reintenta hasta 7 días por evento.
  - Solución: distinguir errores transitorios (reintentar) de permanentes (registrar y no reintentar). Desaparece en gran parte con SEC-01.
- **SEC-05 · P2 · Doble sincronización.**
  - La callable atómica ya escribe el mes y además `onModelConfigWritten` vuelve a sincronizar cuando `modelConfig` cambia (`categories` en expenses y otras).
  - Es idempotente, pero cuesta lecturas/escrituras.
  - Medir antes de actuar.
- **SEC-07 · P2 · Ownership huérfano tras `deleteAccount` de un invitado.**
  - `removeWorkspaceMember` solo quita `memberIds`/`members`.
  - Los `ownership.shares` que lo referencian permanecen, y `assertOwnershipMembers` (`financial-model/service.js:1404`) rechazará futuras ediciones de esos ítems hasta reasignar.
  - **Pendiente de reproducir** (no se ejecutó el flujo).
  - Se resuelve junto con WS-02.
- **SEC-08 · P2 · Cuenta con suscripción Play vigente.**
  - `deleteAccount` borra `billingPurchases` pero no cancela la suscripción en Google Play (no es posible desde servidor); sí debe avisar al usuario.
  - **Pendiente de verificar** el texto del UI.
- **Demás.** `deleteWorkspace` no usa `try/catch` (errores `internal` sin forma); el cierre y la reconciliación de billing usan `retryCount: 3` sobre trabajos idempotentes (correcto).

### Escalabilidad y coste (punto 14)

- **SEC-09 · P2 · Cierre mensual y reconciliación de billing secuenciales.**
  - `close-month.schedule.js:23` carga todos los workspaces; concurrencia 3 (línea 33); timeout 540 s.
  - Cada workspace hace una transacción que lee todo el modelo, más una sincronización de portfolios con `force: true` (línea 77) que consulta Google Sheets.
  - Ante `retryCount: 3` los workspaces ya cerrados se vuelven a sincronizar contra Sheets, aunque el rollover sea un no-op.
  - Estimación (no medida): a ~2–5 s por workspace, el techo son del orden de cientos de workspaces por ejecución. Para el lanzamiento es suficiente.
  - `reconcileGooglePlaySubscriptions` hace una lectura de todos los `billingPurchases` cada 6 h y verifica de forma secuencial.
  - **Evaluación: parcialmente confirmado.** Sin riesgo en el lanzamiento; sí un techo conocido.
  - Solución post-lanzamiento: fan-out por workspace (Cloud Tasks o Pub/Sub); ya se rechazó para la escala inicial en `preproduction-stabilization.md`.
  - Antes de la RC: una alerta que avise de `failureCount > 0` y de duración > 400 s (OPS-01).

---

## 7. Testing y preparación para producción

**Fortalezas.** 991 tests unitarios y de servicio, 14 de Rules y 36 de integración con emulador. Cubren cero, negativos, ownership, periodos cerrados, concurrencia de rollover y corrección histórica. `docs/TESTING.md` está al día.

### TST-01 · P1 · No hay validación financiera independiente (golden workspace)

- **Problema.** Los tests verifican el motor contra sí mismo o contra fixtures cuyo valor esperado se obtuvo con el propio motor. Un error sistemático de fórmula no lo detecta ningún test.
- **Evidencia.** `grep -ri golden test docs` sin resultados; `test/support/financial-year-fixture.js` es un generador, no un oráculo independiente.
- **Evaluación (punto 15): confirmado.**
- **Solución.** Un workspace de referencia (2 miembros, ownership 60/40, salario con extras, alquiler, hipoteca francesa, cartera, gastos con mix Planned/Tracked/Combined, un mes cerrado y una corrección histórica). Resultados esperados calculados a mano o con hoja de cálculo versionada **fuera** del motor. Test que compara net worth, savings capacity/rate, Cost of Life, safety months, funded years, equity y cada total por scope.
- **Aceptación.** El test falla si se cambia una fórmula; los esperados se documentan con la fuente del cálculo.
- **Estado inicial:** Confirmado.

### TST-02 · P1 · No hay E2E de flujos críticos

- **Problema.** No hay Playwright/Cypress ni equivalente. Las pruebas de integración usan el SDK, no el DOM. `docs/TESTING.md` lo acepta ("comprobación manual para responsive, accesibilidad").
- **Evaluación (punto 16): confirmado.**
- **Solución mínima.** 5 flujos con emuladores Auth/Firestore/Functions: registro → onboarding de gastos → alta de ingreso/activo → activar tracking y registrar gasto → reconciliar en Monthly Summary → ver Dashboard/Progress; invitación y aceptación; usuario sin Pro bloqueado en Strategy.
- **Aceptación.** Los 5 flujos pasan en CI contra emuladores a 390 y 1280 px.
- **Estado inicial:** Confirmado.

### TST-03 · P2 · Los 50 tests de emulador se omiten en `npm test`

- Sin CI no hay garantía de que se ejecuten. Sin herramienta de cobertura no se puede medir la cobertura. Añadir `@vitest/coverage-v8` solo como informe.
- **Estado inicial:** Confirmado.

### I18N-01 · P1 (Rev. 2) · Texto visible sin Vue I18n

- **Problema.** La decisión D-E exige que todo texto visible sea traducible. Un barrido de plantillas encuentra 231 literales fuera de `t()`: `InvestmentLearnTopic.vue` 110, `CashLearnTopic.vue` 55, `LearnDataSourceToggle.vue` 3 y 3 sueltos (`WhatIfStrategyPage`, `PlanPage`, `StrategyAllocationRow`); `DesignSystemPage.vue` (60) es solo desarrollo y queda exento. Además 16 literales en scripts de `InvestmentLearnTopic`. `MortgageLearnTopic.vue` ya cumple.
- **Solución.** Mover a `src/i18n/en-US` y añadir una regla de lint contra texto literal en plantillas (con excepción de `/design-system`). Fase 4.
- **Aceptación.** El barrido da 0 literales fuera de la excepción y el lint falla ante uno nuevo.
- **Estado inicial:** Confirmado.

### REL-01 · P1 · Dos lockfiles y ninguna integración continua

- **Problema.** `yarn.lock` y `package-lock.json` coexisten en la raíz; `README.md` indica `yarn install --frozen-lockfile`, y `DECISIONS.md` P-002 lo deja pendiente. Hoy las versiones clave coinciden (vue 3.5.43, quasar 2.34.0, firebase 12.19.0, vitest 5.0.3), pero no hay garantía de que sigan igual. No existe `.github/` ni otro CI.
- **Evaluación (punto 6): confirmado.**
- **Solución.** Decidir uno (yarn, por README y Capacitor) y retirar el otro. Añadir un pipeline (GitHub Actions o equivalente) que ejecute `lint:check`, `test`, `build`, `test:rules`, integración con emulador y `npm audit`. Pasar `functions/` a una sola convención de gestor.
- **Aceptación.** Un lockfile raíz; PR rojo si cualquier check falla; el build se reproduce desde un checkout limpio.
- **Estado inicial:** Confirmado.

### OPS-01 · P1 · Backups, monitorización y alertas

- **Problema.** `docs/operations/` documenta backups solo para scripts de transición y limpieza. No hay mención a PITR/exports programados de Firestore, alertas de errores de Functions, error reporting en el cliente (Crashlytics/Sentry), presupuesto/cuotas ni plan de recuperación para producción. `console.error` y `logger` existen en schedules.
- **Evaluación.** **Pendiente de verificar en la consola de Firebase** (puede existir sin estar documentado). Aún así, debe estar en `docs/operations/DEPLOYMENT.md`.
- **Solución.** Activar PITR o export programado; alertas sobre fallos del cierre mensual, la reconciliación de billing y errores 5xx de callables; reporte de errores del cliente; alerta de presupuesto; un runbook de restauración probado una vez.
- **Aceptación.** Documento operativo con comandos y responsables; una restauración de prueba a un proyecto vacío.
- **Estado inicial:** Pendiente de verificación.

---

## 8. Valoración general del producto

| Dimensión                       | Valoración | Comentario                                                                                                    |
| ------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------- |
| Integridad financiera del motor | Alta       | Reparto, cierre e idempotencia sólidos. Dos huecos concretos: FIN-01 y SEC-01.                                |
| Autorización y aislamiento      | Alta       | Rules y callables bien separados; Pro no alcanzable desde el cliente. Falta granularidad de owner (WS-01/02). |
| Mantenibilidad                  | Media-alta | Capas claras y poco código muerto. Deuda localizada en SCSS local y en tres módulos grandes.                  |
| Sistema de diseño               | Media      | Base buena; evasión generalizada (tipografía, breakpoints, colores). `/design-system` incompleto.             |
| UX                              | No medida  | Diseño coherente por código; sin validar en navegador. Riesgo en Combined y Strategy.                         |
| Operabilidad                    | Baja       | Sin CI, sin E2E, sin backups ni alertas documentados, lockfile doble.                                         |
| Escala inicial (cientos de ws)  | Suficiente | Techos conocidos (FIN-04, SEC-09).                                                                            |

**Veredicto.** Es un producto financieramente fiable en su núcleo y con un buen diseño de seguridad. La distancia a una RC no está en el motor, sino en cinco cierres concretos: la frontera de escritura (SEC-01), las métricas "no calculables" (FIN-01), la guarda de tamaño (FIN-04), la administración básica de workspaces compartidos (WS-01, WS-02) y la preparación operativa (REL-01, TST-01/02, OPS-01, SEC-06). **Estimación orientativa: 2–3 semanas de trabajo focalizado**, sin cambios de arquitectura mayores.

### Contraste con la auditoría anterior (ChatGPT)

| #   | Punto                               | Estado                        | Justificación breve                                                                                                                               |
| --- | ----------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Redondeo `allocateMoneyByOwnership` | **Confirmado**                | Reproducido: 0,02 € entre 4×25 % → `{0.01, 0.01, 0.01, −0.01}`. Impacto muy bajo (FIN-02).                                                        |
| 2   | Moneda sin conversión               | **Parcialmente confirmado**   | Decisión de producto con aviso en UI. Falta confirmación y restringirlo a owner (FIN-05, WS-01).                                                  |
| 3   | Métricas 0 con denominador inválido | **Confirmado**                | `metrics.js:20-41`; el Dashboard lo pinta como 0 % (FIN-01). Los milestones ya lo gestionan.                                                      |
| 4   | Modelo anual / efectivo / histórico | **Parcialmente confirmado**   | Documentado como intencional en `DECISIONS.md`. Riesgo de rotulado, pendiente de ver el UI (FIN-06).                                              |
| 5   | Concentración de responsabilidades  | **Parcialmente confirmado**   | Real en `financial-model/service.js` (ARQ-01) y Strategy (ARQ-02). `AchievementsPanel` es CSS; `IncomeForm` es complejidad de dominio (refutado). |
| 6   | Lockfiles duplicados                | **Confirmado**                | `yarn.lock` y `package-lock.json`; además no hay CI (REL-01).                                                                                     |
| 7   | Volumen de estilos locales          | **Confirmado**                | Seis ficheros concentran la mayor parte (CSS-04).                                                                                                 |
| 8   | Colores hardcoded y duplicidades    | **Confirmado**                | 27 hex + 16 rgba en `AchievementsPanel`, paleta duplicada en `chart-theme.js` (CSS-03).                                                           |
| 9   | Planned/Tracked/Combined            | **Pendiente de verificación** | Solo hay un texto de ayuda; falta ver el UI (UX-01).                                                                                              |
| 10  | Complejidad de Strategy             | **Pendiente de verificación** | Página grande y muchas opciones; decisión de producto (UX-02, ARQ-02).                                                                            |
| 11  | Workspaces incompletos              | **Confirmado**                | Mismo origen que FIN-01.                                                                                                                          |
| 12  | `updateWorkspaceSettings`           | **Confirmado**                | Cualquier miembro (WS-01).                                                                                                                        |
| 13  | Tamaño de `financialYears`          | **Parcialmente confirmado**   | Sin guarda, pero con 1-2 miembros y hasta 100 gastos el año ocupa 209-862 KiB (Rev. 3); (FIN-04).                                                 |
| 14  | Escalabilidad del cierre mensual    | **Parcialmente confirmado**   | Secuencial con concurrencia 3 y 540 s. Suficiente para el lanzamiento (SEC-09).                                                                   |
| 15  | Golden workspace                    | **Confirmado**                | No existe (TST-01).                                                                                                                               |
| 16  | E2E                                 | **Confirmado**                | No existe (TST-02).                                                                                                                               |

### Hallazgos que no estaban en la lista

SEC-01 (valores simples escritos desde el cliente, **el más importante**), WS-02 (sin gestión de miembros), SEC-06 (auditoría de dependencias), OPS-01 (backups y monitorización), SEC-04 (reintento infinito del trigger), SEC-07 (ownership huérfano), ARQ-03 (mapeo de errores), ARQ-05 (log de emulador versionado), FIN-07 y FIN-08 (duplicidades de fecha y porcentajes), CSS-02 (breakpoints incoherentes), CSS-05 (design system incompleto).

---

## 9. Plan de actuación priorizado (Revisión 2)

### Prioridades revisadas

| Prioridad | Hallazgos                                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0**    | SEC-01 (reproducido en emulador).                                                                                                                                                                                                                    |
| **P1**    | FIN-01 (dentro de ALIE), FIN-02 (subido desde P2), WS-01, WS-02, SEC-06 (acotado), REL-01, TST-01, TST-02, OPS-01, I18N-01.                                                                                                                          |
| **P2**    | FIN-04 (rebajado en Rev. 3), FIN-05…FIN-08, ARQ-01…ARQ-05, CSS-01…CSS-06, UX-01…UX-04, SEC-02…SEC-05, SEC-07…SEC-09, TST-03. ARQ-01, ARQ-02 y ARQ-04 quedan **condicionados**: solo si un cambio de la fase los toca y aporta un beneficio concreto. |

### Dependencias entre fases

```text
F1 Integridad y seguridad ──► F2 Adopción y disponibilidad de resultados ──┐
        │                                                                   ├──► F4 Consolidación ──► F5 Validación y operativa ──► F6 RC
        └──────────────► F3 Workspaces compartidos ─────────────────────────┘
```

- **F1 bloquea a F2 y F3.** F2 y F3 escriben ownership y métricas sobre una frontera de escritura única (SEC-01) y un reparto monetario correcto (FIN-02).
- **F2 y F3 son independientes entre sí** y pueden ir en paralelo salvo en `Dashboard`/`Setup`, donde conviene serializar por conflictos de fichero.
- **F4 va después de F2 y F3** para no consolidar estilos de pantallas que aún van a cambiar.
- **F5 empieza pronto** en lo que no depende del código (CI, backups, golden workspace) pero **se cierra después de F4**, porque el golden y los E2E deben fijar el comportamiento final.
- **F6 solo arranca con F1-F5 cerradas.**

### Fase 1 · Integridad financiera y seguridad

**Alcance exacto de la primera fase** (en este orden; cada punto es un cambio revisable por separado):

0. **Prerrequisito REL-01 (parcial): un solo lockfile raíz.** `npm` ya sincroniza `yarn.lock` incluso con `--dry-run`; tocar dependencias sin decidir antes es arriesgado. Decisión recomendada: Yarn (README y Capacitor). Un cambio mínimo, sin CI todavía.
1. **FIN-02 · Reparto por ownership.** Reemplazar `allocateMoneyByOwnership` por un reparto por mayor resto en céntimos (determinista, empate por orden de `shares`), que conserva el total y nunca produce signo incorrecto. Entradas con ownership inválido (suma ≠ 100, miembros duplicados) dejan de normalizarse en silencio: la función no corrige, y el validador rechaza antes de llegar aquí. Sin cambios de fórmula en otros módulos.
2. **ARQ-03 · Errores tipados.** Un mapa único de códigos para `mutateFinancialModel`, `mutateExpenseTracking` y `deleteWorkspace`; los errores internos se registran y se devuelven como `internal`. Prerrequisito de (4).
3. **SEC-01 · Frontera única de escritura.**
   - Nuevas operaciones de `mutateFinancialModel` para categorías simples: `setSimplePositionValue`, `setSimplePositionOwnership` y alta/baja de categorías (`updatePositionCategories`), con validación canónica (importe no negativo y finito, ownership válido con miembros del workspace) y escritura atómica con el mes abierto.
   - `firestore.rules`: denegar `create/update` en `modelConfig/{assets|liabilities|income}`; `whatIf` y `whatIfStrategies` siguen siendo del cliente.
   - Migrar `position-model.service.js` y los servicios `assets/liabilities/income` a la callable.
   - Ya no hace falta `onModelConfigWritten` para esas secciones; se conserva si alguna otra operación aún lo necesita y se documenta (SEC-04, SEC-05).
   - Compatibilidad: sin cambios de esquema persistido ni migración de datos.
4. **FIN-04 · Protección mínima de tamaño (P2, al final de la fase).** Comprobación única de tamaño anual proyectado ≤ 900 KiB en las operaciones que añaden gastos, con error `resource-exhausted` comprensible (diseño en 0.2.3). Sin cambios de esquema ni de cierre mensual.
5. **SEC-06 · Dependencias (solo actualizaciones compatibles).** `vue-i18n`/`@intlify/*`, `re2js`, `body-parser` (vía `firebase-functions`/`express`) y el resto de transitivas con semver compatible. **Sin `npm audit fix --force`.** `firebase` 13 y `firebase-admin` 14 se evalúan en ramas separadas con la suite completa y se decide después.

**Fuera de la Fase 1:** FIN-01, UI de miembros, SCSS, E2E.

### Fase 1 · Estado de ejecución (2026-12-13)

| Paso             | Estado          | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 REL-01 parcial | Hecho           | Lockfile único Yarn en la raíz; `package-lock.json` raíz eliminado; README, `DEVELOPMENT.md` y P-002 actualizados.                                                                                                                                                                                                                                                                                                                                               |
| 1 FIN-02         | Hecho           | `allocateMoneyByOwnership` por mayor resto en céntimos (BigInt); tests de propiedad AC-1.4.                                                                                                                                                                                                                                                                                                                                                                      |
| 2 ARQ-03         | Hecho           | `functions/features/callable-errors.js`; las tres callables lo usan; errores internos registrados como `internal`.                                                                                                                                                                                                                                                                                                                                               |
| 3 SEC-01         | Hecho           | Operaciones `setPositionCategories`, `setSimplePositionValue`, `setSimplePositionOwnership` en `mutateFinancialModel`; Rules ya no permiten escribir `modelConfig/assets\|liabilities\|income`; servicios cliente migrados. Corrección adicional: `deleteCategory` usaba `set(merge)` y la categoría no desaparecía de la configuración (ahora `update`). `onModelConfigWritten` se conserva (redundante para estas secciones; decisión pendiente en SEC-04/05). |
| 4 FIN-04         | Hecho           | Ver decisión definitiva.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 5 SEC-06         | Hecho (acotado) | `functions`: 0 altas/críticas (quedan 12 moderadas de la cadena `firebase-admin` 14). Raíz: quedan 4 (2 bajas, 2 altas) en `@grpc/grpc-js` vía `firebase` 13; `vite` 8.3.2 solo desarrollo. Ambos saltos mayores, en ramas separadas. `yarn.lock` con mucho movimiento (esbuild 0.25.12).                                                                                                                                                                        |

**Decisión definitiva FIN-04 (aprobada).** Se mantiene la estructura anual; sin límite fijo de gastos, sin cambios de esquema ni migraciones. La comprobación no se limita a "añadir gasto": vive en `writeOpenMonth`, el único punto de escritura de mutaciones del modelo y de planificación, de modo que cubre alta de ítems de cualquier sección, desgloses, cambios de ownership y textos más largos. Rechaza únicamente una escritura que **aumenta** el tamaño anual proyectado (actual + meses restantes × mes abierto) y lo deja por encima de 900 KiB (`resource-exhausted`, mensaje en inglés). Nunca bloquea: ediciones que no crecen, borrados, cierre mensual, `syncOpenMonth`, reconciliación, rollover, trigger ni incorporación de miembros. Riesgo residual: un workspace cerca de 890 KiB que active tracking (+15–30 %) puede acercarse a 1 MiB; el error nativo de Firestore se mapea igualmente a `resource-exhausted` y el margen de ~12 % lo absorbe en el uso objetivo. Criterio de reevaluación: si ≥ 5 % de los workspaces supera 600 KiB proyectados, se estudia un documento por mes.

**Validación (2026-12-13):** `lint:check`, `npm test` (1003 pasan), `build`, `test:rules` (15) e integración con emulador (45) en verde. Sin commits, pushes ni despliegues.

**Criterios de aceptación de la Fase 1**

- **AC-1.1** Escribir `modelConfig/assets|liabilities|income` desde un cliente miembro falla en Rules; test de Rules.
- **AC-1.2** Valor negativo, no numérico o infinito y ownership inválido se rechazan en la callable; test de servicio.
- **AC-1.3** Tras cada mutación de posición simple, modelo y mes abierto coinciden en la misma transacción; test de integración con emulador (el mismo escenario del 0.2.1 termina en rechazo, no en divergencia).
- **AC-1.4** Para todo total de 0 a 500 céntimos y repartos 25×4, 20×5, 33,333/33,333/33,334, 50/25/25 y 1/1/98: suma exacta, ninguna cuota negativa y resultado idéntico en ejecuciones repetidas.
- **AC-1.5** Añadir un gasto que llevaría el año proyectado por encima de 900 KiB devuelve `resource-exhausted` con mensaje comprensible; test de propiedad del estimador contra la simulación; el cierre mensual y el trigger no cambian.
- **AC-1.6** `npm audit --omit=dev` sin altas ni críticas **alcanzables**; las restantes con excepción documentada en `docs/operations/`.
- **AC-1.7** `lint:check`, `test`, `build`, `test:rules` y la suite de integración con emulador en verde. Actualizados `ACCESS_CONTROL.md`, D-005 en `DECISIONS.md` y `DATA_MODEL.md` (límites).

### Fase 2 · Adopción progresiva y disponibilidad de resultados financieros

Depende de F1 y del plan ALIE de adopción progresiva (hoy ausente del repositorio; debe añadirse a `docs/plans/active/` antes de empezar).

- **FIN-01 integrado en ALIE.** Contrato único de disponibilidad por métrica: `unknown | explicitZero | partial | available`. Las funciones de `functions/shared/positions/metrics.js` devuelven `null` o estado en lugar de `0`; los consumidores muestran "—" y, en `partial`, la cifra con indicación de cobertura. Ningún componente decide por su cuenta.
- La fuente de "cero explícito" es el dato ya existente del onboarding (que distingue "a cero" de "sin información"); no se introducen campos persistidos nuevos salvo que el plan ALIE los defina.
- **FIN-08** (porcentajes) y **FIN-06** (rotulado de modelo / efectivo / histórico) se resuelven aquí por tocar las mismas pantallas; **FIN-07** (`localToday`) solo si se toca la página.
- Milestones, Progress, Plan, What If y Strategy consumen el mismo contrato (hoy los milestones ya filtran por `relevant`).
- **Aceptación:** ningún indicador muestra `0` cuando es `unknown` o `partial`; tests de las cuatro categorías de estado para savings rate, Cost of Life ratio, safety months y funded years; Dashboard con ingresos 0 y gastos > 0 muestra "—"; documentado en `FINANCIAL_ENGINE.md`.

#### Fase 2 · Estado de ejecución (2026-12-13)

Plan detallado: [`active/progressive-financial-setup.md`](active/progressive-financial-setup.md). Hecho: FIN-01 (`null` en métricas indefinidas; consumidores Dashboard, Progress, milestones), contrato de disponibilidad por KPI (`data-availability.js`), Dashboard sin puertas ALIE, `FinancialSetupCard` informativa y minimizable, tests de las 16 combinaciones. **No hecho** (fuera del alcance aprobado de esta entrega): FIN-06, FIN-07, FIN-08. Pendiente: verificación visual desktop/mobile y las decisiones del plan (cero explícito por categoría).

#### Fase 2 · Cierre (2026-12-13)

- **Cero explícito:** se mantiene a nivel de módulo, sin campo `confirmed` ni cambios de esquema. Verificado con la derivación canónica: ítems valorados a 0 → `ready` (cero conocido); "ninguno" tras completar el setup → `not-applicable` (cero conocido); categorías elegidas sin importe → desconocido. Tests en `data-availability.test.js`.
- **Plan Summary parcial:** solo muestra resultados con Income y Expenses conocidos (también con estrategia guardada); un lado desconocido nunca se asume 0. "Add financial data" ya no va a los ajustes del workspace: lleva a Income (desconocido o ≤ 0) o a Expenses.
- **Consumidores de las cuatro métricas `null`:** Dashboard (cards, Plan Summary, métricas de progreso), `history.js` (`yearsFunded` ya admitía `null`; Progress filtra esos puntos antes de gráficos, deltas y comparaciones y muestra "—" sin ellos), milestones (`relevant: false`; `currentValue` `null` se muestra "—"). No hay otros consumidores en `src/` ni en `functions/`.
- **Pendientes, no implementados (P2):**
  - **FIN-06 (Fase 5):** tres cifras de "coste anual" legítimamente distintas (Planning/Dashboard/Progress); verificar en navegador que cada pantalla rotula su base.
  - **FIN-07 (Fase 4, junto a ARQ):** `localToday()` duplicada en 6 páginas con la hora del navegador; unificarla sobre `dateInFinancialTimeZone` (Europe/Madrid).
  - **FIN-08 (Fase 4):** reimplementaciones de porcentajes en 7 sitios con redondeo distinto del canónico `calculateFinancialSharePercent`; unificar y documentar la política de presentación.
- **Validación visual de la Fase 2:** pendiente, la realizará el usuario.

#### Cierre de la Fase 1 (verificaciones adicionales, 2026-12-13)

- **FIN-02 y negativos:** el contrato financiero solo admite dinero no negativo (`normalizeNonNegativeMoneyOrNull` en callables y Rules); `allocateMoneyByOwnership` trata un importe negativo como 0 y hay test que lo fija. No existe un importe negativo legítimo que repartir.
- **`onModelConfigWritten`:** tras SEC-01 solo se dispara por escrituras de la callable (el cliente ya no escribe `assets|liabilities|income|expenses`). Recalcula el mes abierto dentro de una transacción desde las fuentes ya confirmadas: es **idempotente**, no sobrescribe con datos obsoletos (lee el estado vigente) y no compite con la callable porque Firestore serializa ambas transacciones. Es una escritura redundante (coste), no un riesgo de integridad. Su eliminación se decide en SEC-04/SEC-05; no se toca ahora.
- **`yarn.lock`:** el diff es la consecuencia de resolver las actualizaciones compatibles (`vue-i18n`/`@intlify` 11.4.29) y de regenerar el lockfile, que registra los binarios opcionales de todas las plataformas (`@esbuild/*`, `@parcel/watcher-*`, `@rolldown/binding-*`). `esbuild` 0.25.12 llega por `@intlify/unplugin-vue-i18n`. `re2js` y `websocket-driver` se fuerzan mediante `resolutions` (corregido: antes quedaron como dependencias directas).
- **Vulnerabilidades pendientes y alcanzabilidad:** tabla en `docs/operations/DEVELOPMENT.md`.

### Fase 3 · Gestión de workspaces compartidos

Depende de F1 (ownership y escritura). Sin sistema de división patrimonial.

- **WS-01.** Moneda solo owner con confirmación explícita de no conversión; cada miembro edita únicamente su nombre (el servidor lo impone, no la UI). Test de servicio y UI.
- **WS-02 (decisión D-013, supersede D-C y las propuestas anteriores).** Owner permanente; una única operación de retirada de miembros (expulsión, salida, eliminación de cuenta) que pasa su ownership vigente al owner; invitaciones listables y revocables. Sin transferencia de owner, previsualización ni resolución de ownership.
- **Aceptación:** tras retirar a un miembro no queda su `memberId` en el modelo vigente ni en el mes abierto, los importes y los porcentajes ajenos no cambian, el histórico cerrado queda intacto y las invitaciones revocadas dejan de ser aceptables; tests de Rules, servicio e integración; `ACCESS_CONTROL.md` actualizado.

#### Fase 3 · Estado de ejecución (2026-12-13)

- **WS-01 hecho:** divisa solo owner con `confirmNoConversion` obligatorio en el servidor; nombres propios (owner: cualquiera); `memberNames` parcial; UI deshabilita lo no permitido y confirma el cambio de divisa. Tests de servicio.
- **WS-02 (simplificado, decisión D-013):** invitaciones (`listWorkspaceInvites`, `revokeWorkspaceInvite`); owner permanente; una sola operación `removeWorkspaceMember` para expulsión, salida voluntaria y `deleteAccount`: pasa todo el ownership del miembro al owner (ítems, categorías simples y registros del Tracker del mes abierto), reconstruye el mes abierto con la proyección canónica y revoca la membership en una transacción; meses cerrados y otros meses del Tracker intactos. `formerMembers[uid] = { displayName, leftAt }` solo para identificar el histórico; la reincorporación lo elimina y `deleteAccount` lo anonimiza. UI: Invite, Revoke, Remove member y Leave workspace con un diálogo de confirmación.
- **`deleteAccount` (SEC-07):** elimina los workspaces propios (compartidos incluidos) con la eliminación existente y sale de los ajenos con la operación común; reanudable ante fallos parciales; la UI avisa de la eliminación de los workspaces propios.
- **Eliminado respecto a la primera implementación:** transferencia de owner, previsualización, huella de revalidación, resolución por módulo y por elemento, selección de destinatario, diálogo de resolución y sus callables, servicios, traducciones y tests.
- **Tests:** `workspaces-service.test.js` (ajustes, invitaciones), `account-service.test.js` (borrado de workspaces propios, salida de ajenos, reintento), `member-removal.emulator.test.js` (8: conservación de importes y porcentajes, reasignación al owner, meses cerrados y Tracker intactos, autorización, anonimización, concurrencia con una mutación, reincorporación, aceptación frente a revocación, `deleteAccount`) y revocación efectiva de acceso en `firestore-demo.rules.test.js`.
- **Limitaciones:** el selector de scope del histórico no lista antiguos miembros (fuera de alcance); un fallo parcial de `deleteAccount` se resuelve reintentando.

### Fase 4 · Consolidación arquitectónica y SCSS

Depende de F2 y F3. Sin rediseño ni cambio de paleta; solo eliminar duplicidades reales y reforzar contratos existentes.

- **SCSS (orden):** `_mixins.scss` y tipografía (CSS-01) → breakpoints canónicos (CSS-02) → colores y paleta de gráficos con una sola fuente (CSS-03) → duplicados y selectores sin uso confirmados uno a uno (CSS-04) → `/design-system` con diálogos, formularios, badges y estados (CSS-05). Canónicas: `_typography.scss`, `_breakpoints.scss`, `_tokens.scss`, `_milestone-tones.scss`, `LearnLessonSection`, `AppFormDialog`/`AppConfirmDialog`, `financial-page-states`.
- **I18N-01.** Pasar a `t()` los textos de `InvestmentLearnTopic` y `CashLearnTopic` y los cinco sueltos; añadir regla de lint contra texto visible literal en plantillas (excluyendo `/design-system`).
- **Código:** `ARQ-05` (`git rm --cached firestore-debug.log` y `.gitignore`); retirar los exports sin consumidores confirmados (ARQ, bajo). **ARQ-01, ARQ-02 y ARQ-04 no se ejecutan** salvo que un cambio de F2/F3 los justifique.
- **Aceptación:** `font-size` literal fuera de `_typography.scss` ≤ ~30 con excepciones comentadas; ningún `@media` con px literal fuera de `_breakpoints.scss`; hex/rgba fuera de `_tokens`, `quasar.variables` y la fuente única de gráficos = 0; los 25 grupos de estilos idénticos eliminados o justificados; revisión visual a 360/390/768/1024/1440 px; `lint:check`, `test`, `build`.

#### Fase 4 · Estado de ejecución (2026-12-13)

Criterio aplicado: solo consolidaciones que conservan el valor y se verifican mecánicamente; sin navegador disponible no se tocan colores ni tamaños que puedan cambiar el aspecto.

- **Hecho.**
  - **CSS-02 (breakpoints):** los `@media` con un valor idéntico a un token usan `bp.$…` en 35 archivos (41 `<=599`, 32 `<=760`, 10 `<=699`, 7 `>=1024`…). Único cambio de valor: 900 px → `$md-max + 1px` (899 px). Quedan literales con valor propio (360, 390, 420, 430, 480, 520, 800, 850, 1050, 1300, 1440) como excepciones por contenido.
  - **CSS-03 (paleta de gráficos):** `themes/_expense-categories.scss` eliminado; su único consumidor usa `EXPENSE_CATEGORY_COLORS` por estilo en línea. `_tokens.scss` es la fuente de los roles de color y `chart-theme-tokens.test.js` (12 tests) falla si `CHART_COLORS` diverge. No se generó el JS desde SCSS (más complejidad que la que elimina).
  - **I18N-01:** `CashLearnTopic`, `InvestmentLearnTopic`, `LearnDataSourceToggle` y `StrategyAllocationRow` pasan a `t()` (`learn.cashLesson`, `learn.investmentLesson`, `learn.dataSource`, `whatIf.perMonth*`); regla `vue/no-bare-strings-in-template` en `eslint.config.js` (exenta `/design-system`), con 0 incumplimientos. Textos sin cambios.
  - **ARQ-05:** `firestore-debug.log` fuera del índice y en `.gitignore`.
  - **Exports sin consumidores:** once exports usados solo dentro de su módulo dejan de exportarse (`adjustInvestmentMix`, `MONTH_KEYS`, `isFlowSection`, `FORMER_MEMBER_PLACEHOLDER_NAME`, `placeAnnualAmountInMonth`, `MAX_DISCRETIONARY_EXPENSE_IDS`, `FINANCIAL_LINK_ROLES`, `isMortgageLiability`, `isMortgagePaymentExpense`, `financialLinkRoles`, `portfolioControlsIncome`). `validateFinancialYearFixture` se conserva: lo usa `functions/scripts/seed-demo.mjs`.
- **Descartado.** ARQ-01, ARQ-02 y ARQ-04 (sin cambio de F2/F3 que los justifique); generar `chart-theme.js` desde los tokens (ver arriba).
- **Segunda entrega (consolidación estática, equivalencia verificada en código).**
  - **CSS-04 (duplicados):** de los 31 grupos de cuerpo idéntico entre ficheros que detecta el barrido (el informe contaba 25), **20 se consolidan** y 11 se mantienen por ser coincidencias accidentales de propiedades (filas flex/grid genéricas: `history-items__header`, `config-value`, `setup-card header`, `reinvestment-info-heading`, `projection-heading`, `check-list`/`category-breakdown__bars`, `history-toolbar`/`invite-list li`, `config-item`/`investment-detail-controls`, cabecera de `ExpensesSectionNav`/`ProgressPage`, `quick-links-header`/`detail-section-heading`, `plan-action__header`/`financial-list__main`, campo de Learn, `app-card__icon .q-icon`).
    - Learn: `_learn-lesson.scss` (`learn-lesson__eyebrow|title|lead|icon`, `learn-simulation-card`) sustituye 5 grupos en Cash, Investment y Mortgage.
    - Estados de página: `_page-state.scss` (`app-page-state`, `--packed`) sustituye `.state` ×3 y `.page-state` ×2.
    - `AppConfirmDialog` pasa a `financial-simple-dialog` (tres grupos idénticos al mixin, −60 líneas).
    - Barras: Breakdown de Progress y `FinancialCategoryBreakdown` reutilizan `.financial-progress`.
    - Cards de gráficos de Investments: `_asset-chart-card.scss` (tarjeta, cabecera, título, vacío) para `DividendCompositionChart` y `HistoricDividendsChart`.
    - Sheets de lista (`ExpenseTrackingManager`, `WhatIfDiscretionaryDialog`): `.app-info-sheet` + `.app-info-sheet__body` en `_quasar-overrides.scss`.
    - Avatar de miembro (`_member-avatar.scss`), `parameters-icon` (dentro del mixin `financial-model-parameters-card`, con `--positive`), `financial-kpi-overview__tools` → `app-card__actions`, `app-info-copy--compact` (Achievements y Strategy), `app-separator` (Login e Investments).
    - Muertos retirados: `.value-copy`/`.with-period` (financial-list), `.is-positive` (StrategyMilestoneCard), `.pro-page`. El resto de los ~45 «sin uso» de la auditoría son modificadores generados dinámicamente (`--${tone}`, `--${family}`…) y se mantienen.
    - Balance de estilos (líneas dentro de `<style>` y `.scss`, contra HEAD): 14 856 → 14 593.
  - **CSS-01 (tipografía):** los roles `--font-size-*` son `clamp()` y casi ningún literal coincide con un valor fijo. Solo se sustituyen los exactos y del mismo rol: `0.75rem` en etiquetas en mayúsculas → `--font-size-section-label`, `0.9375rem` → `--font-size-body`. Quedan 370 literales (de 383): son tamaños propios de feature sin rol equivalente; unificarlos en el rol más cercano cambia el tamaño renderizado y requiere decisión visual.
  - **CSS-03 (colores):** `#fff`/`#ffffff` y `rgb(255 255 255 / 72|94%)` → `--color-surface|inverse|inverse-muted|surface-raised`. Los acentos de ilustración repetidos (`#8754ed`, `#0870d8`, `#39a8a3`, `#e58b43`, `#dc4c64`) pasan a `ACCENT_COLORS` en `chart-theme.js` (mismos valores). Quedan 109 literales: tonos propios de Achievements, fondos degradados de los modelos, sombras con rgba y la marca de Google; ninguno equivale a un token y sustituirlos cambiaría el color.
  - **CSS-05 (`/design-system`):** nueva sección «Inputs, dialogs and bottom sheets» (inputs con prefijo, error, solo lectura y deshabilitado, select, toggle, checkbox, radio, `AppFormDialog`, `AppConfirmDialog`, bottom sheet `app-info-sheet`, `ProFeatureGate`) y «Line chart and states» (gráfico de líneas con `chart-theme`, empty state y loading).
- **Descartado además.** Unificar las 11 coincidencias accidentales anteriores; mapear tamaños y colores no exactos.
- **Pendiente de decisión visual / navegador.** Los 370 `font-size` y 109 colores restantes; la unificación de `letter-spacing` del título de Investment con el de Cash/Mortgage (no se aplicó para no alterar el aspecto); el corte de 900 → 899 px; revisión a 360/390/768/1024/1440 px de las superficies tocadas (diálogos de confirmación, sheets, cards de dividendos, lecciones de Learn, avatares, páginas de estado).
- **Pospuesto por decisión del usuario.** FIN-07, FIN-08 y CSS-06.
- **Limitaciones.** Sin navegador: sin validación visual desktop/mobile. La regla de lint solo cubre plantillas, no literales en `<script>`.

### Fase 5 · Validación financiera, testing y preparación operativa

- **TST-01** golden workspace con resultados calculados fuera del motor (hoja versionada); **TST-02** 5 flujos E2E; **REL-01** CI (lint, test, build, Rules, integración con emulador, audit) con rama protegida; **TST-03** cobertura informativa; **OPS-01** PITR o export programado, alertas de cierre mensual/billing/errores de callables, reporte de errores del cliente, alerta de presupuesto, restauración de prueba y runbook.
- Los cambios de F1-F4 ya están dentro: el golden debe incluir miembro saliente, categoría simple y proyección completa.
- **Aceptación:** ver AC-08 a AC-10 del capítulo 10.

### Fase 6 · Release candidate

Solo con F1-F5 cerradas.

- **Recuperación del demo workspace** (tarea conocida) y verificación de `DEMO_ACCESS_ENABLED`.
- **Validación UX en navegador** a 360/390/768/1024/1440 px y con 3 usuarios nuevos: UX-01 (Planned/Tracked/Combined), UX-02 (Strategy), FIN-06 (rotulado), CSS-06 (reduced motion y contraste), UX-04 (errores y guardado).
- **Billing:** compra, restauración, expiración, trial y pérdida de Pro contra Google Play con cuenta de prueba (`verify`, `reconcile`, SEC-08).
- **Android:** `android:build`/bundle firmado, instalación y flujo de compra; revisar el cambio local pendiente de `build.gradle`.
- **Google Sheets:** portfolio real, fallo de la hoja, cierre mensual con hoja caída (D-012).
- **Aceptación:** AC-07 y AC-11 a AC-14 del capítulo 10; sin P0/P1 nuevos.

### Posterior al lanzamiento (P2)

FIN-05 (bloquear cambio de moneda con historia), reestructurar `financialYears` (solo si se cumple el criterio de 0.2.3), SEC-02…SEC-05, SEC-09 (fan-out del cierre), ARQ-01/02/04 si procede, CSS-06 completo, UX-02/UX-03 según datos de uso.

---

## 10. Criterios de aceptación para el lanzamiento (Revisión 2)

Una release candidate se declara cuando se cumplen **todos**. Los criterios por fase (AC-1.x, y los de F2-F4 descritos arriba) son condición de cierre de cada fase.

| ID    | Criterio                                                                                                                                                                                      | Fase  | Hallazgos      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------------- |
| AC-01 | Ninguna escritura de cliente cambia valores financieros ni ownership; Rules lo deniega y el escenario 0.2.1 queda cubierto por test.                                                          | F1    | SEC-01         |
| AC-02 | Reparto monetario conserva el total, es determinista y no produce signos incorrectos (propiedad verificada).                                                                                  | F1    | FIN-02         |
| AC-03 | Ningún indicador muestra 0 cuando es desconocido o parcial; el contrato de tres estados está documentado y probado.                                                                           | F2    | FIN-01         |
| AC-04 | Añadir gastos a un workspace cuyo año proyectado superaría 900 KiB se rechaza con error comprensible; el uso objetivo (1-2 miembros, hasta 100 gastos) nunca se acerca al límite.             | F1    | FIN-04         |
| AC-05 | Solo el owner cambia la moneda (con confirmación); cada miembro edita solo su nombre; salida, expulsión, revocación y transferencia de rol funcionan sin ownership huérfano.                  | F3    | WS-01/02       |
| AC-06 | `npm audit --omit=dev` sin altas/críticas alcanzables o con excepciones documentadas; `firebase` 13 y `firebase-admin` 14 decididos.                                                          | F1    | SEC-06         |
| AC-07 | Flujos del capítulo 5 validados en navegador a 360/390/768/1024/1440 px, sin P0/P1 nuevos.                                                                                                    | F6    | UX             |
| AC-08 | Golden workspace en verde con esperados calculados fuera del motor.                                                                                                                           | F5    | TST-01         |
| AC-09 | 5 E2E de flujos críticos y un lockfile raíz; CI ejecuta lint, tests, build, Rules, integración y audit; rama principal protegida.                                                             | F5    | TST-02, REL-01 |
| AC-10 | PITR o export programado activo, restauración probada, alertas de cierre mensual y errores de Functions, runbook en `docs/operations/`.                                                       | F5    | OPS-01         |
| AC-11 | Todo texto visible usa Vue I18n (lint que lo impone); idioma de lanzamiento: inglés.                                                                                                          | F4    | I18N-01        |
| AC-12 | Demo workspace recuperado y acceso verificado; Rules del demo sin regresión.                                                                                                                  | F6    | —              |
| AC-13 | Billing de Google Play (compra, restauración, expiración, trial, pérdida de Pro) validado de extremo a extremo.                                                                               | F6    | SEC-08         |
| AC-14 | Android firmado instalado y Google Sheets (incluido fallo de hoja y cierre mensual) validados.                                                                                                | F6    | —              |
| AC-15 | Documentación actualizada: `ACCESS_CONTROL.md`, `DECISIONS.md` (D-005 y decisiones D-A…D-E), `DATA_MODEL.md` (límites y `formerMembers`), `FINANCIAL_ENGINE.md` (disponibilidad de métricas). | Todas | Varios         |

**Fuera de los criterios de lanzamiento** (P2): refactor de `financial-model/service.js`, reestructuración de `financialYears`, `localToday` si no se toca, App Check, fan-out del cierre.
