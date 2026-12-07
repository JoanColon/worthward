# Worthward — Expenses redesign: baseline funcional aprobada

> **Especificación congelada.** Describe el diseño aprobado del rediseño de Expenses y puede
> mencionar nombres anteriores (`isRemainingEstimate`, `remainingEstimateLevel`, subcategoría
> `Other`, «Remaining estimate»). El contrato vigente está en [`DATA_MODEL.md`](../../DATA_MODEL.md),
> [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`DECISIONS.md`](../../DECISIONS.md)
> («Expenses — Unclassified como concepto único»); ante cualquier diferencia prevalecen esos documentos.

Estado: alcance de producto y UX aprobado para MVP. No ampliar sin una nueva decisión de producto.
La interfaz permanece en inglés y reutiliza el sistema de diseño del repositorio.

## Planning y onboarding

- El primer acceso solicita estimaciones mensuales por categoría. Se pueden omitir categorías, pero
  debe introducirse al menos una estimación; cero explícito es válido y blanco significa “no crear”.
- Tracker permanece bloqueado hasta completar este onboarding. No existe Skip para un plan vacío.
- Layer 1 es una estimación global de categoría y Layer 2 contiene subcategorías e ítems. Estos
  nombres técnicos nunca se muestran al usuario.
- Un ítem abre directamente su ficha; varios ítems se expanden inline. Desde la ficha individual se
  puede añadir un segundo ítem.
- La ficha común mantiene Overview / Monthly / Settings y todas las propiedades financieras
  existentes: estimación, distribución, frecuencia, recurrencia, variabilidad, necesidad,
  titularidad, notas, vínculos, plan, registrado y aplicado.

## Breakdown

- `Break down expenses` es una transición explícita, guiada y atómica de simple a detallado.
- La selección de subcategorías solicita únicamente importe y unidad mensual/anual. La distribución,
  el calendario y el desglose en ítems se refinan posteriormente desde Level 2.
- El usuario introduce solo los importes conocidos. La diferencia mensual no negativa se conserva
  en la subcategoría Other como residual identificable mediante `isRemainingEstimate`.
- El ítem simple original conserva su ID, identidad, notas, ownership, clasificación y calendario,
  y se convierte en el residual. General es siempre un ítem ordinario.
- Si el desglose supera la estimación original, el preview muestra claramente el incremento mensual
  y anual antes de confirmar.
- `Continue breakdown` reutiliza la misma operación atómica y consume explícitamente el residual.
  `Add item` nunca redistribuye ni reduce automáticamente otros importes.
- Si ya existe General, se advierte del posible doble conteo y se muestra el nuevo total; no se
  renombra ni ajusta automáticamente.
- Cuando el residual es cero en todos sus meses, se oculta del listado habitual sin borrar el
  documento, su ID o sus notas. No se añade un estado específico para ello.

## Ciclo de vida

- Archive conserva documento, ID, nombre, propiedades e histórico. Establece estimación y los doce
  importes mensuales a cero, marca `archived` opcionalmente y excluye el ítem de listados activos y
  nuevos registros.
- Todos los meses anteriores al corriente conservan su snapshot de Expenses, incluso si no tienen
  `positionStatus: closed`. El preview muestra el impacto del mes corriente y futuro.
- Restore retira el archivo y mantiene la estimación a cero hasta que el usuario defina otra.
- No se introducen periodos de actividad, fechas efectivas ni copia del importe anterior.
- Los gastos controlados por hipoteca no pueden archivarse ni convertirse mientras la relación pueda
  reponer o contradecir el importe.
- Delete se reserva a errores y solo se permite cuando el backend comprueba que no existen registros,
  decisiones de revisión ni vínculos financieros.

## Tracker

- La activación es por subcategoría y el registro es por ítem detallado.
- Una categoría simple exige breakdown explícito antes de activar Tracker. Una subcategoría nueva
  crea General y puede usar estimación conocida o desconocida.
- Residuales y archivados no son seleccionables para registros nuevos. Sus referencias históricas y
  correcciones autorizadas se conservan.
- El selector de ítem solo aparece cuando hay varios ítems elegibles. Cada registro conserva importe,
  fecha, notas y titularidad.
- Desactivar tracking impide nuevos registros sin borrar entradas o revisiones anteriores.

## Monthly Review

- Review muestra Plan / Recorded / Applied y decide individualmente por ítem: `model`, `tracked` o
  `combined`. Las acciones agrupadas siguen escribiendo una decisión para cada ítem.
- Ausencia de registros no equivale a cero. `tracked` revisado sin registros representa cero
  explícitamente confirmado; `model` revisado conserva la estimación.
- Una modificación posterior de un registro mantiene la decisión, aplica inmediatamente el importe
  corregido y cambia el estado a `pending`. Confirmar de nuevo lo cambia a `reviewed`.
- La decisión solo afecta al mes seleccionado y nunca modifica estimaciones futuras.

## Fuera de alcance

Nuevas funcionalidades, rediseño global de paleta, sugerencias automáticas desde históricos,
conversiones implícitas al añadir ítems, conversión inversa, formatos de datos alternativos y
compatibilidad con clientes no publicados.
