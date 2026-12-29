# P1-B-003 receipt-link 本地验收证据

本回执覆盖 ERP Core 的 receipt-link 契约、Procurement runtime 的状态输出和
Workbench 的只读展示边界。它证明链接可以被审阅者快速追踪到 receipt、output、
Project Pipeline run 和 operation event。它没有把链接解析成文件下载权限，也没有
引入跨 App 数据库读取。

## 实现边界

- `ErpPipelineReceiptLinks` 是版本化 envelope，链接分为 `evidence` 和 `event`。
- evidence link 必须包含 digest，event link 必须包含 event type，outbox event
  link 还必须包含 correlation ID。
- `ProcurementErpRuntimeService.readWorkbenchStatus` 在最新 receipt 旁返回
  `receiptLinks`，其中的 resolver 仍由 App 或 Xpert runtime 负责。
- Procurement Workbench 将链接分成“证据链接”和“事件链”两组，只读渲染
  object key、resolver、digest、event type 和 correlation metadata。

## 验收矩阵

| 场景 | 期望结果 | 覆盖测试 |
| --- | --- | --- |
| receipt 生成链接 | 生成 receipt、output、pipeline run、pipeline operation 四类链接 | `packages/erp-core/test/p1-b003-c001.spec.ts` |
| evidence 缺 digest | 契约拒绝 | 同上 |
| outbox event 缺 correlation ID | 契约拒绝 | 同上 |
| runtime 读取最新 receipt | 返回 envelope 和 evidence/event 链接 | `procurement-erp-runtime.service.spec.ts` |
| 无 receipt | Workbench 返回 `receiptLinks: null` | runtime service contract |
| UI 读取 envelope | 从 `receiptLinks.links` 渲染两组链接 | `procurement-quote-comparison-view.provider.spec.ts` 的 remote entry 断言 |

## 本地验证

```sh
corepack pnpm --filter @xpert-ai/erp-core typecheck
corepack pnpm --filter @xpert-ai/erp-core exec vitest run test/p1-b003-c001.spec.ts
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec tsc -p tsconfig.spec.json --noEmit
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison exec vitest run src/lib/procurement-erp-runtime.service.spec.ts
```

结果为 `erp-core 4 tests passed`、`Procurement runtime 8 tests passed`，并且
Procurement spec typecheck 退出码为 `0`。

## 尚未宣称的能力

本 slice 没有提供 evidence repository、文件下载接口、事件订阅消费者、持久化
Outbox 查询或业务 mutation。浏览器端的完整安装验收还需要在本地 Xpert 中打开
Procurement Workbench，执行一次有 receipt 的 Project Pipeline，再确认两组链接
与 receipt 的 digest、run ID 和 correlation ID 相符。
