# P1-D-002 Project Pipeline operational acceptance

## Boundary

`erp-core` now provides a side-effect-free operational acceptance report for a
Project Pipeline template. The report records configure, start, approve,
reject, technical failure, retry, cancel, and next-round scenarios with active
round ID, generation, attempt, state transitions, and inspectable blockers.

The report is an acceptance fixture. It does not start a real Project Pipeline,
cancel a running execution, call an App adapter, or replace the platform
scheduler. Project Pipeline remains the owner of actual execution, recovery,
and history.

## Behavior matrix

| Scenario | Expected result |
| --- | --- |
| configure → start → approve | `passed`, final state `approved` |
| configure → start → reject | `passed`, final state `rejected` |
| configure → start → fail → retry → approve | `passed`, same round with incremented attempt |
| configure → start → cancel | `passed`, final state `cancelled` |
| reject → next round → start → approve | `passed`, two historical rounds and incremented generation |
| retry before failure or action from another round | `blocked` with a stable issue code |

## Evidence

- Core contract: `packages/erp-core/src/pipeline/operational-acceptance.ts`
- Core tests: `packages/erp-core/test/p1-d002-operational-acceptance.spec.ts`
- Xpert runtime facade: `packages/erp-xpert-runtime/src/operational-acceptance.ts`
- Runtime test: `packages/erp-xpert-runtime/test/operational-acceptance.spec.ts`

Run:

```sh
corepack pnpm --filter @xpert-ai/erp-core exec vitest run test/p1-d002-operational-acceptance.spec.ts
corepack pnpm --filter @xpert-ai/erp-xpert-runtime exec vitest run test/operational-acceptance.spec.ts
```

The complete report is produced by `corepack pnpm verify:erp-p1-current` and
ends with `VERIFY_P1_CURRENT_EXIT:0` when all checks pass. This is local
contract evidence, not a claim that the live Xpert host executed every path.
