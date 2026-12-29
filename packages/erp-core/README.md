# `@xpert-ai/erp-core`

`@xpert-ai/erp-core` is the shared contract package for the Xpert Agentic ERP application cluster. It defines the business references, scopes, versions, approvals, Agent actions, evidence, events, SOP handoffs, and adapter contracts used by ERP Apps and Plugins with long-term compatibility.

The current version is the `0.1.0` contract preview. This package contains only Zod schemas, TypeScript types, version constants, pure functions, and stable error codes. It does not register an Xpert Plugin, own business tables, or access data from other Plugins directly.

The design RFC is available at [`docs/agentic-erp/p0/erp-core-rfc.md`](../../docs/agentic-erp/p0/erp-core-rfc.md).

## Design goals

- Connect Finance, Procurement, CRM, Manufacturing, and other ERP modules through shared references.
- Make every reference carry explicit tenant, organization, workspace, and project scope.
- Use revisions and expected revisions to protect concurrency consistency in cross-module collaboration.
- Link approvals, human confirmations, Agent runs, evidence, and events as structured, auditable facts.
- Let business Plugins retain ownership of their entities, tables, status extensions, and business rules.
- Keep the contracts independently testable without a running Xpert host, accounts, or real business data.

## Technical architecture

```text
┌──────────────────────────────────────────────────────────────┐
│ Xpert Cloud                                                  │
│ Project Pipeline · Tool Runtime · View Host · Execution Log   │
└───────────────────────────────┬──────────────────────────────┘
                                │ Scheduling and runtime context
             ┌──────────────────┴──────────────────┐
             │                                     │
┌────────────▼────────────┐          ┌────────────▼────────────┐
│ Finance General Ledger  │          │ Procurement Quote        │
│ Domain facts, database, │          │ Comparison                │
│ tools, Finance adapter  │          │ Domain facts, database,   │
└────────────┬────────────┘          │ tools, Procurement adapter│
             │                       └────────────┬────────────┘
             │                                    │
             └──────────────────┬─────────────────┘
                                │ Shared business contracts
┌───────────────────────────────▼──────────────────────────────┐
│ @xpert-ai/erp-core · Xpert Agentic ERP contracts              │
│ IDs · Scope · References · Documents · Approvals              │
│ Agent Actions · Evidence · Events · SOP Handoff              │
│ Adapter Contracts · Posting Preview · Error Codes             │
└──────────────────────────────────────────────────────────────┘
```

### Layered structure

| Layer | Directory | Responsibility |
|---|---|---|
| Foundational value objects | `ids.ts`, `scope.ts`, `actor.ts`, `money.ts`, `quantity.ts` | Formats and boundaries for IDs, scope, actors, money, and quantities |
| Business references | `refs/` | A common representation for cross-Plugin entity, party, item, and location references |
| Document semantics | `document/` | Document lifecycle, document relationships, and versioned document references |
| Human-Agent collaboration | `approval/`, `actions/` | Approval decisions, human confirmations, Agent action intents, and action results |
| Audit evidence | `evidence/`, `events/` | Evidence references, permission-aware index contracts, integrity metadata, event envelopes, and Outbox state |
| Module collaboration | `collaboration/` | SOP handoffs between roles |
| Domain adapters | `adapters/` | Minimal contracts for read-only projections and Finance posting previews |
| Failure semantics | `errors/` | Stable error codes that the platform and Agents can handle |

### Dependency direction

```text
Domain Plugins ───────┐
Project Pipeline ─────┼──> erp-core
Tool / View Host ─────┘

erp-core ──> zod
erp-core ──X──> NestJS, TypeORM, Xpert Plugin SDK, HTTP, concrete domain Plugins
```

`erp-core` depends only on `zod`. Finance and Procurement depend on `erp-core`, while the Xpert runtime bridge in `packages/erp-xpert-runtime` depends on both `erp-core` and the Xpert Plugin SDK. Core does not depend on a concrete Xpert runtime or on Finance and Procurement. This keeps the Xpert ERP contracts stable while avoiding circular dependencies and preventing one module's database models from spreading across the ERP.

