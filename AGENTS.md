# Architecture rules

- Every figure shown for a saved capture (Dashboard, Registros, reports, exports) comes from `src/lib/captureCalc.ts`, computed from the capture's own applied values, never from the current catalog or the stored `result_*` columns. Why: history must stay reproducible when the catalog changes.
- All reads of `material_captures` for totals go through `fetchCaptures` in `src/lib/capturesRepo.ts` (paginated). Why: totals must not depend on a row limit.
- A material's unit lives in `material_catalog.unidad` and is copied to each capture; code checks `esPorPieza()` / `unidad === "pza"`, never a material code. Why: pieces must never be summed as kg.
- Captures are never deleted from the app: annul with `status = 'anulado'` (and `is_confirmed = false`) and recover by restoring `status_previo` / `confirmado_previo`. Why: recovery must keep id, folio, client, dates and applied values.
- New captures carry a client-generated `id` that is reused on retries and in the offline queue; a `23505` error means "already saved". Why: retries and double clicks must not create duplicate rows.
- The capture form only creates new operations; drafts are keyed by client + year + month. Confirming or annulling an existing operation is an UPDATE by id.
- Report hashes are SHA-256 of the canonical text built by `reportCertification.ts` (`canonicalize`, sorted keys at every level), stored in `report_audit_log.contenido_canonico`. A report is inserted only on explicit emission, never on preview.
- UI retains the pre-redesign layouts and `win-*` styling in `src/index.css`; `irm-*` helpers support later data controls without requiring industrial page layouts. Why: presentation can be restored independently of data corrections.
- Both public links render `PublicGate` + `PublicContent` from `src/components/public/PublicView.tsx` (`mode="full" | "kpis"`). Why: token/PIN validation and formats must not diverge between the two views.
- Tables that must read on phones add `irm-table-stack` and a `data-label` on every cell. Why: page-level horizontal overflow is not allowed; scroll stays inside tables or maps.
- `/` is the start route: it shows Login without a session and otherwise redirects to `homePathForRole(role)`; "home" links point to `/`, and the menu follows the work order (capture, records, dashboard, reports). Why: each role must land on its own work screen.
- Capture has one save action (the sticky bar button) that saves every ready row; rows only show their status. Why: two save paths confused users.
- An emitted report is reopened only from its stored `contenido_canonico` via `capturesFromReportContent` (`src/lib/reportBreakdown.ts`), never from live captures and never re-emitted. Why: a reopened report must show what was certified.
- Report grouping (client → material → month) lives in `src/lib/reportBreakdown.ts` and PDF download in `src/lib/reportPdf.ts`, shared by preparing and reopening. Why: both paths must render the same report.
- The Dashboard client filter is applied in `useDashboardFilter` to every figure, and year selectors use `yearOptions(fetchYearRange())`. Why: no figure may ignore the chosen client, and years must come from the data.
- Global tokens retain the pre-redesign light appearance; logo plates and reports remain light. Why: reverting appearance must not hide logos or affect printable documents.
- Dashboard and public links reuse the original custom chart components while obtaining values from the current capture aggregation hooks. Why: restoring charts must not restore obsolete calculation paths.
- Material display tones cycle by visible row index through `materialToneClass` and global CSS tokens, independently of status. Why: consecutive boxes and rows have distinct tones without altering saved data.

- The material summary and its certified CSV export live in Registros and use the same filtered calculated operations as the records list. Why: moving the detail view must not introduce a second dataset or change historical calculations.
- The per-client executive view (`/vista-ejecutiva`, global roles only) and its report derive everything from `buildExecutiveSummary` in `src/lib/executiveSummary.ts`, rendered by `ExecutiveContent` on screen and in `ExecutiveReportDoc`. Why: the screen, the PDF and a reopened report must read the same.
- An executive report is emitted as `tipo_reporte = "resumen_ejecutivo"`; its sections, conclusion text, recipient and previous-period totals are stored inside the certified content and reopened via `executiveFromReportContent`. Why: personalised text and comparisons must be covered by the hash and not depend on live data.
- Report PDFs are paginated into US Letter pages by `src/lib/reportPdf.ts`, with break positions from `computePageBreaks` (`src/lib/pdfPages.ts`) and a "Página X de Y" footer on every page. Why: the page count shown to the client must match the sheets that print, and cards must not be cut.
