# Community task claiming workflow

This workflow turns the Agentic ERP roadmap into small, visible tasks that can
be claimed without requiring every contributor to understand the whole repo.

## Task states

| State | Meaning | Maintainer action |
| --- | --- | --- |
| `Ready` | Scope, owner, dependencies, and acceptance are written | Add `status:ready` and `help wanted` |
| `Claimed` | A contributor has proposed a plan and is assigned | Add `status:claimed`, assign the Issue |
| `In Progress` | The contributor is implementing or documenting | Add a progress comment when the boundary changes |
| `Review` | A PR or RFC is open | Add `status:review`, link the review pack |
| `Acceptance` | Runtime, UI, or domain evidence is being checked | Add `needs:*` labels when appropriate |
| `Done` | Acceptance is complete and the PR is merged | Close the Issue with the release or commit |
| `Blocked` | A dependency or product decision is required | Add `status:blocked` and describe the unblock |

## Project board priority

The [Agentic ERP Community Project](https://github.com/orgs/xpertai-enterprise/projects/1) uses `Priority` to show contribution order. `Now` maps to P0 foundation work, `Next` maps to P1 runtime and Purchase & Procurement work, and `Later` maps to Community follow-up. `Phase` remains the roadmap phase, so it should not be used as a substitute for the current priority.

## How to claim

Comment on the Issue with:

```text
/claim

Profile: procurement domain engineer and TypeScript contributor
Plan: add the contract, fixture, and contract tests from the acceptance list
Estimated effort: 1–2 days
Review evidence: test report and a small behavior matrix
```

For a shared contract, runtime registry, security boundary, or cross-App
handoff, wait for a maintainer to assign the Issue. Documentation, fixture,
localization, and acceptance tasks can usually start after the maintainer
confirms the scope.

## What makes a task ready

A ready task has:

- a stable task ID and owning App
- one business outcome and one primary role
- explicit scope and exclusions
- dependencies and a suggested first file or fixture
- acceptance criteria with commands or visible evidence
- a schema policy for the fresh system
- a review level such as contract, runtime, Workbench, or cross-App

## When to split a task

Split the task when it needs separate owners, separate review types, or more
than one independent acceptance result. A typical App Epic becomes contract,
domain, SOP, runtime, Workbench, fixture, and UI acceptance slices.

## PR handoff

The PR must reference the Issue and use the standard template. Reviewers should
be able to follow this path without opening an agent transcript:

```text
Issue outcome
  → changed files and ownership map
  → contract or behavior matrix
  → commands and exit codes
  → screenshots, HTML, or Project Pipeline evidence
  → known limitations and next task
```

## Contribution levels

| Level | Good first contribution |
| --- | --- |
| L0 | Business scenario, role matrix, terminology, or acceptance case |
| L1 | Contract, fixture, schema test, or RFC review |
| L2 | App domain service, SOP, Assistant, or tool |
| L3 | Runtime registry, Project Pipeline adapter, or evidence resolver |
| L4 | Workbench, Remote View, accessibility, or local runtime acceptance |
| L5 | Cross-App end-to-end fixture and release evidence |

## Maintainer service level

Maintainers should triage new tasks within two business days, keep the Ready
queue populated, and release stale claims after seven days without an update.
When a task changes ownership or scope, record the decision in the Issue before
asking the contributor to continue.