## Core contracts

### Scope and references

Every cross-module object carries at least `tenantId` and `organizationId`, and may also carry `workspaceId` and `projectId`.

```ts
type ErpEntityRef = {
  plugin: string
  kind: string
  id: string
  revision?: number
  displayNumber?: string
  scope: ErpScope
}
```

`plugin` uses a stable artifact namespace such as `finance` and `procurement`. `kind` expresses the domain object type. `displayNumber` is for display only and cannot serve as a cross-Plugin primary key.

### Document lifecycle

Core provides common lifecycle semantics.

```text
draft → submitted → in_review → approved → posted → completed
  │          │             │          │         │
  └──────────┴─────────────┴──────────┴─────────┴──> cancelled / reversed
```

Domain Plugins may retain their own `domainStatus`. Cross-Plugin actions depend only on the Core lifecycle state and the capabilities declared by the adapter.

### Approvals and human confirmation

`ErpApprovalDecision` records the target object, stage, decision maker, expected revision, evidence, and timestamp. `ErpConfirmation` separates confirmation into `none`, `human_required`, and `human_confirmed` states.

An Agent `execute` action must carry a confirmation state. A human confirmation must also include the confirmation source, confirmation ID, confirmer, and confirmation time. Model-generated text alone cannot turn an action into a confirmed action.

### Evidence and events

Evidence stores a source reference, evidence type, content hash, source version, and an optional summary. Original files and sensitive business content remain owned by the domain Plugin or the platform file service.

The event envelope consistently carries an event ID, event type, event version, scope, actor, aggregate object, `correlationId`, `causationId`, payload, and evidence. The current standard event types include:

- `erp.document.submitted`
- `erp.document.approved`
- `erp.document.posted`
- `erp.approval.decided`
- `erp.action.requested`
- `erp.action.completed`

P1 adds two contracts without moving persistence into Core. `ErpEvidenceIndex`
describes how an App exposes searchable evidence pointers and applies its own
actor-aware access policy. `ErpOutboxRecord` describes event publication state,
attempts, retryable failures, and dead-letter inspection. The Xpert runtime
package contains process-local reference implementations for tests and local
development. Production Apps must provide their own repository and business
authorization.

### SOP handoffs

`ErpSopHandoff` represents a business handoff between modules. It carries the source module, target module, source role, target role, SOP, step, source reference, target reference, revision, evidence, and correlation ID.

The platform Project Pipeline is responsible for scheduling, human waits, retries, cancellation, and execution history. Domain Plugins are responsible for business authorization, state transitions, revision checks, and completion facts.

### Adapter Registry

`ErpAdapterDescriptor` is a stable declaration for one runtime adapter. It
records the owner Plugin, adapter kind, contract version, supported capabilities,
scope, and whether the adapter is read-only. `InMemoryErpAdapterRegistry` is the
deterministic reference implementation used by Plugins and tests. Registering
the same descriptor twice is idempotent. Registering the same reference with a
different descriptor raises `adapter_conflict`.

The registry contains descriptors only. Executable providers, credentials,
database connections, and scheduling remain outside Core.

`@xpert-ai/erp-xpert-runtime` bridges these descriptors to Xpert's
`ProjectPipelineRuntimeAdapterRegistry`. It delegates actor-scoped runtime
resolution to the Plugin SDK and does not create a second execution registry.

### Project Pipeline execution receipts

`ErpPipelineExecutionReceipt` is business-owned evidence for an accepted
operation. It binds the adapter and operation reference to the exact Pipeline
instance, run, round, node instance, generation, attempt, subject, idempotency
key, output evidence, and observed outcome. `pending` and `unknown` receipts do
not imply business completion. A Plugin must inspect an uncertain operation
before replaying it.

The platform `ProjectPipelineOperationReceipt` remains the scheduler's runtime
receipt. Core's receipt is the domain acceptance fact that a Plugin persists and
exposes through an evidence resolver.

