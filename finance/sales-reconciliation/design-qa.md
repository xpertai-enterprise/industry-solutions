# Sales Reconciliation Details Studio — Design QA

## Evidence

- Source visual truth: `/var/folders/zr/dr3n4hcx5h1fr9c63_gncck40000gn/T/codex-clipboard-c536617d-d729-4578-b36c-822fc316cfc7.png`
- Browser-rendered implementation: `test-results/09-details-reference-viewport.png`
- App-region implementation: `test-results/12-details-app-region.png`
- Full-view comparison: `test-results/11-details-source-implementation-comparison.png`
- Focused workspace comparison: `test-results/13-details-focused-comparison.png`
- Collapsed-inspector evidence: `test-results/08-details-full-height-collapsed.png`
- Source pixels: 2254 × 1846
- Implementation pixels: 1758 × 1535
- Browser CSS viewport: 1758 × 1535 at 1× screenshot density
- Remote app CSS viewport: 1190 × 1493
- Normalization: both full-view images were proportionally contained in equal-height 879 × 768 comparison cells; focused regions were proportionally contained in equal-height 900 × 768 cells. The host-side ChatKit split is outside the plugin and was retained as an environmental difference.
- State: sealed batch `DEMO-2026-06-R3`, invoice details module, inspector expanded; collapse and restore states also verified.

## Findings

- No actionable P0, P1, or P2 differences remain for the requested layout change.
- Fonts and typography: host font tokens and compact control typography are retained; headings, helper text, sheet headers, and inspector labels preserve the existing hierarchy without new wrapping or clipping.
- Spacing and layout rhythm: the previous large card gaps and unused lower region are removed. The card now has `0px` internal gap and `0px` vertical padding; the app, content, card, workspace, workbook, and inspector form a continuous full-height flex chain.
- Colors and visual tokens: existing host-derived surface, border, foreground, muted, semantic-status, and focus tokens remain unchanged in the new layout.
- Image and asset fidelity: no new raster assets, substitute glyphs, handcrafted SVGs, or placeholder imagery were introduced. Existing Lucide panel icons remain sharp and consistent with the command bar.
- Copy and content: the product-facing spreadsheet and inspector copy remain intact, and no `UniverJS` branding is visible. The new control uses explicit `收起检查器` / `显示检查器` labels and exposes its state with `aria-expanded`.
- Responsive and interaction state: at the normal app viewport the workbook expands from 740px to 967px when the inspector is collapsed, a 227px gain, and returns to 740px when restored. At the reference viewport the workbook is 903 × 1290px with the inspector open.
- Console errors checked: 0.

## Full-view Comparison

The source shows three annotated empty zones: two internal vertical gaps around the details toolbar/filter area and a large unused area below the sheet. The implementation comparison shows the command bar directly attached to the card, a compact filter row, and the workbook/inspector extending to the bottom of the available app viewport.

## Focused Region Comparison

The focused comparison confirms that the invoice grid is no longer capped to a fixed desktop height. It grows from the compact controls to the lower viewport edge while the inspector independently fills and scrolls within the same workspace track.

## Comparison History

### Iteration 1

- Earlier P1: fixed/clamped card height left a large unused lower region and materially reduced spreadsheet working space.
- Earlier P2: default Card `gap` and vertical padding created visible blank bands between the card sections.
- Earlier P2: the inspector permanently consumed horizontal space.
- Fixes made:
  - established a 100% height chain from `html/body/#root` through the app, details content, studio card, workspace, and workbook;
  - removed Card gap and vertical padding;
  - replaced the fixed desktop card height with the available parent height;
  - added an accessible compact inspector collapse/restore control;
  - added a one-column collapsed workspace state so the workbook consumes all available width.
- Post-fix visual evidence: `test-results/09-details-reference-viewport.png`, `test-results/08-details-full-height-collapsed.png`, and `test-results/13-details-focused-comparison.png`.
- Post-fix result: no remaining P0/P1/P2 issue.

## Primary Interactions Tested

- Open invoice details from the workbench navigation.
- Render and paint the spreadsheet in the full-height container.
- Collapse the field inspector and verify it detaches from the layout.
- Verify the workbook expands by 227px at the normal app viewport.
- Restore the inspector and verify the workbook returns to its original width.
- Verify no `UniverJS` product name is visible.

## Follow-up Polish

- P3: if the host later exposes a narrower fixed Workbench split, the text label on the inspector toggle could collapse to an icon-only tooltip below a dedicated breakpoint. This is not needed at the current verified widths.

---

# Sales Reconciliation Overview — Design QA

## Evidence

- Source visual truth: `audit/overview-2026-07-25/01-prototype-overview.png`
- Browser-rendered implementation before correction: `audit/overview-2026-07-25/02-live-overview-before.png`
- Browser-rendered implementation after correction: `audit/overview-2026-07-25/04-live-overview-after.png`
- Full-view comparison: `audit/overview-2026-07-25/05-prototype-live-after-comparison.png`
- Focused dashboard comparison: `audit/overview-2026-07-25/06-dashboard-focused-comparison.png`
- Browser screenshots: 1564 × 964 at 1× screenshot density
- Remote app CSS viewport: 999 × 922; content area: 999 × 833
- State: sealed batch `DEMO-2026-06-R3`, overview module

## Findings

