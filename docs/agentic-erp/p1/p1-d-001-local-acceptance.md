# P1-D-001 receipt recovery local acceptance

## Boundary

`erp-core` now provides a side-effect-free recovery planner for Project
Pipeline receipts. It classifies `succeeded`, `failed`, `cancelled`,
`unknown`, and stale-revision states and emits an explicit
resolution such as inspection required, replay allowed, replay blocked,
cancel requested, or return requested.

The planner never replays a Plugin, cancels a pipeline, mutates a receipt, or
creates a second scheduler. Project Pipeline remains responsible for the
actual cancellation, retry, next round, and execution history. A deterministic
failure may replay only after inspection and keeps the original idempotency
key. An uncertain or stale outcome stays visible and requires human handling.
Every plan retains the original round and sets `preserveHistory: true`.

## Behavior matrix

| Receipt and request | Result |
| --- | --- |
| `unknown` + inspect | inspection succeeds, human intervention remains required |
| `unknown` + replay | blocked even after a local inspection flag |
| deterministic `failed` + inspected replay | allowed with the original idempotency key |
| stale subject revision + replay | blocked until the current subject is refreshed |
| pending/running + cancel | cancellation request is explicit, without claiming business cancellation |
| succeeded/cancelled + replay | blocked and terminal history is preserved |
| failed/unknown + return | return request is explicit and requires human review |

## Evidence

- Core contract: `packages/erp-core/src/pipeline/recovery.ts`
- Core tests: `packages/erp-core/test/p1-d001-recovery.spec.ts`
- Xpert runtime facade: `packages/erp-xpert-runtime/src/recovery.ts`
- Runtime test: `packages/erp-xpert-runtime/test/recovery.spec.ts`

Run:

```sh
corepack pnpm --filter @xpert-ai/erp-core exec vitest run test/p1-d001-recovery.spec.ts
corepack pnpm --filter @xpert-ai/erp-xpert-runtime exec vitest run test/recovery.spec.ts
```

`corepack pnpm verify:erp-p1-current` is the complete local report and must
end with `VERIFY_P1_CURRENT_EXIT:0`. A passing planner test is contract
evidence. It is not a production replay or a claim that an uncertain business
effect has been resolved.
