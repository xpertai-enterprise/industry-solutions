# P1-C-001 controlled command 本地验收证据

本回执覆盖从 Agent action、人工 approval 和 human confirmation 生成
`ErpControlledCommand` 的契约边界。桥接函数是纯函数，只生成待执行命令，不调用
Finance、Project Pipeline 或任何数据库。

## 生成规则

命令只有在以下条件全部满足时生成：

1. Agent action 的 mode 是 `execute`。
2. confirmation 是 `human_confirmed`，并包含 confirmation ID、确认人和时间。
3. approval decision 是 `approve`。
4. approval target 与 action target 完全相同，包含 scope 和 revision。
5. approval revision、action expected revision 和当前 revision 相同。
6. approval evidence 至少有一条，并原样复制到命令 envelope。

命令会保留 `actionId`、`operationRef`、scope、target、expectedRevision、
`idempotencyKey`、`approvalDecisionId`、`confirmationId` 和 approvedBy。

## 失败矩阵

| 场景 | 结果 | 覆盖测试 |
| --- | --- | --- |
| 已批准且证据完整 | 生成 `erp.controlled-command.v1` | `packages/erp-core/test/p1-b003-c001.spec.ts` |
| 缺少 human confirmation | `confirmation_required` | 同上 |
| decision 为 reject | `not_authorized` | 同上 |
| approval/action target 不一致 | `invalid_reference` | 同上 |
| 当前 revision 过期 | `revision_conflict` | 同上 |
| approval evidence 为空 | `missing_evidence` | bridge contract |

## 本地验证

```sh
corepack pnpm --filter @xpert-ai/erp-core typecheck
corepack pnpm --filter @xpert-ai/erp-core exec vitest run test/p1-b003-c001.spec.ts
```

结果为 `4 tests passed`，Core library 和 spec typecheck 均退出码为 `0`。

## 尚未宣称的能力

本 slice 不执行 controlled command，不创建采购订单，不进行 Finance 过账，不替代
审批服务，也不提供重复执行存储。P1-C-002 需要在 Finance App 侧定义 operation、
角色权限、幂等持久化和真实执行回执后，才能把本契约接入受控 mutation。
