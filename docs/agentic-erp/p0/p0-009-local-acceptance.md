# P0-009 跨 App Fixture 本地验收回执

验收日期为 2026-12-28。本回执覆盖 Procurement → Finance 的虚构跨 App
fixture、失败矩阵和契约回归。所有数据均为测试 fixture，不读取真实凭证、浏览器状态或平台数据库。

## 本轮实现

- `packages/erp-core/src/evidence/evidence-ref.ts` 增加
  `assertErpEvidencePresent`，将“决定或 handoff 必须有证据”固化为 Core
  稳定错误 `missing_evidence`。
- `packages/erp-core/test/cross-plugin.failure-matrix.spec.ts` 增加跨 App 的
  正常链路、越权作用域、过期 revision 和缺证据测试。
- Finance 与 Procurement 的独立 failure matrix 继续作为来源不存在、授权拒绝、
  handoff revision 冲突和无 recommendation 的插件层证据。
- Procurement receipt persistence 测试覆盖重复 action 的同键回放、digest 冲突和
  并发唯一键竞争后的回读。

## 失败矩阵

| 场景 | 预期稳定结果 | 证据 |
| --- | --- | --- |
| 正常 Procurement → Finance fixture | 同一 scope、revision、evidence 和 correlation chain | `packages/erp-core/test/cross-plugin.spec.ts` |
| 外部 organization 越权 | `ErpCoreError(scope_mismatch)` | `packages/erp-core/test/cross-plugin.failure-matrix.spec.ts`、Finance/Procurement adapter matrix |
| 过期 revision | `ErpCoreError(revision_conflict)` | `cross-plugin.failure-matrix.spec.ts`、Procurement adapter matrix |
| 重复 action / replay | 同一 idempotency key 返回同一 receipt，不重复写入 | `manufacturing/procurement-quote-comparison/src/lib/procurement-erp-runtime.service.spec.ts` |
| 同键不同 receipt | `ErpCoreError(receipt_conflict)` | `procurement-erp-runtime.service.spec.ts` |
| 缺少决定或 handoff 证据 | `ErpCoreError(missing_evidence)` | `cross-plugin.failure-matrix.spec.ts`、Procurement adapter matrix |
| 来源不存在 | `undefined` 或 `ErpCoreError(invalid_reference)`，不猜测其他聚合 | Finance/Procurement adapter matrix |

## 可复现命令

```sh
corepack pnpm --filter @xpert-ai/erp-core typecheck
corepack pnpm --filter @xpert-ai/erp-core exec vitest run \
  test/cross-plugin.spec.ts \
  test/cross-plugin.failure-matrix.spec.ts \
  test/ids-and-scope.spec.ts
corepack pnpm --filter @xpert-ai/plugin-finance test:erp-adapter
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison test:erp-adapter
```

本轮根级联合入口为：

```sh
corepack pnpm verify:erp-p0-p1
```

实际结果为 `VERIFY_ERP_P0_P1_EXIT:0`。其中 erp-core 为 **11 个测试文件、34
个测试**，Finance adapter 为 **11 个测试**，Procurement adapter 为 **10 个测试**。

## 验收边界

fixture 只证明契约、作用域、证据、revision 和 receipt 行为。它不创建采购订单，
不执行 Finance 过账，不付款，也不代替 Xpert Project Pipeline 的调度、人工等待、
重试和取消。
