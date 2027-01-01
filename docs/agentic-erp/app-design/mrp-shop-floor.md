# MRP & Shop Floor App design

**Review status:** Draft for design review. This document records the planned
boundary and delivery order. It does not authorize implementation or create a
standalone APS App.

## 1. App identity and product promise

| Field | Proposal |
| --- | --- |
| Display name | MRP & Shop Floor / 计划与车间 |
| App key / namespace | `mrp-shop-floor` / `mrp_shop_floor` |
| Primary color | `#7C3AED` |
| Icon | [`mrp-shop-floor.svg`](../assets/icons/mrp-shop-floor.svg) |
| Target phase | P2 manufacturing and delivery |
| Primary Workbench | MRP & Shop Floor Workbench |
| Domain owner | Production Planner / Shop Floor Supervisor |
| Initial Project types | `mrp-run`, `production-order`, `schedule-review`, `shop-floor-exception` |
| Initial SOP | `mrp.production_cycle@1` |

**Product promise** — turn demand and released engineering data into material
plans, production orders, finite-capacity schedules, and traceable shop-floor
execution facts. APS is a core planning submodule and Planner Workbench inside
this App. It is not a separate top-level App in the ERP catalogue.

The business chain is:

```text
Sales order / forecast
  -> MRP demand and material plan
  -> production order and operations
  -> finite-capacity APS schedule
  -> shop-floor execution
  -> reporting, quality, exceptions, and actual-capacity feedback
```

## 2. Functional boundary

### In scope

- Demand lines from sales orders, forecasts, projects, safety stock policy, and
  approved manual demand.
- MRP netting and explosion against released BOMs, inventory availability,
  open supply, reservations, lead times, lot rules, and make-or-buy policy.
- Planned orders, production orders, order revisions, operation sequences,
  route versions, work-center assignment, and release controls.
- APS finite-capacity scheduling with operation precedence, material readiness,
  resource calendars, setup time, changeover rules, due dates, priorities, and
  frozen windows.
- Planner interaction through a schedule board, Gantt view, constraint review,
  manual locks, scenario comparison, and controlled publish or rollback.
- Shop-floor dispatch, operation start and completion, quantity reporting,
  scrap, rework, labor or machine time, material issue and return requests,
  downtime, and execution evidence.
- Production exceptions, late-order impact, material shortage impact,
  resource unavailability, schedule deviation, and a local reschedule proposal.
- Read-only projections for inventory, purchasing, quality, maintenance,
  factory operations, finance, sales, and external MES connectors.

### Explicit non-goals

- Product identity, units, warehouse balances, batch or serial master data.
  Product Catalog, Master Data, and Inventory & Warehouse own those facts.
- BOM engineering ownership, drawing revision, engineering change approval, or
  route authoring. BOM Lifecycle owns the released engineering revision.
- Purchase orders, supplier commitments, receiving, or invoice matching.
  Purchase & Procurement and Inventory & Warehouse own those transactions.
- Quality plans, inspection results, nonconformance, CAPA, or release decisions.
  Quality Management owns quality facts and gates.
- Maintenance work orders or asset maintenance history. Smart Maintenance owns
  maintenance facts. APS consumes approved availability windows.
- Factory incident recovery ownership. Factory Operations owns incident
  investigation and recovery plans. This App consumes a capacity constraint and
  returns schedule impact evidence.
- Financial posting, standard-cost policy, or production accounting. Finance
  consumes approved completion and cost-allocation facts.
- Device telemetry, machine control, or a complete MES. MES & IoT Connectors
  owns external integration and signal normalization.

## 3. APS submodule structure

APS is the constrained scheduling capability within MRP & Shop Floor. The
submodule has four layers and shares the App's authorization, evidence, and
revision rules.

### 3.1 Planning data layer

| Object | Purpose |
| --- | --- |
| `DemandLine` | Demand source, quantity, due date, priority, and scope |
| `ProductionOrder` | Planned or released make order and its revision |
| `Operation` | Ordered work step with duration, predecessor, and required capability |
| `RouteVersion` | Approved operation sequence and effective revision |
| `WorkCenter` | Capacity group and scheduling capability |
| `Resource` | Machine, labor group, tool, or other finite resource |
| `ResourceCalendar` | Working time, downtime, maintenance, and exception windows |
| `MaterialAvailability` | Required, available, reserved, and projected quantity by date |
| `SetupMatrix` | Changeover duration and compatibility between product families |

### 3.2 Schedule calculation layer

The first planner must explain every placement and violation. The calculation
contract covers operation precedence, resource assignment, material readiness,
calendar capacity, setup and changeover, due date, order priority, and schedule
stability. A schedule result records the constraints considered, assumptions,
unresolved violations, and the objective values used for comparison.

The initial solver can use a deterministic heuristic. It must expose the same
typed result envelope that a later optimizer or external APS engine would use.
Replacing the calculation engine must not change App ownership, approvals,
revisions, or handoff semantics.

