# Architecture rules

- Every figure shown for a saved capture (Dashboard, Registros, reports, exports) comes from `src/lib/captureCalc.ts`, computed from the capture's own applied values, never from the current catalog or the stored `result_*` columns. Why: history must stay reproducible when the catalog changes.
- All reads of `material_captures` for totals go through `fetchCaptures` in `src/lib/capturesRepo.ts` (paginated). Why: totals must not depend on a row limit.
- A material's unit lives in `material_catalog.unidad` and is copied to each capture; code checks `esPorPieza()` / `unidad === "pza"`, never a material code. Why: pieces must never be summed as kg.
- Captures are never deleted from the app: annul with `status = 'anulado'` (and `is_confirmed = false`) and recover by restoring `status_previo` / `confirmado_previo`. Why: recovery must keep id, folio, client, dates and applied values.
- New captures carry a client-generated `id` that is reused on retries and in the offline queue; a `23505` error means "already saved". Why: retries and double clicks must not create duplicate rows.
- The capture form only creates new operations; drafts are keyed by client + year + month. Confirming or annulling an existing operation is an UPDATE by id.
- Report hashes are SHA-256 of the canonical text built by `reportCertification.ts` (`canonicalize`, sorted keys at every level), stored in `report_audit_log.contenido_canonico`. A report is inserted only on explicit emission, never on preview.
- UI uses the design tokens and `irm-*` classes in `src/index.css` (page, panel, band/measure, table, tag, alert, input, btn, seg, tabs); pages start with `<Navigation />` + `<PageHeader />` inside `<main className="irm-page">`. Why: one visual system across modules; the legacy `win-*` names only alias it.
- Both public links render `PublicGate` + `PublicContent` from `src/components/public/PublicView.tsx` (`mode="full" | "kpis"`). Why: token/PIN validation and formats must not diverge between the two views.
- Tables that must read on phones add `irm-table-stack` and a `data-label` on every cell. Why: page-level horizontal overflow is not allowed; scroll stays inside tables or maps.
