# Redaction manifest

Source: private `private source repository` repository (working tree export; Git history is not included).
Destination package: `industry-solutions`.

## Removed paths

- `finance/sales-reconciliation/demo-data/**`
- `manufacturing/bom-lifecycle/docs/**`
- `manufacturing/bom-lifecycle/assets/brand/bom-lifecycle-overview-zh-v1.png`
- `manufacturing/bom-lifecycle/docs/downloads/pbom-library/pbom-library-manual-kit.zip`
- `manufacturing/bom/src/lib/drawing-material/assets/quotation-templates/wolong-quotation-v1.xlsx`
- `manufacturing/bom/docs/物料本体标准化与快速报价系统操作手册.docx`
- internal `AGENTS.md` instruction files
- `manufacturing/bom/docs/架构/**` internal architecture notes
- tests that required the removed customer workbook fixtures

## Sanitization changes

- Replaced customer/company names and customer-specific codes in source fixtures and generated assets with neutral demo names/codes.
- Replaced the database password fallback with a required `DB_PASS` environment variable.
- Removed repository history and Git metadata from the package.

## Verification

- No `.git` directory is included.
- No office documents, archive bundles, or private image assets remain.
- Scanned text files for common API keys, private keys, bearer tokens, database URLs, password literals, private-repository references, and identified customer names.
- The package contains source files only; runtime credentials must be supplied through environment variables.
- Generated frontend bundles (`**/remote-components/**/app.js` and `app.css`) removed; regenerate during deployment.
- Entire `plugins/fdd-local-validation/**` package removed at the owner's request; it is not part of the public release.