P1-B-003 adds `ErpPipelineReceiptLinks`. This is a versioned, read-only
envelope that relates a business receipt to its receipt evidence, output
evidence, Project Pipeline run, and operation events. Each link carries a
resolver reference, object key, version, and digest or event correlation
metadata. Core creates pointers only. The producing App or host runtime owns
resolution, authorization, and any underlying storage.

P1-C-001 adds `ErpControlledCommand` and
`bridgeErpApprovalToControlledCommand`. The bridge is pure and revision-bound.
It accepts an executable Agent action only after a matching approved human
decision, human confirmation, current revision, and approval evidence have
been validated. It preserves the approved evidence in the command envelope and
does not execute a domain operation.

## Implementation principles

### Schema-first validation

Each contract starts with a Zod schema, and TypeScript types are derived through `z.infer`. The same definition is therefore used for compile-time checks, runtime input validation, Tool parameter validation, MCP output validation, and test fixture validation.

Schemas use strict objects by default. Unknown fields, invalid formats, and missing required fields are rejected at the boundary.

### Scope validation

`isErpScopeWithin` checks scope containment, while `assertErpScopeWithin` throws a machine-readable `scope_mismatch` error. A business Plugin must perform this check before reading an external reference.

### Optimistic concurrency control

`assertErpRevision(expectedRevision, actualRevision)` checks the reference revision against the current revision of the domain object. A mismatch returns `revision_conflict`, and the caller must re-read before deciding whether to retry.

### Lifecycle state machine

`canTransitionErpLifecycle` and `transitionErpLifecycle` allow only the state transitions declared in the RFC. An illegal transition returns `invalid_transition`. A business Plugin may add stricter domain rules on top of this behavior.

### Pure functions and platform-free state

Core validation, parsing, state transitions, and money-structure checks are pure functions. They do not read a database, send HTTP requests, call a model, or depend on global singletons. They can therefore be reused in unit tests and edge runtimes.

## Cross-module collaboration example

The first Procurement-to-Finance collaboration path is as follows.

```text
Procurement case
  ↓ Procurement adapter
Read-only procurement quote comparison projection
  ↓ human approval
ErpApprovalDecision
  ↓ ErpSopHandoff
Finance ledger reference
  ↓ Finance adapter
ErpPostingPreview
  ↓ Subsequent human confirmation
Controlled posting command
```

The current P0 boundary ends at `ErpPostingPreview`. Finance generates only a reviewable debit-and-credit preview, while Procurement generates only an approved Finance handoff. Actual posting, payment, and automatic closing require an explicitly controlled command in a later version.

## Current Plugin integrations

### Finance General Ledger

Finance exports references through `toErpLedgerRef`, `toErpAccountingPeriodRef`, and `toErpVoucherRef`, and provides:

- `finance_erp_read_reference`
- `finance_erp_build_posting_preview`

Both tools retain read-only semantics. The Finance adapter checks scope, Plugin ownership, reference format, and revision, then returns a projection detached from internal entities.

### Procurement Quote Comparison

Procurement uses Core references for quote comparison cases, supplier quotes, recommendations, and source evidence, and provides:

- `procurement_erp_read_projection`
- `procurement_erp_prepare_finance_handoff`

The Project Pipeline `procurement.quote_to_ledger@1` passes through three business stages: quote comparison review, procurement approval, and Finance handoff. The approval decision must match the current case revision.

## Directory structure

```text
packages/erp-core/
├── src/
│   ├── ids.ts                 # IDs, revisions, timestamps, schema versions
│   ├── scope.ts               # Scope containment
│   ├── actor.ts               # Human and Agent actors
│   ├── money.ts               # String amounts and currencies
│   ├── quantity.ts            # String quantities and units
│   ├── refs/                  # Cross-Plugin entity references
│   ├── document/              # Lifecycle, document relationships, and references
│   ├── approval/              # Approval decisions and human confirmations
│   ├── actions/               # Agent action intents and results
│   ├── evidence/              # Evidence references, index contract, integrity
│   ├── events/                # Event envelopes, event types, and Outbox contract
│   ├── collaboration/         # SOP handoffs
│   ├── adapters/              # Adapters and posting previews
│   └── errors/                # Stable error codes
├── test/
│   ├── ids-and-scope.spec.ts
│   ├── document.spec.ts
│   ├── approval-actions.spec.ts
│   ├── evidence-events.spec.ts
│   ├── collaboration.spec.ts
│   ├── cross-plugin.spec.ts
│   └── adapters.spec.ts
└── package.json
```

