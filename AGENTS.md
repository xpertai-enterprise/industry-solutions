# Agentic ERP Guiding Principles

## Unified product principles

- Every ERP module must be delivered as an independent App that is useful on its own and can participate in complete business processes.
- Every App must use the shared ERP icon series and define its own stable primary color.
- The App icon, primary color, name, description, installation scope, capabilities, and workspace configuration must remain consistent.
- Every module must have a clear business boundary, domain facts, and ownership.
- Modules must collaborate through standard contracts. They must not read another module's database tables or internal entities directly.

## Shared icons and UI components

- All App icons must use icons from `@hugeicons/core-free-icons`.
- Every App must have its own primary color that identifies the module across its App metadata, Workbench Views, and shared UI surfaces.
- Reusable components and reusable capabilities must be implemented in the appropriate package under `packages/`.
- Primitive UI components belong in `packages/shadcn-ui` so they can be shared by every App.
- App packages must reuse shared icons, components, and capabilities instead of creating duplicate implementations.
- New shared components must preserve the established Workbench layout, theme, accessibility, and interaction conventions.

## Roles and Assistants

- Every module must define the roles required by its business processes.
- Each role must state its responsibilities, visible data scope, available capabilities, and actions that require human confirmation.
- Every role must have a corresponding Assistant or an explicit mapping to a shared Assistant.
- Assistants should work within their role responsibilities and use facts, evidence, and tools provided by the module.
- Agents may query, analyze, and prepare drafts. Approvals, postings, payments, payroll, inventory adjustments, closing, reversals, deletion, and permission changes must retain human confirmation and an audit record.

## SOP pipelines

- Every material business process must have a versioned SOP pipeline.
- An SOP must cover business stages, role assignments, service execution, human approval, evidence, exception handling, and completion outcomes.
- SOP state must remain consistent across Assistants, Workbench Views, Project Tasks, and execution records.
- Read-only queries, proposed drafts, and actual execution must remain clearly separated.
- Processes must support returns, additional evidence, retries, cancellation, revision conflicts, and human intervention.
- Domain modules own business facts and business rules. The platform owns scheduling, waiting, retries, cancellation, and execution history.

## Cross-module SOP handoffs

- SOPs owned by different modules must connect through explicit standard configuration.
- Handoff configuration must identify the source module, source SOP, triggering outcome, target module, target SOP, target role, and handoff step.
- A handoff must carry standard business references, scope, revision, evidence, and correlation information.
- The target module must define its acceptance conditions, required approvals, failure handling, and return path.
- A handoff may be created only after the source process reaches its declared outcome and satisfies evidence and revision requirements.
- Procurement to Finance, sales to inventory, production to quality, and similar cross-module flows follow the same handoff principles.
- Every cross-module handoff must have contract tests and a traceable execution record.

## Workbench experience

- All module Workbench Views must follow the Finance General Ledger Workbench style.
- A page should provide clear business navigation, current organization and business context, status, key metrics, primary actions, and evidence access.
- The navigation, data, and actions shown to a role must match that role's responsibilities.
- The Workbench must provide access to related Assistants, Project Tasks, source documents, approval records, and cross-module handoffs.
- Loading, empty, error, unauthorized, stale-revision, in-progress, completed, and returned states must be expressed consistently.
- Modules may use their own icon and primary color, while layout, interaction, state presentation, and accessibility remain consistent.

## Project types

- Define a project type for work that has a durable business process, collaboration, evidence, approval, or cross-module continuation.
- The project type, App, Assistant, SOP, and Workbench View must use the same stable business identifier.
- A project type must identify the business subject, current revision, owner, execution history, and related evidence.
- A transient read-only lookup does not need a project type.

## Domain boundaries and security

- The owning module owns its business facts. `@xpert-ai/erp-core` owns shared contracts for references, scope, revisions, approvals, evidence, events, and handoffs.
- Every cross-module reference must pass scope, authorization, and revision checks.
- Display numbers, titles, natural-language text, and model output must not be used as cross-module primary keys.
- An Assistant prompt must never bypass role permissions, human approval, or domain-service checks.
- The first cross-module slice should prioritize read-only projections and previews before controlled execution is introduced.
- Every important action must have a stable result, evidence, and a recovery path.

## Unified completion standard

- App metadata, icon, primary color, roles, Assistants, SOPs, project types, and Workbench Views are aligned.
- Module-internal processes and cross-module handoffs have explicit business states, owners, and audit records.
- Critical actions have clear boundaries for authorization, revision, evidence, idempotency, and human confirmation.
- UI, Assistants, tools, events, and Project Tasks use consistent business references.
- Documentation describes only implemented and verified capabilities and states current boundaries.
- Every new module provides contract tests, process tests, and the required UI or runtime acceptance evidence.
