# P1-PUR-004 supplier award recommendation local acceptance

## Boundary

Purchase & Procurement now defines a scoped supplier award recommendation
after a Quote Comparison review is `ready_for_review`. The proposal binds the
comparison case, exact supplier quote, project scope, revision, rationale, and
source evidence. A human decision can approve, reject, request changes, or
return the proposal, and every decision requires decision evidence.

This is a controlled recommendation. It does not award a supplier, create a
Purchase Order, send an RFQ, pay an invoice, or approve itself. An approved
recommendation points to a separate Purchase Order control boundary.

## Behavior matrix

| Input | Result |
| --- | --- |
| Ready review, reviewed quote, matching revision and evidence | `proposed`, next step `human_approval` |
| Quote absent from reviewed projection | `invalid_reference` |
| Empty source evidence | `missing_evidence` |
| Cross-project quote or evidence | `scope_mismatch` |
| Stale decision revision | `revision_conflict` |
| Approve with decision evidence | `approved`, next step is separate PO control |
| Reject | `rejected`, next step `none` |
| Request changes or return | explicit non-terminal review path |
| Second decision after approval or rejection | `invalid_transition` |

## Evidence

- Contract: `manufacturing/procurement-quote-comparison/src/lib/purchase-supplier-award.ts`
- Tests: `manufacturing/procurement-quote-comparison/src/lib/purchase-supplier-award.spec.ts`
- Registry declaration: `manufacturing/procurement-quote-comparison/src/lib/erp-registry.ts`

Run:

```sh
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec tsc -p tsconfig.spec.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/purchase-quote-comparison.spec.ts src/lib/purchase-supplier-award.spec.ts
```

The full local report is `corepack pnpm verify:erp-p1-current` and ends with
`VERIFY_P1_CURRENT_EXIT:0` when all checks pass. This evidence covers the
contract and failure matrix. It does not claim a live supplier award or PO
creation in Xpert.
