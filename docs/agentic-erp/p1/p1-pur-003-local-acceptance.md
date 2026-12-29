# P1-PUR-003 Quote Comparison 本地验收证据

本回执验证 `Purchase & Procurement` App 中 Quote Comparison 的询价比价审阅
能力。它消费现有 Procurement projection，输出一个可被 Workbench 或后续 SOP
使用的只读 review result。

## 通过条件

只有同时满足以下条件时，结果才是 `ready_for_review`：

- case lifecycle 是 `in_review`
- 至少有一条 supplier quote
- 至少有一份 source document
- 至少有一条 source evidence

推荐供应商可以为空，空推荐不会阻塞审阅。缺少输入时返回稳定 blocker matrix，
而不是用自然语言猜测状态。已完成 case 不会重新进入 sourcing review。所有 quote、
source 和 evidence 都必须在同一个 project scope 内。

## 行为矩阵

| 场景 | 结果 | 覆盖测试 |
| --- | --- | --- |
| 有报价、文档和证据 | `ready_for_review`，next step 为 `supplier_selection` | `purchase-quote-comparison.spec.ts` |
| 没有 recommendation | 仍可 `ready_for_review` | 同上 |
| 缺报价、文档和证据 | `blocked`，返回三个 blocker | 同上 |
| case 已完成 | `blocked`，`case_not_reviewable` | 同上 |
| quote 跨 project | `scope_mismatch` | 同上 |

## 本地验证

```sh
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec tsc -p tsconfig.spec.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/purchase-quote-comparison.spec.ts
```

结果为 `5 tests passed`，Procurement spec typecheck 退出码为 `0`。

## 尚未宣称的能力

本 slice 不发送 RFQ，不选择或授标供应商，不创建 Purchase Order，不自动审批，
也不写入 Finance。P1-PUR-004 才负责定义带 revision、approval 和 evidence 的
supplier award controlled recommendation。
