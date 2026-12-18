# Public release redaction

This repository is a sanitized public copy of the private `solutions` workspace.

Removed before publication:
- customer sales-reconciliation demo workbooks, expected results, and dependent fixture tests
- customer/company identifiers embedded in demos, tests, previews, and generated assets
- internal BOM lifecycle documentation, manuals, roadmap/process material, architecture notes, and brand assets
- business-specific quotation and operations templates
- internal AGENTS instruction files
- the default database password fallback in an acceptance-test script

Runtime database credentials must be supplied through `DB_PASS`; no credential is stored in this repository. Git history is not included in this archive.
