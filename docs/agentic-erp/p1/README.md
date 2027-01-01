# Agentic ERP · P1 controlled runtime collaboration

This is the first P1 implementation slice after the P0 contract freeze. It
keeps Project Pipeline scheduling and execution history in Xpert, while giving
ERP Plugins a stable way to declare their adapters and persist the business
receipt for accepted work.

Community contributors should use the [P1 task catalog](../../community/tasks.md)
to claim a bounded slice instead of opening a broad P1 implementation request.

The planned replacement of the current Quote Comparison plugin with a full
Purchase & Procurement App is documented in
[`purchase-procurement-app-migration-plan.md`](./purchase-procurement-app-migration-plan.md).

## P1 objectives

1. Register adapter capabilities by stable reference, owner Plugin, contract
   version, scope, and read-only or controlled-execution semantics.
2. Bind every Plugin operation to the exact Project Pipeline instance, run,
   round, node, generation, operation ID, and idempotency key.
3. Persist a business-owned execution receipt after a Plugin accepts its
   result, then expose it as versioned evidence.
4. Make the registry snapshot and latest receipt visible in the Procurement
   Workbench so a reviewer can verify the runtime boundary without inspecting
   logs or internal tables.
5. Keep later P1 capabilities separately scoped so they cannot be mistaken for
   this first read-only review slice.

## Implemented in this slice

### ERP Core contracts

`packages/erp-core` now provides:

- `ErpAdapterDescriptor` and `ErpAdapterRegistrySnapshot`
- `InMemoryErpAdapterRegistry` with idempotent registration and conflict checks
- `ErpPipelineExecutionReceipt` with operation identity, generation, output
  evidence, status, outcome, error, and timestamps
- stable errors for adapter conflicts, missing registrations, receipt
  conflicts, and missing receipts
- contract tests for registration, read-only capability rules, successful
  receipts, pending receipts, and failed receipts

The registry is a descriptor registry. It does not contain executable classes,
database connections, credentials, or platform scheduling logic.

### Xpert runtime bridge

`packages/erp-xpert-runtime` bridges ERP descriptors to Xpert's
`ProjectPipelineRuntimeAdapterRegistry`. The bridge validates the ERP kind and
reference, delegates actor-scoped provider resolution to the Plugin SDK, and
keeps descriptor snapshots available for Workbench inspection. It does not
create a second runtime execution registry.
Repeated registration of the same runtime instance in one scope is idempotent.
Different organization scopes may bind different providers for the same
contract reference, while cross-Plugin takeover remains governed by the SDK
owner rules.

### Procurement runtime

Procurement registers its Project Pipeline adapters in the Core registry and
persists the receipt in `plugin_procurement_erp_pipeline_receipt`.

The `procurement.review_comparison@1` operation now uses a keyed receipt. A
successful operation returns two output ports:

- `result` for the existing comparison projection
- `receipt` for the business execution receipt

The receipt evidence resolver checks the scoped idempotency key and stored
digest before returning the receipt. Repeating the same key is idempotent. A
different receipt for an existing key is rejected.
If a database unique-key race occurs after the initial lookup, Procurement
re-reads the scoped row and applies the same digest decision instead of exposing
a driver-specific duplicate-key error.

This is a fresh-system schema. `ProcurementErpPipelineReceipt` is the current
TypeORM entity and is created by ordinary Xpert entity synchronization. This
slice does not add a legacy migration, column backfill, compatibility adapter,
or historical data conversion.

### Workbench surface

The Procurement Workbench case detail now includes an `ERP Runtime` panel. It
shows:

- the registered adapter count and descriptors
- each adapter owner, kind, and read-only or controlled-execution state
- the latest business receipt status, outcome, operation, idempotency key, run,
  and digest
- a `查看项目流水线` action that opens the platform Project Pipeline view when
  the case has a Project binding

The panel is read-only. It does not approve, post, retry, or mutate a business
case.

## Phase plan after this slice

### P1-A Adapter Registry and execution receipts

This slice is implemented and accepted at the contract, Plugin, runtime bridge,
and local Xpert UI layers. The browser walkthrough and its runtime identifiers
are recorded in [`p1-a-002-local-acceptance.md`](./p1-a-002-local-acceptance.md).

- Core descriptor and receipt schemas
- Plugin-owned registry declarations
- Keyed receipt persistence and evidence resolution
- Workbench inspection surface
- Duplicate-key and digest-conflict tests

