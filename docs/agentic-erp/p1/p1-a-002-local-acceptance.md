# P1-A-002 Procurement Workbench 运行时验收回执

验收时间为 2026-12-28。本回执覆盖 Procurement Workbench 的 Xpert 本地运行时、
Adapter Registry、Procurement ERP receipt，以及从 Workbench 到 Project Pipeline 的
可见跳转。业务数据为本地验收 fixture，不代表真实采购或真实财务过账。

## 验收对象

| 项目 | 值 |
| --- | --- |
| Platform | `/Users/xpertai07/Pro/xpert` |
| ERP workspace | `/Users/xpertai07/Pro/industry-solutions` |
| API | `http://localhost:3000` |
| Cloud | `http://localhost:4200` |
| API readiness | `GET /api/health/ready` 返回 `status=ready` |
| Assistant | `Procurement Quote Comparison` |
| Assistant UUID | `1005c96d-db25-4b25-9c3a-18d936ee703b` |
| View key | `procurement_quote_comparison__workbench` |
| Project | `SOP Handoff UI 验收 · Procurement → Finance` |
| Project ID | `4003586e-c4a6-573b-a6fd-948d9bec6f76` |
| Comparison case | `ERP Handoff UI Test Case` |
| Case ID | `ef83337c-c69d-44b4-b8f5-389e478b2677` |
| Purchase number | `ERP-HANDOFF-20261228` |
| Pipeline instance | `9924b1ac-7355-8e97-a9ae-3042c79b42b8` |
| Pipeline run | `ced6fd66-9604-869b-a25f-bb43b9f3a913` |
| Pipeline round | `91a8cd92-b568-8045-aa9f-95336559cce8` |

## 运行时与插件 admission

- `/api/health/ready` 返回 `status=ready`。
- Finance 与 Procurement 均已通过本地 source-code deployment 加载。
- Finance descriptor 为 `0.13.4`，Procurement descriptor 为 `0.2.1`。
- 两个插件的运行时状态为 `source=code`、`loadStatus=loaded`、
  `effectiveInCurrentScope=true`、`loadError=null`。
- Procurement Workbench 的 manifest、remote component entry 和 data endpoint 均返回
  HTTP 200。
- Workbench data 请求使用了完整 View key 和 Project 绑定的 case 参数：

```text
GET /api/view-hosts/agent/1005c96d-db25-4b25-9c3a-18d936ee703b/views/procurement_quote_comparison__workbench/data
  ?page=1&pageSize=20&parameters={"caseId":"ef83337c-c69d-44b4-b8f5-389e478b2677"}
```

## Workbench 可见验收

在 Chrome 中打开以下 URL 后，页面真实显示采购比价项目详情和 `ERP Runtime` 面板：

```text
http://localhost:4200/chat/x/procurement-quote-comparison-studio-e913fd2e/p/4003586e-c4a6-573b-a6fd-948d9bec6f76/c?view=procurement_quote_comparison__workbench&viewSelection=ef83337c-c69d-44b4-b8f5-389e478b2677&viewParameters={"caseId":"ef83337c-c69d-44b4-b8f5-389e478b2677"}
```

页面已验证以下可见内容：

- 项目标题为 `ERP Handoff UI Test Case`，状态为 `待复核`。
- `ERP Runtime` 面板显示 `已注册适配器 6`。
- 六个适配器均可见，包含 subject、evidence、schema、operation、policy 和
  `Procurement ERP execution receipt`。
- 最近状态显示 `succeeded`。
- 最近一次执行回执显示：
  - 状态 `succeeded`
  - 结果 `succeeded`
  - 操作 `procurement.review_comparison@1`
  - 幂等键 `3c1550ef-b668-89a4-accf-8e170a3b8c57`
  - Run ID `ced6fd66-9604-869b-a25f-bb43b9f3a913`
  - Digest `b37c874387152d547174719951beecabec6df76d079ec3309e70560c04c992b5`
- 点击 `查看项目流水线` 成功进入 Project Pipeline。

## Project Pipeline 可见验收

Pipeline 页面地址为：

```text
http://localhost:4200/project/4003586e-c4a6-573b-a6fd-948d9bec6f76/pipelines
```

页面已验证：

- Pipeline 标题 `采购比价到财务预览`。
- 总状态 `已完成`。
- 统计显示 `3 已完成、0 运行中、0 等待人工处理、0 受阻`。
- `Read comparison projection` 显示 `工作节点 · 执行成功`。
- `Hand off to Finance for posting preview` 显示 `工作节点 · 执行成功`。
- `Finance posting preview receipt recorded` 显示 `已完成`。
- `Approve supplier selection` 显示已完成的人工作业节点，执行记录标记为
  `人工审核 · 未执行`，符合当前只读预览边界。
- Workbench 中的 Run ID、operation 和 digest 与 Procurement 持久化 receipt 一致。

## 持久化 receipt 交叉核对

本地 `plugin_procurement_erp_pipeline_receipt` 行与 UI 相符：

```text
caseId        = ef83337c-c69d-44b4-b8f5-389e478b2677
projectId     = 4003586e-c4a6-573b-a6fd-948d9bec6f76
status        = succeeded
operationRef  = procurement.review_comparison@1
idempotencyKey= 3c1550ef-b668-89a4-accf-8e170a3b8c57
receiptId     = erp-receipt-3c1550ef-b668-89a4-accf-8e170a3b8c57
runId         = ced6fd66-9604-869b-a25f-bb43b9f3a913
digest        = b37c874387152d547174719951beecabec6df76d079ec3309e70560c04c992b5
```

## 复现步骤

1. 确认 Xpert API readiness 为 `ready`，并确认 Procurement plugin 为 `loaded`。
2. 打开上面的 Project-scoped Workbench URL。
3. 在项目列表中打开 `ERP Handoff UI Test Case`。
4. 在 `ERP Runtime` 面板核对 6 个 adapter descriptors 和 receipt 元数据。
5. 点击 `查看项目流水线`。
6. 在 Project Pipeline 中核对两个成功工作节点和 Finance preview completed 节点。

## 失败分支与边界

- 仅打开 Assistant root、不给 Project 上下文时，访问受 Project scope 保护的旧 case
  会返回 `case_access_changed`。这不是成功验收路径，因此本回执使用带 Project path
  和 `viewSelection`/`viewParameters` 的 URL。
- 本回执证明只读比较、Project Pipeline 执行回执和 Workbench 展示已经可验收。
- 本回执没有宣称真实 Finance 过账、付款、采购订单创建或自动关闭。当前链路仍停在
  Finance posting preview receipt。
