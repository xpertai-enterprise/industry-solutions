# P1-PUR-005 Purchase Order local acceptance

## Boundary

Purchase & Procurement now defines `procurement.purchase-order.v1` as the
current Purchase Order contract. It binds the order to an approved supplier
award recommendation, supplier quote, project scope, buyer, lines, revision,
and trace evidence.

The lifecycle is `draft`, `pending_approval`, `approved`, `issued`,
`partially_received`, `received`, `closed`, or `cancelled`. Approval requires
a decision actor and decision evidence. Issuing, receiving, closing, and
cancelling require evidence. Every applied transition is revision-bound and
increments the order revision.

Creating a draft is an explicit pure contract operation. This slice does not
persist an order, issue it to a supplier, receive goods, post an invoice, or
make a payment. It does not add migration compatibility.

## Behavior matrix

| Input | Result |
| --- | --- |
| Approved award with matching quote and scoped lines | `draft`, revision `0` |
| Proposed or rejected award | `invalid_transition` |
| Draft → issued | `invalid_transition` |
| Pending approval → approved without decision evidence | `missing_evidence` |
| Stale transition revision | `revision_conflict` |
| Approved → issued → received → closed | each step increments revision and retains evidence |
| Pending approval → draft | explicit return-for-changes path |

## Evidence

- Contract: `manufacturing/procurement-quote-comparison/src/lib/purchase-order.ts`
- Tests: `manufacturing/procurement-quote-comparison/src/lib/purchase-order.spec.ts`
- Export: `manufacturing/procurement-quote-comparison/src/index.ts`

Run:

```sh
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec tsc -p tsconfig.spec.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/purchase-order.spec.ts
```

The complete report is `corepack pnpm verify:erp-p1-current` and ends with
`VERIFY_P1_CURRENT_EXIT:0` when all checks pass. This evidence covers the
contract and lifecycle matrix. It does not claim a live Purchase Order was
created or sent in Xpert.
