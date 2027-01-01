# Agentic ERP community task catalog

This is the contributor-facing index for the P0 and P1 roadmap. Every task is
designed to become one GitHub Issue and one reviewable PR. Use the Issue forms
and the claim process in [`CONTRIBUTING.md`](../../CONTRIBUTING.md). Use the
[`review packet template`](./review-packet-template.md) when a task needs a
visual or runtime artifact.

Create a task with the [Contributor slice form](https://github.com/xpertai-enterprise/industry-solutions/issues/new?template=feature-slice.yml),
the [RFC form](https://github.com/xpertai-enterprise/industry-solutions/issues/new?template=rfc.yml),
or the [Domain scenario form](https://github.com/xpertai-enterprise/industry-solutions/issues/new?template=domain-scenario.yml).
For an existing task, open its Issue and comment `/claim`.

## Status legend

- **Ready** means a contributor can claim the task after reading the linked
  context.
- **Baseline** means the first implementation exists. The task is open for
  hardening, independent verification, UI acceptance, or documentation.
- **Accepted** means the official prerequisite gate passed. Follow-up
  hardening or independent verification can still use a new focused Issue.
- **Planned** means the boundary is described and needs an implementation owner.
- **Current** marks the community workflow being implemented in this slice.

## Project board fields

Use the [Agentic ERP Community Project](https://github.com/orgs/xpertai-enterprise/projects/1) as the live task board. `Phase` records the roadmap boundary, while `Priority` records the current contribution order.

| Priority | Current mapping | Meaning |
| --- | --- | --- |
| `Now` | `P0` | Foundation contracts, boundaries, and required verification |
| `Next` | `P1` | Runtime operating loops and Purchase & Procurement slices |
| `Later` | `Community` | Community workflow follow-up and future refinement |

The board also provides `App`, `Workstream`, `Difficulty`, and `Acceptance level` fields so a contributor can narrow a task before claiming it.

## P0 contract and community tasks

The detailed P0 briefs remain in [`docs/agentic-erp/p0/issues.md`](../agentic-erp/p0/issues.md).

| ID | Status | Task | Labels | First deliverable | Depends on |
| --- | --- | --- | --- | --- | --- |
| P0-001 | Accepted | Review the plugin inventory and freeze ownership | `phase:P0`, `type:docs`, `needs:domain-review` | Corrected owner and data-boundary table | — |
| P0-002 | Accepted | Harden scope and stable ID contracts | `phase:P0`, `app:erp-core`, `type:contract` | Additional boundary tests and examples | P0-001 |
| P0-003 | Accepted | Extend document lifecycle and relation fixtures | `phase:P0`, `app:erp-core`, `type:contract` | State matrix and fixture coverage | P0-002 |
| P0-004 | Accepted | Review approval, human confirmation, and Agent action rules | `phase:P0`, `app:erp-core`, `type:rfc`, `needs:domain-review` | RFC review plus rejected-action cases | P0-002, P0-003 |
| P0-005 | Accepted | Add evidence and event envelope abuse cases | `phase:P0`, `app:erp-core`, `type:test` | Permission and integrity fixture tests | P0-002, P0-004 |
| P0-006 | Accepted | Improve package exports, examples, and pack verification | `phase:P0`, `app:erp-core`, `type:contract` | Minimal consumer example and clean pack report | P0-002–P0-005 |
| P0-007 | Baseline | Independently verify the Finance read-only adapter | `phase:P0`, `app:finance`, `type:test`, `needs:domain-review` | Finance adapter report with failure matrix | P0-006 |
| P0-008 | Baseline | Independently verify the Procurement read-only adapter | `phase:P0`, `app:purchase`, `type:test`, `needs:domain-review` | Procurement adapter report with revision cases | P0-006 |
| P0-009 | Accepted | Expand the cross-App fixture and contract verification | `phase:P0`, `type:test`, `needs:runtime-review` | `verify:erp-contracts` report and fixture additions | P0-007, P0-008 |
| P0-010 | Accepted | Document the fictional procurement-to-ledger acceptance chain | `phase:P0`, `type:scenario`, `type:docs` | Reproducible scenario and expected evidence | P0-009 |
| P0-011 | Accepted | Define App metadata, licensing, and release checks | `phase:P0`, `type:docs`, `type:test` | Metadata checklist or validation script | P0-001 |
| COMMUNITY-001 | Current | Establish Issue forms, labels, claim flow, PR template, and review artifacts | `type:docs`, `help wanted` | This contribution workflow and task catalog | P0-001, P0-006 |

## P1 runtime and operating-loop tasks

The P1 implementation context is in [`docs/agentic-erp/p1/README.md`](../agentic-erp/p1/README.md).

| ID | Status | Task | Labels | First deliverable | Depends on |
| --- | --- | --- | --- | --- | --- |
| P1-A-001 | Accepted | Independently verify Adapter Registry and receipt idempotency | `phase:P1`, `type:runtime`, `type:test` | Registry and receipt behavior matrix | P0-009 |
| P1-A-002 | Accepted | Capture Procurement Workbench runtime evidence | `phase:P1`, `app:purchase`, `type:workbench`, `needs:ui-acceptance` | Screenshots and Project Pipeline receipt | P1-A-001 |
| P1-B-001 | Baseline | Add a permission-aware ERP evidence index | `phase:P1`, `app:erp-core`, `type:runtime` | Evidence lookup contract and App-owned implementation | P1-A-001 |
| P1-B-002 | Baseline | Add the ERP event Outbox and correlation chain | `phase:P1`, `app:erp-core`, `type:runtime`, `needs:runtime-review` | Outbox state contract and retry fixture | P1-B-001 |
| P1-B-003 | Baseline | Show evidence and event links beside the receipt | `phase:P1`, `type:workbench`, `needs:ui-acceptance` | Receipt-link contract, runtime status links, and Workbench panel evidence | P1-B-001, P1-B-002 |
| P1-C-001 | Baseline | Bridge exact human approval evidence into controlled commands | `phase:P1`, `type:runtime`, `needs:domain-review` | Confirmation bridge contract and rejection tests | P1-B-001 |
| P1-C-002 | Baseline | Add the Finance controlled `post` command | `phase:P1`, `app:finance`, `type:runtime`, `needs:domain-review` | Role and confirmation guarded command | P1-C-001 |
| P1-D-001 | Baseline | Define recovery for cancelled, returned, and stale receipts | `phase:P1`, `type:runtime`, `type:test` | Recovery state matrix and replay fixture | P1-B-002 |
| P1-D-002 | Baseline | Add operational acceptance for Project Pipeline outcomes | `phase:P1`, `type:test`, `needs:runtime-review` | Configure/start/approve/reject/retry/cancel report | P1-D-001 |

## Purchase & Procurement App tasks

`Procurement Quote Comparison` is the existing sourcing capability inside the
planned `Purchase & Procurement` App. These tasks build the surrounding App in
small slices. The consolidation plan for replacing the current plugin identity
is in [`purchase-procurement-app-migration-plan.md`](../agentic-erp/p1/purchase-procurement-app-migration-plan.md).

| ID | Status | Task | Labels | First deliverable | Depends on |
| --- | --- | --- | --- | --- | --- |
| P1-PUR-001 | Baseline | Define the Purchase Request contract and state machine | `phase:P1`, `app:purchase`, `type:contract` | Envelope, states, fixture, and contract tests | P0-006 |
| P1-PUR-002 | Baseline | Define RFQ roles, Assistant, and SOP stages | `phase:P1`, `app:purchase`, `type:scenario`, `type:docs` | Role matrix and approval/evidence checklist | P1-PUR-001 |
| P1-PUR-003 | Baseline | Verify Quote Comparison as the sourcing capability | `phase:P1`, `app:purchase`, `type:test`, `needs:domain-review` | Comparison behavior matrix and review pack | P1-A-001 |
| P1-PUR-004 | Baseline | Define supplier award as a controlled recommendation | `phase:P1`, `app:purchase`, `type:contract`, `needs:domain-review` | Award contract with revision and approval evidence | P1-PUR-003 |
| P1-PUR-005 | Baseline | Define the Purchase Order current schema and lifecycle | `phase:P1`, `app:purchase`, `type:domain` | Entity, state rules, and domain tests | P1-PUR-004 |
| P1-PUR-006 | Baseline | Define receipt handoff to Inventory & Warehouse | `phase:P1`, `app:purchase`, `type:rfc`, `needs:runtime-review` | Handoff contract, failure matrix, and cross-App fixture | P1-PUR-005 |
| P1-PUR-007 | Baseline | Define invoice handoff to Finance | `phase:P1`, `app:purchase`, `app:finance`, `type:rfc` | Invoice handoff, Finance preview fixture, and failure matrix | P1-PUR-005 |
| P1-PUR-008 | Planned | Build the Purchase Workbench first slice | `phase:P1`, `app:purchase`, `type:workbench`, `needs:ui-acceptance` | Request/RFQ list, detail, empty, error, and evidence states | P1-PUR-001, P1-PUR-002 |
| P1-PUR-009 | Planned | Build the Procure-to-Pay cross-App fixture | `phase:P1`, `type:test`, `needs:runtime-review` | Fictional request-to-ledger trace with receipt links | P1-PUR-006, P1-PUR-007 |

## Good first contributions

The following tasks are suitable for a first PR:

- P0-010 fictional acceptance scenario
- P0-011 metadata and licensing checklist
- P1-PUR-002 RFQ role and SOP matrix
- P1-A-002 runtime screenshots and walkthrough, documented in [`p1-a-002-local-acceptance.md`](../agentic-erp/p1/p1-a-002-local-acceptance.md)
- a translation or terminology improvement linked to an existing App
- a focused fixture that turns a documented failure branch into a test

Every contribution should leave behind a reusable artifact such as a fixture,
state matrix, screenshot walkthrough, test report, or contract example.