### 3.3 Planner interaction layer

- Schedule board and Gantt view by order, operation, work center, and resource.
- Drag or move an operation with a validation preview before mutation.
- Assign or change a resource, split a quantity, change a priority, or propose
  an alternate route where the released route permits it.
- Freeze a time window and lock an operation or order with a reason and owner.
- Compare scenarios by lateness, utilization, material violations, changeovers,
  and stability against the published schedule.
- Show the affected orders and downstream handoffs before a schedule is
  published.

### 3.4 Plan governance layer

The governance model keeps calculation, human decisions, and publication
separate.

| Record | Responsibility |
| --- | --- |
| `ScheduleRun` | Inputs, engine version, constraints, objective, and result |
| `ScheduleRevision` | Immutable candidate schedule and parent revision |
| `Scenario` | Named what-if inputs and comparison set |
| `FreezeWindow` | Time range that requires explicit override |
| `ManualLock` | Planner lock, reason, owner, and expiry |
| `PlanApproval` | Human decision over an exact revision and evidence |
| `PlanPublish` | Idempotent publication receipt and consumer acknowledgements |
| `PlanRollback` | Reversal to a prior accepted revision with reason |
| `ScheduleAudit` | Constraint changes, overrides, decisions, and handoff history |

An Agent may calculate, explain, compare, and prepare a schedule. Publishing,
overriding a frozen window, releasing production orders, and rolling back a
published plan require a human decision with an exact revision and evidence.

## 4. Roles, Assistants, and Project types

| Human role | Assistant | Visible scope | Allowed preparation | Human-only decisions |
| --- | --- | --- | --- | --- |
| Production Planner | MRP Planning Assistant | Authorized plant, warehouse, and product scope | Run MRP, explain shortages, prepare planned orders, compare dates | Approve the plan and release planned orders |
| APS Planner | APS Scheduling Assistant | Authorized resources and schedule horizon | Calculate schedules, explain constraints, prepare scenarios, identify impact | Lock, override, publish, or roll back a schedule |
| Shop Floor Supervisor | Shop Floor Assistant | Assigned work centers and shifts | Dispatch work, review deviations, prepare reassignment or rework drafts | Confirm dispatch exceptions and close production exceptions |
| Operator | Operator Assistant | Assigned operations and permitted reporting fields | Retrieve instructions, report quantities and time, attach evidence | Confirm an operation report or correction where policy requires |
| Manufacturing Controller | Production Control Assistant | Plant-wide production and exception facts | Reconcile plan versus actual, prepare escalation and reschedule proposal | Approve cross-order priority changes and exception closure |

Initial Project types carry a `projectId` as project context and do not make a
project workbench the primary business entry.

| Project type | Purpose | Typical owner |
| --- | --- | --- |
| `mrp-run` | Demand snapshot, netting result, shortage review, and planned orders | Production Planner |
| `production-order` | One production order from release through completion | Production Controller |
| `schedule-review` | Candidate schedule, constraints, approvals, and publication | APS Planner |
| `shop-floor-exception` | Downtime, shortage, quality hold, or execution deviation | Shop Floor Supervisor |

## 5. SOP and controlled lifecycle

### `mrp.production_cycle@1`

| Stage | Service work | Evidence or gate | Outcomes |
| --- | --- | --- | --- |
| `demand-capture` | Accept approved demand and snapshot scope | Demand source and revision | `ready`, `returned` |
| `mrp-calculate` | Net and explode demand against released engineering and supply data | MRP run, inputs, and calculation report | `calculated`, `needs-review`, `failed` |
| `shortage-review` | Classify shortages and prepare purchase or production proposals | Material availability and impact evidence | `clear`, `purchase-needed`, `production-needed`, `blocked` |
| `order-prepare` | Prepare or revise planned and production orders | BOM, route, unit, and policy revisions | `ready`, `stale`, `returned` |
| `schedule-calculate` | Run APS candidates and compare constraints | Schedule run and violation report | `candidate-ready`, `infeasible`, `failed` |
| `schedule-approve` | Review exact schedule revision, locks, freezes, and impact | Planner decision and approval evidence | `approved`, `rework`, `rejected` |
| `publish-and-release` | Publish the schedule and release eligible orders | Publication receipt and consumer acknowledgements | `published`, `partial`, `returned` |
| `shop-floor-execute` | Dispatch, report, issue or return material, and record deviations | Operator evidence and actual quantities | `in-progress`, `completed`, `exception` |
| `actuals-and-follow-up` | Compare actuals with plan and prepare local reschedule | Variance, exception, and affected-order evidence | `closed`, `reschedule-proposed`, `escalated` |

The pipeline keeps read-only analysis separate from mutations. A stale BOM,
route, material, resource calendar, or inventory revision returns the case for
recalculation. Cancellation preserves the schedule and evidence history while
preventing further publication.

