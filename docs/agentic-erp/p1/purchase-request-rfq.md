# Purchase Request and RFQ foundation

This slice establishes the first contract boundary for the `Purchase &
Procurement` App. It is deliberately separate from the existing Quote
Comparison case model.

## Purchase Request

`purchase-request.ts` defines:

- stable `requestId` and display-only `requestNo`
- tenant, organization, workspace, and Project scope
- requester actor and request lines
- string-based quantity and money values
- revision and evidence references
- lifecycle states `draft`, `submitted`, `in_review`, `approved`, `rejected`,
  `cancelled`, and `converted_to_rfq`

The state machine rejects a direct `draft → approved` transition. A rejected
request can return to `submitted`, while a converted request is terminal in this
slice.

## RFQ roles and SOP

`purchase-rfq.ts` defines four roles and their Assistant mapping.

| Role | Assistant | Responsibility |
| --- | --- | --- |
| `requester` | `purchase-request-assistant` | State the need and provide requirement evidence |
| `buyer` | `purchase-rfq-assistant` | Validate the request and prepare supplier sourcing |
| `approver` | `purchase-approval-assistant` | Approve or return the sourcing request |
| `reviewer` | `purchase-review-assistant` | Review evidence and exceptions |

The versioned SOP is `procurement.rfq@1` and uses `purchase-request` as its
Project type. Its first stages are:

```text
draft
  → submit-request → submitted
  → review-request → in_review
  → approve-request → approved [human decision evidence]
  → open-rfq → converted_to_rfq
       └─ handoff to procurement.quote_to_ledger@1
```

The approval and RFQ opening stages retain human confirmation. The handoff
declares the target SOP and does not create a Quote Comparison case yet.

## Verification

```sh
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec \
  vitest run src/lib/purchase-request.spec.ts src/lib/purchase-rfq.spec.ts
```

The tests cover stable references, valid and rejected transitions, role-to-
Assistant mappings, human approval evidence, and the Quote Comparison handoff.
