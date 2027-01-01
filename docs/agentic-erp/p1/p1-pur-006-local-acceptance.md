# P1-PUR-006 Purchase receipt handoff local acceptance

## Boundary

Purchase & Procurement now emits a revision-bound `procurement.purchase-receipt-handoff.v1`
contract for Inventory & Warehouse. The contract reuses the platform SOP handoff
envelope and carries the issued Purchase Order, warehouse, location, expected
receipt lines, source evidence, and Purchase Order approval evidence.

The handoff is a request only. It does not create a warehouse receipt, increase
stock, mutate the Purchase Order, or call an Inventory implementation.

## Behavior matrix

| Input | Result |
| --- | --- |
| Issued Purchase Order, matching lines, warehouse, location, and evidence | Requested handoff targeting `inventory-warehouse.receipt@1` |
| Draft, pending approval, or approved Purchase Order | `invalid_transition` |
| Cancelled, received, or closed Purchase Order | `invalid_transition` |
| Stale expected Purchase Order revision | `revision_conflict` |
| Warehouse or location in another scope | `scope_mismatch` |
| Missing receiving evidence | `missing_evidence` |
| Quantity, unit, item, or line coverage differs from the Purchase Order | `validation_failed` |
| Non-Inventory warehouse or location reference | `invalid_reference` |
| Repeated idempotency key in a provider batch | `duplicate_action` from the uniqueness guard |

## Cross-App fixture

[`purchase-handoff.fixture.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-handoff.fixture.ts)
creates an approved and issued Purchase Order and emits both the receipt and
Finance invoice handoffs with the same project scope and correlation ID.

## Evidence

- Contract: [`purchase-receipt-handoff.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-receipt-handoff.ts)
- Tests: [`purchase-receipt-handoff.spec.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-receipt-handoff.spec.ts)
- Fixture test: [`purchase-handoff.fixture.spec.ts`](../../../manufacturing/procurement-quote-comparison/src/lib/purchase-handoff.fixture.spec.ts)
- Export: `manufacturing/procurement-quote-comparison/src/index.ts`

Run:

```sh
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec tsc -p tsconfig.spec.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/purchase-receipt-handoff.spec.ts src/lib/purchase-handoff.fixture.spec.ts
```

The complete P1 report is `corepack pnpm verify:erp-p1-current` and ends with
`VERIFY_P1_CURRENT_EXIT:0` when all checks pass. This acceptance covers the
contract and fixture only. It does not claim that Inventory & Warehouse is
implemented or that a live receipt was created in Xpert.
