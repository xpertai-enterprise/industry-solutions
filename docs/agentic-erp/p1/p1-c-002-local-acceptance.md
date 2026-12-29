# P1-C-002 Finance controlled post local acceptance

## Boundary

Finance now declares `finance.post@1` as a controlled Project Pipeline
operation. The App adapter accepts an `erp.controlled-command.v1` envelope only
when it has the exact operation, Finance ledger target, matching target and
approved revision, scoped tenant and organization, human confirmation ID, and
approval evidence. It maps the envelope to Finance's existing `runCommand`
with a `post` command.

Finance still owns the poster duty check, ledger CAS update, domain validation,
idempotency receipt, and mutation. `erp-core` owns none of those business
facts. Posting previews remain read-only. Payment, automatic month close, and
direct Agent posting are outside this slice.

## Behavior matrix

| Input | Result |
| --- | --- |
| Valid `finance.post@1`, scoped ledger, matching revision and voucher IDs | Finance `runCommand` receives a `post` command |
| Finance actor lacks poster duty | Finance returns its existing forbidden result |
| Wrong operation reference | `unsupported_operation` |
| Cross-organization command | `scope_mismatch` |
| Non-Finance or non-ledger target | `invalid_reference` |
| Missing or mismatched target revision | `revision_conflict` |
| Empty voucher batch | `invalid_reference` |

## Evidence

- Contract adapter: `finance/general-ledger/src/lib/erp-controlled-post.ts`
- Tests: `finance/general-ledger/src/lib/erp-controlled-post.spec.ts`
- Registry declaration: `finance/general-ledger/src/lib/erp-registry.ts`

Run the focused checks from the repository root:

```sh
corepack pnpm --filter @xpert-ai/plugin-finance exec tsc -p tsconfig.lib.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-finance exec vitest run src/lib/erp-controlled-post.spec.ts src/lib/erp-registry.spec.ts
```

The full local report is produced by `corepack pnpm verify:erp-p1-current` and
ends with `VERIFY_P1_CURRENT_EXIT:0` when all package checks pass. These checks
prove the adapter contract and Finance handoff. They do not claim that a
running Xpert host has executed a real ledger post.
