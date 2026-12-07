# User flows

> **Especificación congelada.** Describe el diseño aprobado del rediseño de Expenses y puede
> mencionar nombres anteriores (`isRemainingEstimate`, `remainingEstimateLevel`, subcategoría
> `Other`, «Remaining estimate»). El contrato vigente está en [`DATA_MODEL.md`](../../DATA_MODEL.md),
> [`FINANCIAL_ENGINE.md`](../../FINANCIAL_ENGINE.md) y [`DECISIONS.md`](../../DECISIONS.md)
> («Expenses — Unclassified como concepto único»); ante cualquier diferencia prevalecen esos documentos.

## Planning

First visit → monthly estimates → at least one numeric value, including explicit zero → create plan
atomically → category overview. Simple category → direct financial detail → Break down expenses →
known subcategories and amounts → preview Other, monthly schedules and annual change → confirm.
Detailed category → single item opens directly; multiple expand inline → item detail. Add subcategory
creates General; Add item adds an independent amount and warns about General. Continue breakdown
explicitly consumes the residual. Exhausted residual disappears from the normal list but remains
persisted. Settings → Archive → preview current/future impact → confirm → archived list; Restore at
zero. Previous months remain unchanged by later model edits.

## Tracker

No completed plan → contextual setup CTA. Plan exists → Record / Review → Manage tracking → select
subcategory. Existing detailed item → enable; missing subcategory/category → create General with
known or unknown estimate; simple category → explicit breakdown preview first. Record tile → select
item only if multiple eligible → amount/date/notes/ownership → server validates the target → save →
recent entries. Residuals and archived items are absent from new-entry selection. Disable → preserve
history; authorized corrections remain available from historical views.

## Review

Choose month → compare planned/recorded/applied → expand multi-item groups → keep estimate / use
recorded / add recorded → preview delta → update month. No records is not zero; explicit zero requires
a reviewed tracked decision. Keep estimate can be reviewed. Later add/edit/delete keeps the previous
decision, applies the corrected result immediately and marks the item pending. Reconfirm → reviewed.
Future estimates remain unchanged.

Todas las pantallas usan el copy contextual de `UX_COPY.md`, no muestran nombres técnicos de capas y
no amplían el alcance funcional aprobado.