### P1-B evidence index and event Outbox

The contract and local reference implementation are now available. The runtime
reference is process-local and exists for contract tests and local development.
It does not replace an App-owned repository.

- `packages/erp-core/src/evidence/evidence-index.ts`
- `packages/erp-core/src/events/outbox.ts`
- `packages/erp-xpert-runtime/src/evidence-index.ts`
- `packages/erp-xpert-runtime/src/outbox.ts`
- `manufacturing/procurement-quote-comparison/src/lib/procurement-evidence-index.ts`
- Permission filtering, retry, and dead-letter contract tests
- Workbench evidence and event-chain links are implemented by P1-B-003

The P1-B acceptance boundary is recorded in the package and runtime test
reports. No business fact is changed by indexing or Outbox inspection.

P1-B-003 now adds `ErpPipelineReceiptLinks`. A receipt exposes stable,
read-only evidence and Project Pipeline event pointers, including the resolver,
object key, version, digest, event type, correlation ID, and causation ID. The
Procurement runtime returns the versioned link envelope beside the latest
receipt, and the Workbench panel renders separate evidence-link and event-chain
groups. The resolver remains owned by the App or host runtime. It does not
turn a link into a download permission or a business mutation.

The local evidence matrix is recorded in
[`p1-b-003-local-acceptance.md`](./p1-b-003-local-acceptance.md).

### Purchase Request and RFQ foundation

The first Purchase & Procurement contracts are now available in the Procurement
plugin:

- `purchase-request.ts` defines the scoped request envelope, line items,
  revision, evidence, and lifecycle transitions.
- `purchase-rfq.ts` defines requester, buyer, approver, and reviewer roles,
  Assistant mappings, human approval stages, and the handoff into Quote
  Comparison.
- [`purchase-request-rfq.md`](./purchase-request-rfq.md) records the contract
  and SOP boundary.

These contracts do not create purchase orders, send RFQs, or approve a request
automatically. The approval stage requires decision evidence, and the handoff
only declares the next SOP.

### P1-C human confirmation bridge

P1-C-001 now provides a pure `bridgeErpApprovalToControlledCommand` contract.
It accepts only an `execute` Agent action, an approved human decision, a
matching target and revision, current revision equality, and non-empty
approval evidence. It emits a revision-bound command envelope with the
approval evidence preserved exactly. It has no side effects and does not
execute Finance posting.

The local rejection matrix is recorded in
[`p1-c-001-local-acceptance.md`](./p1-c-001-local-acceptance.md).

P1-C-002 now declares `finance.post@1` as a Finance-owned controlled
operation. The adapter accepts the Core command envelope only with a matching
ledger target and revision, scoped organization, confirmation ID, and
approval evidence, then delegates to Finance's existing `runCommand` for role
authorization, CAS, idempotency, and mutation. It does not expose a direct
Agent posting tool. The local evidence is recorded in
[`p1-c-002-local-acceptance.md`](./p1-c-002-local-acceptance.md).

### Purchase & Procurement sourcing capability

P1-PUR-003 now turns the existing Quote Comparison projection into a scoped,
read-only sourcing review result. A case is `ready_for_review` only when it is
in review and has supplier quotes, source documents, and source evidence. The
recommendation is optional for review readiness. Missing inputs produce a
stable blocker matrix. Completed cases and cross-project references are
rejected from a new sourcing review.

The contract does not award a supplier, create a purchase order, send an RFQ,
or approve a request. Its behavior matrix is recorded in
[`p1-pur-003-local-acceptance.md`](./p1-pur-003-local-acceptance.md).

P1-PUR-004 now defines a supplier award as a revision-bound, controlled
recommendation. It requires the selected quote to be part of a ready review,
keeps project scope and source evidence, and supports approve, reject, request
changes, and return decisions with decision evidence. An approval only points
to a separate Purchase Order control boundary. It never awards a supplier or
creates a Purchase Order. The behavior matrix is recorded in
[`p1-pur-004-local-acceptance.md`](./p1-pur-004-local-acceptance.md).

P1-PUR-005 now defines the current Purchase Order contract and lifecycle. A
Purchase Order draft can be created explicitly from an approved award, then
advance through approval, issue, receipt, and close with revision-bound
evidence. It does not persist, send, receive, invoice, or pay. The behavior
matrix is recorded in
[`p1-pur-005-local-acceptance.md`](./p1-pur-005-local-acceptance.md).