## Versioning and compatibility strategy

- The package uses SemVer. During the `0.x` phase, every breaking change must include an RFC and migration notes.
- Each contract family has its own schema version, such as `erp.document.v1` and `erp.event.v1`.
- New fields should use optional fields or default values whenever possible.
- Deletions and renames require an adapter window.
- `plugin`, `kind`, `id`, and schema versions must remain parseable.
- Revision conflicts must use stable error codes instead of natural-language error text.

## Evolution roadmap

### P0 design and contract phase

The current phase is complete:

- Scope, ID, document lifecycle, and revision contracts
- Approval, human confirmation, Agent action, and action result contracts
- Evidence, event, and SOP handoff contracts
- Read-only adapter and Finance posting preview contracts
- Cross-Plugin fixtures from Procurement to Finance
- Read-only Tool registration for Finance and Procurement
- Project Pipeline contract integration
- Contract tests, type checking, build, and archive verification

The P0 boundary remains read-only projections, approval facts, and handoff previews. Core does not own a database, scheduler, or global event store.

### P1 controlled runtime collaboration

The first P1 slice is now implemented:

- Versioned adapter descriptors and an idempotent Adapter Registry
- Business-owned Project Pipeline execution receipts
- Keyed idempotency and digest conflict detection
- Procurement receipt persistence and evidence resolution
- Procurement Workbench registry and receipt inspection

The remaining P1 work includes:

1. Workbench evidence and event-chain links beside the receipt
2. An event Outbox persistence adapter and correlation-chain queries
3. A unified runtime bridge between human confirmation and domain commands
4. Production host wiring for controlled Finance `post`
5. Project Pipeline operational acceptance and host-level recovery execution

The current package also exports a side-effect-free recovery planner and an
operational acceptance report contract. They preserve round, generation,
attempt, revision, and idempotency evidence without becoming a scheduler or
business persistence layer.

P1 still requires domain Plugins to own business facts, while the platform owns scheduling and execution boundaries.

The P1 foundation slice also includes the executable Procurement-to-Finance
acceptance fixture, the Purchase Request contract and lifecycle, and the
Purchase RFQ role, Assistant, and SOP configuration.

### P2 ERP-scale collaboration

Planned work includes:

1. Expanded cross-module master-data references for Party, Item, Location, Project, and other entities
2. Standard event subscriptions across Procurement, Inventory, Orders, Manufacturing, and Finance
3. A general model for multi-round approvals, additional evidence, and reopening flows
4. Cross-module reconciliation, variance, and audit queries
5. A schema compatibility matrix and automated migration checks
6. Adapter test tools and fixture toolkits for community Plugin authors

## Development and verification

Run these commands from the `industry-solutions` root:

```sh
corepack pnpm --filter @xpert-ai/erp-core typecheck
corepack pnpm --filter @xpert-ai/erp-core test
corepack pnpm --filter @xpert-ai/erp-core build
corepack pnpm --filter @xpert-ai/erp-core verify:dist
```

The first ERP integrations can be verified with:

```sh
corepack pnpm verify:erp-contracts
```

Tests use fictional tenants, organizations, ledgers, procurement cases, and references. When adding a cross-Plugin adapter, also add tests for positive projections, scope rejection, revision conflicts, approval evidence, and read-only side effects.

## P0 non-goals

P0 does not provide any of the following:

- A generic ERP database, ORM, or Repository
- NestJS Modules, Controllers, or global migrations
- A global permission matrix or role configuration center
- An event Outbox, exactly-once delivery, or a cross-service message queue
- Automatic payments, payroll, closing, or inventory adjustments
- Cross-Plugin reads through shared database tables

All examples and tests use fictional identifiers and data.
