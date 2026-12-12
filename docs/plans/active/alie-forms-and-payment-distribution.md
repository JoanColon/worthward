# Homogeneización de formularios ALIE y distribución temporal

## Estado

- Fase 1 (auditoría y contrato): completada.
- Fase 2 (Expenses): implementada (Yearly + Irregular, validación de asignación, Monthly de solo
  lectura salvo irregular, acción «Use allocated amount as annual total»).
- Fase 3 (Income): implementada (Overview/Monthly/Settings, motor compartido, dividendos
  vinculados con patrón relativo, split de reinversión). Pendiente de revisión visual.
- Fase 4 (Assets/Liabilities): implementada (Overview/Settings, footer y descarte compartidos).
- Fase 5: lint, tests y build ejecutados; falta la validación visual en navegador (`/design-system`,
  desktop y móvil) y capturas.

## Objetivo

Ver la petición original: formularios ALIE coherentes con ExpenseForm y un único motor de
distribución temporal para Income y Expenses.

## Contrato elegido

- Motor: `functions/shared/core/payment-schedule.js` (Expenses e Income delegan).
- Expenses: sin cambios persistidos; `irregular` se presenta como Yearly + Irregular.
- Income recurrente: `distribution`, `startMonth`, `monthlyWeights` opcionales. Ausentes =
  comportamiento anterior (reparto uniforme), por lo que no hay migración ni cambio silencioso.
- Dividendos vinculados: la sincronización conserva distribución y patrón (`linkedDividendCalculation`).
- Semántica nueva: el mes de inicio de un ciclo periódico es referencia, no alta (afecta solo al
  fallback `buildMonthlyExpenseSchedule`; los gastos guardados usan `monthlyAmounts`).

## Fuera de alcance

Formularios de Cash, Real Estate, Mortgage y Portfolio; lectura de dividendos mensuales desde
Google Sheets; migraciones y producción; reglas de Firestore (no cambian).

## Riesgos y cuestiones abiertas

- Sin validación visual en navegador todavía; sin tests de componentes (el repo no los tiene).
- Los ingresos con frecuencia trimestral existentes se muestran como «Spread evenly» (su
  comportamiento legacy) hasta que el usuario elija «On each payment».
- Un gasto existente con meses personalizados y frecuencia automática conserva sus importes, pero
  Monthly es de solo lectura; para editarlos hay que pasar a Yearly + Irregular.
- Un dividendo vinculado irregular cuyo importe importado es 0 permite guardar (patrón conservado).

## Refinamiento de IncomeForm (Salary y Dividends)

- Salary (empleo y pensiones): Overview con selector vertical de método (Annual net salary,
  Monthly salary + extra payments, Irregular); sin «Number of payments per year». Pagas extra con
  selector de meses (`ExtraPaymentsField`) y un importe independiente por mes; Monthly muestra
  Month | Base | Extra | Total en solo lectura. Irregular reutiliza el motor de Expenses y se
  persiste como `recurring` anual irregular (sin campos nuevos; `recurring` se añade a los modos
  permitidos de empleo).
- Dividends: Income source (Manual | Linked portfolio, el origen vinculado no se puede desvincular al
  editar), Annual dividend income o bloque de portfolio de solo lectura, Payment distribution y un
  único resumen (`DividendAnnualSummary`: KPI + barra reinvertido/disponible). Monthly añade
  columnas Reinvested y Disposable; Linked no ofrece «Use allocated amount» y con importe 0 muestra
  ceros conservando el patrón.
- Retrocompatibilidad: `describeAnnualIncomeDistribution` reinterpreta modelos históricos sin
  cambiar importes. Efecto: un dividendo antiguo mensual/trimestral/one-time se guarda, al editarlo,
  como anual con distribución equivalente.
- Rental Income: tres métodos (Monthly rent con selector de meses `MonthChipSelector`, Annual rental
  income, Irregular), mismo motor y mismo contrato (sin campos nuevos). Sin vinculación a
  inmuebles todavía.
- Pendiente: validación visual en navegador (sin herramienta de navegador en la sesión).

## Siguiente paso

Validación visual y de interacción en navegador de los cuatro formularios; ajustar estilos si
aparecen diferencias.
