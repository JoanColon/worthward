# Mobile keyboard management e inline editing

## Estado

Fases 1–3 implementadas el 14 de diciembre de 2026. Pendiente: validación con teclado virtual real
(Android nativo, Chrome móvil, Safari iOS). Lint, tests y build pasan.

## Auditoría (causas)

- Umbral fijo de 120 px y referencia `window.innerHeight`: con Android redimensionando la WebView,
  `innerHeight` y `visualViewport` bajan a la vez, el inset sale 0 y el teclado nunca se detecta.
- `scrollIntoView` sin comprobar visibilidad, tras timers de 60/180 ms.
- `q-popup-edit` posicionado con un override `!important` que dependía de ese estado.
- El footer de navegación no se ocultaba con el teclado abierto.

## Alcance

1. Gestión global: `src/utils/keyboard-viewport.js` (geometría pura, testeada) y
   `src/boot/mobile-viewport.js` (listeners, revelado acotado).
2. `InlineValueEdit` sustituye los 6 `q-popup-edit`: `SimpleValueEditor`, `MonthlyAmountsTable`,
   `StrategyAllocationRow` y 3 en `WhatIfStrategyPage`.
3. Limpieza (override de popup, `scroll-margin`, claves i18n `quickEdit.title`) y
   `docs/DESIGN_SYSTEM.md`.

## Fuera de alcance

Modelo de datos, Firestore, Functions, lógica financiera, contratos de persistencia.

## Validación manual pendiente

Input al inicio/centro/final de página, en diálogos y bottom sheets, dentro de contenedores con
scroll, cambio entre inputs con teclado abierto, apertura/cierre repetido, footer restaurado sin
saltos, y desktop sin regresiones.
