# Contrato del modelo dinámico (fase 1)

Contrato financiero de [`dynamic-strategy-model.md`](dynamic-strategy-model.md) (D-019), implementado en la rama y sin
publicar. Las reglas vigentes están en [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md#your-strategy); aquí quedan su
formulación completa, los ejemplos de referencia y la migración.

Los importes son nominales. Las tasas son porcentajes anuales. `m` es el mes de proyección: el punto 0 es
la fecha de valoración y el flujo `m` ocurre entre los puntos `m − 1` y `m`.

## 1. Estado inicial

Se lee del Financial Model vigente, con el ownership y el scope del miembro. Nunca se escribe.

| Símbolo | Significado                                                                                          |
| ------- | ---------------------------------------------------------------------------------------------------- |
| `C`     | Cash                                                                                                 |
| `B_c`   | Saldo de cada clase: `stockMarket`, `fixedIncome`, `realEstate`, `crypto`, `businessEquity`, `other` |
| `K_c`   | Cost Basis de cada clase                                                                             |
| `D_d`   | Saldo de cada deuda con modelo de amortización, salvo tarjetas                                       |
| `O`     | Ingreso ordinario mensual: todo Income fuera de `investments`, alquileres incluidos                  |
| `U`     | Renta de inversión sin activo vinculado: su parte disponible mensual                                 |
| `r_d`   | Cuota de la deuda `d` conciliada con su gasto                                                        |
| `L`     | Living Expenses mensuales: `Cost of Life / 12 − Σ r_d`                                               |

`r_d = min(cuota contractual, gasto vinculado anual / 12)`. Sin gasto vinculado, `r_d = 0`: la cuota sigue
dentro de `L`, la deuda se amortiza igualmente en el balance y se avisa. Lo que el gasto supere a la cuota
(un seguro, por ejemplo) queda en `L`.

Fuera de la recurrencia: los inmuebles con modelo de valoración siguen su modelo; la vivienda, los demás
activos y las deudas sin modelo solo cuentan en Net Worth.

## 2. Hipótesis por clase

Cada clase tiene un único conjunto de hipótesis. Cada valor es el del usuario; si no, el vinculado; si no,
el estimado. El origen (`user`, `model`, `estimate`) acompaña siempre al valor.

| Hipótesis                  | Vinculado al Financial Model                 | Estimado                                     |
| -------------------------- | -------------------------------------------- | -------------------------------------------- |
| Capital Appreciation (`a`) | —                                            | `max(0, estimado de la clase − yield bruto)` |
| Gross Income Yield (`y`)   | `yield neto / (1 − t)`                       | 0 %                                          |
| Income Tax (`t`)           | carteras sincronizadas; si no informan, 25 % | 0 %                                          |
| Reinvestment (`ρ`)         | parte no disponible, ponderada por importe   | 100 %                                        |

- **Estimado de la clase:** 7 % Stock Market, 2,5 % Fixed Income, 5 % Real Estate, 8 % Crypto, 6 % Business
  Equity, 4 % Other. En Real Estate se resta el yield del alquiler vinculado.
- **Yield neto vinculado:** `rentas anuales vinculadas / saldo inicial de toda la clase`.
- **Ancla:** con renta vinculada, el neto queda fijo y cambiar `t` solo recalcula el bruto. Si el usuario fija
  `y`, manda el bruto: `yield neto = y · (1 − t)`.
- **Totales:** `Gross Total = a + y`; `Net Total = a + y · (1 − t)`. Se calculan, nunca se guardan.
- **Real Estate y Business Equity** solo tienen apreciación: su renta es ingreso ordinario.
- **Cash:** `a = 0`. Su yield es la media ponderada por saldo de sus cuentas: el interés vinculado de la
  cuenta o, sin él, la rentabilidad de su modelo (reinversión 100 %, impuesto 0 %). Nunca ambos. Una
  rentabilidad negativa se aplica como apreciación negativa. La rentabilidad
  de una cuenta es una tasa efectiva (TAE): un 2 % es exactamente un 2 % al cabo de un año,
  `(1 + y)^(1/12) − 1` al mes. El interés vinculado es un importe de Income y se reparte entre 12.

## 3. Mes de proyección

Todo lo que depende de un saldo usa el de apertura, así que no hay circularidad. `π` es la inflación y `g`
el crecimiento del ingreso ordinario (por defecto, `π`). `Π(m) = (1 + π)^((m − 1)/12)`; `G(m)` es igual con `g`.
El primer mes usa los importes actuales.

1. **Ingresos.** Ordinario `O · G(m)`; sin vincular `U`, constante; renta neta de cada clase y de Cash
   `saldo de apertura · yield neto / 12` (la rentabilidad propia de las cuentas, con su tasa mensual
   equivalente).
2. **Reinversión directa.** `R_c = renta neta · ρ_c`.
3. **Gastos.** `Living = L · Π(m) + cuotas ya gastadas`; `Debt Payments = Σ min(r_d, pago del mes de d)`.
4. **Ahorro.**

```text
Total Net Income  = ordinario + sin vincular + rentas netas
Available Income  = Total Net Income − Direct Reinvestment
Savings Capacity  = Available Income − Living Expenses − Debt Payments
```

5. **Viabilidad.** Si Savings Capacity, redondeada a céntimos, es negativa, el mes no es viable y la
   proyección termina en `m − 1`.
6. **Deuda.** Cada deuda paga su cuota: intereses y principal, con los céntimos de `debtInstallment`.
7. **Asignación.** La parte de deuda amortiza por mayor interés, menor saldo e id. Lo que sobra se reparte
   entre Cash e inversión en su propia proporción (todo a Cash si ninguna tiene peso).
8. **Cierre.**

```text
B_c = B_c · (1 + a_c)^(1/12) + R_c + aportación
K_c = K_c + R_c + aportación
C   = C + R_cash + aportación
```

Los flujos y saldos de activos no se redondean entre meses; solo se redondea lo que se muestra.

**Cuotas liberadas.** Desde el mes siguiente a liquidar una deuda, `r_d` deja de pagarse. Con `save` no hay
ninguna regla más: el ahorro sube. Con `spend`, `r_d` entra en Living Expenses y crece con la inflación desde
ese mes. En el mes de liquidación, lo que sobra de la cuota sigue el mismo destino.

**Conciliación.** En cada mes:

```text
Δ Net Worth = apreciación + Direct Reinvestment + Savings Capacity + principal de las cuotas
```

(más la variación de los inmuebles con modelo y sin contar los activos fuera de la recurrencia; una cuota no
conciliada aporta su principal sin salida de caja separada).

## 4. Resultados

- **Cost of Life del punto `m`:** Living Expenses y Debt Payments del mes siguiente. Freedom, Safety, el
  objetivo de Cash y Retirement usan ese valor nominal, sin volver a aplicar inflación.
- **Freedom:** `(Cash + inversiones, sin Business Equity) / (Cost of Life · 12)`. **Safety:** `Cash / Cost of Life`.
- **Net Worth:** lo calcula el propio motor con sus saldos, también en Monte Carlo.
- **Flujos anuales:** suma de doce meses de cada línea de los pasos 1–7.
- **Viabilidad:** `{ viableThroughMonth, firstDeficitMonth, deficit }`. Un hito alcanzado antes del déficit es
  válido; lo posterior no se muestra. `viableThroughMonth` es el horizonte si no hay déficit.
- **Línea «sin estrategia»:** la misma recurrencia, sin ejecutar el paso 7.

## 5. Monte Carlo

- Solo cambia el factor de apreciación: lognormal mensual con media `a_c` y la volatilidad de la clase. La
  renta es el yield constante sobre el saldo de apertura de cada trayectoria. Los inmuebles con modelo no
  varían.
- Cada trayectoria tiene su semilla derivada, de modo que detener una no altera las demás.
- **No viables:** cuentan en el denominador. Desde su déficit ocupan la parte baja de los percentiles; un
  percentil que cae en ellas es `null` («no viable»). La media es `null` si hay alguna. Un hito alcanzado
  antes del déficit cuenta como alcanzado; el objetivo final exige llegar viable al final.
- Con volatilidad cero, el resultado es el determinista.

## 6. Entrega a Retirement

En el mes `M` de jubilación, solo si `M ≤ viableThroughMonth` (`M = 0` siempre vale):

- saldo, Cost Basis, `a`, `y` y `t` por clase; Cash con su rentabilidad neta anual;
- Living Expenses del mes `M + 1` por 12 como gasto recurrente, y las cuotas aparte. Con `spend`, lo que se
  libera durante la jubilación se suma, indexado, a los pagos anuales de deuda;
- alquileres y pensiones por su importe proyectado en `M` con `g`. Después crecen con la inflación de la
  jubilación, o con `g` si el usuario lo fijó en el escenario; editable por fuente;
- rentas sin vincular por su importe neto íntegro y constante, con crecimiento 0 % editable. Las vinculadas no
  son una fuente aparte: son el yield de su clase o de Cash.

`ρ` no se traslada: toda la renta neta puede pagar gastos. El motor anual de liquidación no cambia. Si la
acumulación no es viable hasta `M`, Retirement solo se calcula con cartera, cash y gasto fijados a mano.

## 7. Escenario persistido (`schemaVersion: 3`)

Se guardan solo las decisiones del usuario; un campo ausente sigue al modelo o al estimado, y restaurar es
borrarlo.

```text
{ id, name, allocation, investmentMix, investmentVolatilities, inflationAnnualPercent,
  horizonYears, cashTargetMonths, freedDebtPayments,
  ordinaryIncomeGrowthPercent?,
  realEstateValuation?: 'scenario',
  assumptions?: { [clase | 'cash']: { appreciationPercent?, grossYieldPercent?,
                                      incomeTaxPercent?, reinvestmentPercent? } } }
```

Rangos: apreciación −99 a 100; yield 0 a 100; impuesto 0 a 99; reinversión 0 a 100; crecimiento −50 a 50.
Un valor fuera de rango se rechaza al editar y se identifica al cargar; no se sustituye en silencio.

Desaparecen `investmentReturns`, `returnSources`, `dividendTaxPercent`, `cashAnnualReturnPercent` y
`cashTaxPercent`.

## 8. Migración v2 → v3

`T` es el `investmentReturns` guardado e `y` el yield bruto que la app calcula hoy para esa clase, en el
scope del workspace completo.

| Caso en v2                                      | v3                                                | Efecto en la rentabilidad            |
| ----------------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `T` igual al estimado de la clase               | sin hipótesis propia: `max(0, T − y)`             | Ninguno sin rentas; si no, ver abajo |
| `T` distinto, sin rentas vinculadas             | `appreciationPercent: T`                          | Ninguno                              |
| `T` distinto, con rentas vinculadas             | `appreciationPercent: T − y`                      | Ver abajo                            |
| Alquiler vinculado a un inmueble sin modelo     | igual, con el yield del alquiler                  | Ver abajo                            |
| `dividendTaxPercent` con Financial model return | `incomeTaxPercent`                                | Ninguno                              |
| `dividendTaxPercent` en modo Default            | se elimina: hoy no se aplica                      | Ninguno                              |
| `cashAnnualReturnPercent`, `cashTaxPercent`     | `cash.grossYieldPercent`, `cash.incomeTaxPercent` | Ninguno                              |
| `returnSources.realEstate: 'scenario'`          | `realEstateValuation: 'scenario'`                 | Ninguno                              |

Con rentas vinculadas: las clases en Financial model return conservan su reparto; las que estaban en modo
Default y los inmuebles sin modelo con alquiler vinculado bajan, porque dejan de contar la renta dos veces. Al ser ausencia y no copia, un estimado se ajusta
solo si más tarde se vincula una renta.

El dry-run lista, por escenario y clase, `T`, `y` y el resultado, y separa para revisión manual: apreciación
negativa, estimados en los que actúa el mínimo de 0 %, impuestos eliminados y valores fuera de rango. IDs,
nombres, orden, escenario activo, `updatedAt` y `updatedBy` no cambian. Es idempotente por `schemaVersion`.

**Orden de publicación**, con autorización expresa: dry-run y backup → Rules que solo aceptan la versión 3
(bloquean las escrituras de apps antiguas) → migrar → publicar la app. La app nueva trata otra versión como
error y nunca la normaliza: hacerlo borraría hipótesis. Reversión: restaurar backup, Rules y app anteriores.

## 9. Ejemplos de referencia

Calculados con aritmética independiente del código de la app. Son tests del motor, con tolerancia de 0,01 €.

**E1 — Mes completo.** Ingreso ordinario 4.000 (salario 3.500, alquiler 500); acciones 100.000 con 2.250 al
año de dividendo neto, impuesto 25 % y reinversión 40 %; Cash 20.000 al 2 %; Cost of Life 3.000 con hipoteca
vinculada de 600 (100.000 al 3 %); inflación 2 %; asignación 20 / 60 / 20; `save`. Resultan `y` = 3 %, `a` = 4 %.

| Línea                        | Mes 1        | Mes 2        | Mes 12       | Mes 120      |
| ---------------------------- | ------------ | ------------ | ------------ | ------------ |
| Ingreso ordinario            | 4.000,00     | 4.006,61     | 4.073,27     | 4.867,94     |
| Dividendo neto               | 187,50       | 189,51       | 210,26       | 533,27       |
| Interés de Cash              | 33,03        | 33,45        | 37,78        | 99,26        |
| Direct Reinvestment          | 108,03       | 109,26       | 121,89       | 312,57       |
| Available Income             | 4.112,50     | 4.120,31     | 4.199,43     | 5.187,90     |
| Living Expenses              | 2.400,00     | 2.403,96     | 2.443,96     | 2.920,76     |
| Debt Payments                | 600,00       | 600,00       | 600,00       | 600,00       |
| **Savings Capacity**         | **1.112,50** | **1.116,35** | **1.155,46** | **1.667,14** |
| Acciones al cierre           | 101.069,87   | 102.146,36   | 113.282,42   | 286.557,31   |
| Cost Basis (inicial 100.000) | 100.742,50   | 101.488,11   | 109.117,95   | 215.167,63   |
| Cash al cierre               | 20.255,53    | 20.512,25    | 23.145,97    | 60.531,40    |
| Hipoteca al cierre           | 99.427,50    | 98.852,80    | 92.983,04    | 13.122,28    |

La hipoteca se liquida en el mes 135. Conciliación del mes 1: Net Worth pasa de 20.000,00 a 21.897,91;
`327,374 + 108,032 + 1.112,50 + 350,00 = 1.897,906`. Coincide con Home: `4.112,50 − 3.000 = 1.112,50`.

**E2 — Déficit con fecha.** Ingreso 4.000, Living 3.000, cuota 600, inflación 2 %. Con ingresos al 1 %, el mes
183 aún ahorra 0,63 y el 184 falta 2,20: `viableThroughMonth = 183`. Con ingresos al 2 %, el ahorro pasa de
400,00 en el mes 1 a 885,95 en el 241.

**E3 — Cuotas liberadas.** Ingreso constante de 4.000; Living 2.500; coche 1.200 al 6 % con cuota 300 e hipoteca
50.000 al 3 % con cuota 600; inflación 2 %; sin amortización extra. El coche se liquida en el mes 5.

| Mes | Debt Payments | Living `save` | Ahorro `save` | Living `spend` | Ahorro `spend` |
| --- | ------------- | ------------- | ------------- | -------------- | -------------- |
| 4   | 900,00        | 2.512,41      | 587,59        | 2.512,41       | 587,59         |
| 5   | 615,23        | 2.516,56      | 868,21        | 2.801,33       | 583,44         |
| 6   | 600,00        | 2.520,71      | 879,29        | 2.820,71       | 579,29         |

**E4 — Composición.** 4 % + 3 % reinvertido al 100 % y sin impuesto compone al 7,15 % anual; 5 % + 3 %, al
8,18 %. La renta se cobra cada mes, y así el primer mes coincide con Income.

**E5 — Sin doble cómputo.** Acciones 100.000 con 2.250 netos (3 % bruto), todo disponible: apreciación 4.000 y
renta 2.250, 6.250 en total. En modo Default son hoy 9.250.

## 10. Limitaciones deliberadas

- Un ingreso o gasto puntual se repite cada año, como hoy: la proyección parte de importes anuales.
- Las nuevas aportaciones a Real Estate no generan alquiler.
- Si el gasto vinculado cubre menos meses que la deuda (termina este año), `r_d` es la media anual.
- La parte reinvertida de una renta sin vincular no tiene destino: no se suma a ningún activo y se avisa.
- Tipo impositivo único por clase, sin tramos ni compensaciones. El Cost Basis inicial es estimado.

## 11. Ingresos que continúan en Retirement

Aprobado el 2026-12-26: además de los alquileres y las rentas de inversión, continúan por defecto las
pensiones registradas en Income (`pensions_benefits` / `pension`), y el usuario puede desactivarlas.
Salarios, negocio, prestaciones y otros ingresos se detienen.