- No actionable P0, P1, or P2 differences remain.
- Information hierarchy: the overview now answers the close-readiness question with the correct four KPI semantics—SAP gross sales, Golden Tax gross sales, unreconciled difference, and automatic match rate.
- Layout rhythm: all four KPI cards remain on one row at the verified viewport. Reconciliation progress and priority exceptions form the first analysis row; source readiness and recent activity form the second.
- Density: KPI cards are 82px high, source readiness is a two-column grid, and the content area has 0px vertical overflow. The complete overview is visible without scrolling.
- Fonts and typography: host font tokens and compact type scales preserve the intended studio hierarchy without clipping or unintended wrapping.
- Colors and visual tokens: foreground, muted text, border, surface, focus, and status colors continue to derive from host-compatible theme variables and remain legible in light and dark themes.
- Image and icon fidelity: no raster placeholders, substitute glyphs, or custom SVGs were introduced. Existing Lucide icons remain consistent with the Workbench command language.
- Copy and content: labels now match the documented business semantics. Batch state, exception counts, source filenames, row counts, validation states, and recent activities are derived from the current application state.
- Console errors checked: 0.

## Comparison History

### Iteration 1

- Earlier P1: the fourth KPI showed customer coverage instead of the documented automatic match rate, weakening the “can we close?” decision.
- Earlier P2: the KPI grid wrapped to 2 × 2 and the overview produced 402px of vertical overflow, hiding priority exceptions and recent activity below the fold.
- Earlier P2: source readiness was presented as a long vertical list rather than a compact 2 × 2 readiness matrix, and the section grouping did not follow the prototype.
- Fixes made:
  - corrected the KPI definitions and computed automatic match rate from matched invoices;
  - rebuilt the overview as a compact four-column KPI strip plus a two-row studio grid;
  - limited priority exceptions and recent activity to decision-relevant summaries;
  - arranged the four source files in two columns;
  - tightened card padding, row gaps, badges, and status metadata.
- Post-fix metrics: 0px vertical overflow, four KPI columns, two source columns, and the full decision surface visible at 999 × 922.

## Primary Interactions Tested

- Open the overview for sealed batch `DEMO-2026-06-R3`.
- Select a priority exception and verify the corresponding exception detail opens.
- Return to the overview and verify the compact dashboard restores correctly.

## Intentional Deviation

- P3 follow-up: the prototype includes a six-month match-rate trend, but the current backend contract does not expose a historical metric series. The implementation keeps the real current-period completion view instead of fabricating history. A trend chart can be added when the data contract supplies period-level metrics.

---

# Sales Reconciliation Identity Icons — Design QA

## Evidence

- User reference: `/var/folders/zr/dr3n4hcx5h1fr9c63_gncck40000gn/T/codex-clipboard-f61d628c-5d79-4a3f-94a6-a380c713ef75.png`
- Installed-platform result: `test-results/07-installed-icon-unified.png`
- Light remote-view result: `test-results/01-overview.png`
- Dark remote-view result: `test-results/05-dark-overview.png`

## Findings

- The former fixed-menu clipboard icon and black balance-scale header icon used different metaphors and visual weights.
- Both surfaces now share one application identity: a low-chroma teal tile, reconciled document, and approval check.
- The host fixed-menu icon renders as a self-contained 256-unit SVG at 18 × 18px.
- The Workbench header icon renders from the same geometry and palette at 32 × 32px.
- The SVG uses fixed accessible identity colors outside the iframe, contains no external resources or event handlers, and remains clear in light and dark themes.
- The host icon exposes the label “Sales reconciliation”; the header copy already names the app, so its duplicate SVG is correctly decorative with `aria-hidden="true"`.
- Installed-platform console errors checked: 0.

## Validation

- TypeScript checks passed for server and remote-component sources.
- Five Jest suites / seven tests passed, including icon safety and source-of-truth assertions.
- Production build and generated remote-asset freshness checks passed.
- Full Workbench E2E passed with 74 host requests and nine mutations.
- Installed Xpert rendering was verified after plugin refresh and API restart.

---

# Legacy Chinese File Names — Regression QA

## Evidence

- User reference: `/var/folders/zr/dr3n4hcx5h1fr9c63_gncck40000gn/T/codex-clipboard-b096f95d-6db9-48a4-a51b-f264e43e81de.png`
- Installed R1 result: `test-results/09-r1-source-readiness-filenames.png`

## Findings

- Root cause: the early R1 upload persisted UTF-8 multipart file-name bytes as Latin-1 text inside `sourceReadiness`; the later upload normalization did not repair historical JSON during reads.
- Upload boundaries now normalize names before Workspace Files storage.
- Historical batch DTOs and overview responses repair Latin-1 and Windows-1252 mojibake without mutating the stored JSON.
- Legacy names are normalized before copying source files into a new revision, preventing the corruption from propagating.
- Audit summaries repair the same encoding pattern at the presentation boundary.
- Installed R1 verification found all four expected Chinese workbook names exactly once and no mojibake marker characters.
- Installed-platform console errors checked: 0.

## Validation

- Six Jest suites / ten tests passed, including legacy persisted JSON and Windows-1252 cases.
- Server and remote-component typechecks passed.
- Production build and generated asset freshness checks passed.
- Full Workbench E2E passed with 74 host requests and nine mutations.

final result: passed