P1-PUR-006 now defines the Purchase receipt handoff to Inventory & Warehouse.
It reuses the platform SOP handoff envelope and carries an issued Purchase
Order, warehouse and location references, expected receipt lines, scope,
correlation, idempotency, and evidence. The handoff is a request only. It does
not create a warehouse receipt, increase stock, or mutate the Purchase Order.
The failure matrix and fixture are recorded in
[`p1-pur-006-local-acceptance.md`](./p1-pur-006-local-acceptance.md).

P1-PUR-007 now defines the Purchase invoice handoff to Finance. It validates an
issued or received Purchase Order against invoice lines, currency, subtotal,
tax, total, and a Finance accounting period, then emits a revision-bound
Finance invoice preview input. It remains separate from the existing Finance
posting-preview handoff and never creates a Finance document, posts to the
General Ledger, approves an invoice, or pays a supplier. The behavior matrix
and shared cross-App fixture are recorded in
[`p1-pur-007-local-acceptance.md`](./p1-pur-007-local-acceptance.md).

### P1-D recovery and operational acceptance

- P1-D-001 now standardizes inspection of unknown and cancelled outcomes,
  explicit return requests, and stale-revision handling through a pure
  recovery planner.
- Recovery plans require inspection before replay, preserve historical rounds,
  and retain the original idempotency key for a permitted deterministic retry.
- The runtime facade remains a reference planner. It is not a scheduler or
  production persistence layer. The local evidence is recorded in
  [`p1-d-001-local-acceptance.md`](./p1-d-001-local-acceptance.md).
- P1-D-002 now provides a reusable operational acceptance report for
  configure, start, approve, reject, retry, cancel, and next-round paths. It
  records round, generation, attempt, and stable blockers without becoming a
  scheduler. The local evidence is recorded in
  [`p1-d-002-local-acceptance.md`](./p1-d-002-local-acceptance.md).
- Integrate the operational report with host-level configure, start, approve,
  reject, retry, cancel, and next-round checks.
- Add runtime dashboards only after the underlying receipts and evidence are
  queryable.

## Local UI acceptance

The acceptance target is the running local Xpert instance, not only TypeScript
or fixture tests.

1. Build `@xpert-ai/erp-core` and the Procurement plugin.
2. Deploy the Procurement plugin to the local Xpert instance and restart the
   API when the descriptor reports `pending_restart`.
3. Open the Procurement Quote Comparison Workbench.
4. Open a case that is bound to a Project and refresh the case detail.
5. Confirm the `ERP Runtime` panel shows the registered Procurement adapters.
6. Start the `procurement.quote_to_ledger@1` Project Pipeline from the case or
   Project view.
7. Run the read-only comparison node, then return to the case detail.
8. Confirm that the panel shows a succeeded receipt, the operation reference,
   idempotency key, run ID, and digest.
9. Select `查看项目流水线` and confirm that the platform Project Pipeline view
   shows the same run and the `receipt` output on the completed node.
10. Refresh the page and confirm that the same receipt remains visible. A
    repeated operation with the same idempotency key must not create a second
    conflicting receipt.

The acceptance is complete only when all of these layers are reported
separately:

- source contract tests
- Plugin typecheck and build
- packaged remote component freshness
- installed and loaded Plugin version
- visible Workbench registry panel
- real Project Pipeline receipt and navigation

## Verification commands

From the `industry-solutions` root:

```sh
corepack pnpm --filter @xpert-ai/erp-core verify
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison test
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/erp-tools-and-pipeline.spec.ts
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison build
corepack pnpm verify:erp-p0-p1
corepack pnpm verify:erp-p1-current
```

The commands validate the source and packaged artifact. They do not by
themselves prove that a local Xpert instance has loaded the new Plugin or that
the browser rendered the ERP Runtime panel.

The P1-A-001 local evidence is recorded in
[`p1-a-001-local-acceptance.md`](./p1-a-001-local-acceptance.md).

The P1-A-002 Procurement Workbench and Project Pipeline evidence is recorded in
[`p1-a-002-local-acceptance.md`](./p1-a-002-local-acceptance.md).

## Non-goals in P1-A

- No shared ERP database or cross-Plugin table reads
- No global scheduler or replacement for Project Pipeline
- No automatic supplier approval, posting, payment, or closing
- No automatic Finance mutation from an Agent tool
- No claim that a platform runtime status is business acceptance