## 6. Cross-App handoffs

| Source outcome | Target App or service | Purpose | Required acceptance |
| --- | --- | --- | --- |
| `demand-ready` | Sales / Projects | Provide approved demand lines | Source order or forecast revision, scope, and evidence |
| `material-shortage` | Purchase & Procurement | Prepare an external supply request | Item, unit, quantity, due date, demand reference, and shortage evidence |
| `material-reservation-needed` | Inventory & Warehouse | Reserve or confirm material availability | Item revision, warehouse scope, quantity, and accepted reservation receipt |
| `engineering-revision-required` | BOM Lifecycle | Request a released BOM or route revision | Affected product, change reference, and required effective date |
| `quality-gate-needed` | Quality Management | Create inspection or hold handoff | Production order, operation, quantity, batch or serial scope, and evidence |
| `resource-unavailable` | Smart Maintenance | Consume or request an approved maintenance window | Resource identity, unavailable interval, and maintenance reference |
| `factory-exception` | Factory Operations | Escalate an incident and receive recovery constraints | Incident scope, affected resources, time window, and correlation ID |
| `schedule-published` | Inventory, Purchase, Quality, Finance, and MES connectors | Notify consumers of the accepted plan | Schedule revision, publication receipt, and consumer acknowledgement |

Every receiving App validates authorization, scope, revision, required evidence,
and source outcome. A handoff can be returned for missing evidence, a stale
revision, or a policy conflict. No handoff writes another App's business facts
directly.

## 7. Workbench product structure

The MRP & Shop Floor Workbench uses the shared ERP Workbench interaction model
with manufacturing-specific queues and views.

```text
Overview | Demand and MRP | Production Orders | APS Planner | Shop Floor |
Exceptions | Evidence | Pipelines
```

The Overview shows demand due, shortage exposure, orders at risk, capacity
utilization, frozen horizon, open shop-floor exceptions, and the last accepted
publication. Demand and MRP owns the run and shortage queues. Production Orders
owns revisions and release. APS Planner owns candidate schedules, locks,
constraint explanations, approvals, and publication. Shop Floor owns dispatch,
operator reporting, and actual-versus-plan evidence.

Required states include loading, empty scope, unauthorized, stale revision,
infeasible schedule, material shortage, resource unavailable, pending approval,
published, returned, cancelled, and offline or delayed execution receipt.

## 8. Implementation priority

The delivery order favors a complete planning-to-execution loop before advanced
optimization. Each slice must include contracts, fixtures, permissions,
evidence, tests, and a runtime acceptance receipt.

| Priority | Scope | Exit condition |
| --- | --- | --- |
| P0 | Shared contracts and planning master-data projections | Stable IDs and revisions for demand, production, operation, resource, calendar, availability, schedule, approval, and handoff contracts pass contract tests |
| P1 | MRP, production orders, and minimum shop-floor loop | A released BOM produces a shortage result and production order, an operator reports completion, and actuals remain traceable |
| P2 | APS MVP | A deterministic finite-capacity schedule considers precedence, material readiness, calendars, setup, due dates, locks, and approval before publication |
| P3 | Human-in-the-loop APS | Scenario comparison, drag and move preview, freeze windows, manual locks, impact analysis, rollback, and local reschedule proposals are accepted |
| P4 | Ecosystem and scale | MES or IoT events, multi-plant planning, optimizer replacement, real-time feedback, advanced changeover optimization, and high-volume performance are verified |

## 9. First vertical acceptance scenario

The first scenario uses one plant, one warehouse, one finished product, one
multi-level BOM, one released route, two work centers, two production orders,
one material shortage, one unavailable equipment interval, and one urgent order
insertion.

```text
Demand
  -> MRP run
  -> shortage analysis
  -> production orders
  -> APS candidate schedule
  -> planner lock
  -> constraint audit
  -> approval and publish
  -> shop-floor reporting
  -> actual-versus-plan variance
  -> local reschedule proposal
```

Acceptance requires every step to expose its source revision, authorization,
evidence, correlation ID, and terminal outcome. The schedule must explain the
shortage, unavailable resource, urgent-order impact, and any unresolved
violation. The scenario must prove that a published plan can be rolled back and
that the shop-floor result does not silently rewrite the original schedule.

## 10. Design review checklist

- [ ] APS remains a governed submodule and Planner Workbench inside this App.
- [ ] Product, BOM, inventory, purchasing, quality, maintenance, finance, and
      connector ownership is accepted by the respective App owners.
- [ ] The MRP and APS contracts include scope, revision, evidence,
      correlationId, idempotency, authorization, and return paths.
- [ ] Human gates cover order release, frozen-window override, schedule
      publication, rollback, and production exception closure.
- [ ] The P1 to P4 slices and the vertical acceptance scenario are feasible for
      the repository's App and Plugin delivery model.
- [ ] No package, schema migration, deployment change, or source implementation
      is included in this design submission.
