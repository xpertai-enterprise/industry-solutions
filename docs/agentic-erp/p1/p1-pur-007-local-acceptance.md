# P1-PUR-007 Purchase invoice handoff local acceptance

## Boundary

Purchase & Procurement now emits a revision-bound `procurement.purchase-invoice-handoff.v1`
contract for a Finance invoice preview. It reuses the platform SOP handoff
envelope and carries the Purchase Order, supplier quote, invoice identity,
accounting period, line amounts, source evidence, and Purchase Order approval
evidence.

The handoff is a read-only preview input. It does not create a Finance document,
post to the General Ledger, approve an invoice, or pay a supplier. It is kept
separate from the existing `finance.posting-preview@1` comparison handoff.

## Behavior matrix

| Input | Result |
| --- | --- |
| Issued or received Purchase Order, matching invoice lines, period, and evidence | Requested handoff targeting `finance.purchase-invoice-preview@1` |
| Draft, pending approval, or approved Purchase Order | `invalid_transition` |
| Stale expected Purchase Order revision | `revision_conflict` |
| Accounting period in another scope | `scope_mismatch` |
| Missing invoice evidence | `missing_evidence` |
| Missing or non-Finance accounting period reference | `invalid_reference` |
| Invoice line quantity, unit price, or line total differs from the Purchase Order | `validation_failed` |
| Invoice currency differs from the Purchase Order | `validation_failed` |
| Subtotal, tax, or total does not reconcile, or total differs from the Purchase Order | `validation_failed` |

## Cross-App fixture

[`purchase-handoff.fixture.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-handoff.fixture.ts)
creates the Purchase Order and emits the invoice preview beside the Inventory
receipt request. Both handoffs preserve the same scope, Purchase Order revision,
approval evidence, and correlation ID.

## Evidence

- Contract: [`purchase-invoice-handoff.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-invoice-handoff.ts)
- Tests: [`purchase-invoice-handoff.spec.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-invoice-handoff.spec.ts)
- Fixture test: [`purchase-handoff.fixture.spec.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-handoff.fixture.spec.ts)
- Export: `manufacturing/procurement-quote-comparison/src/index.ts`

Run:

```sh
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec tsc -p tsconfig.spec.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/purchase-invoice-handoff.spec.ts src/lib/purchase-handoff.fixture.spec.ts
```

The complete P1 report is `corepack pnpm verify:erp-p1-current` and ends with
`VERIFY_P1_CURRENT_EXIT:0` when all checks pass. This acceptance covers the
contract and Finance preview fixture only. It does not claim that Finance has
created an invoice or posted a voucher in Xpert.
