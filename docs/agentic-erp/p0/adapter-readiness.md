# P0-007 / P0-008 适配器盘点与边界

本文记录 Finance General Ledger 和 Procurement Quote Comparison 在实现只读适配器前的模型、测试和协作边界盘点。

## Finance General Ledger

### 事实模型

- `Book` 是账簿聚合根，包含 `entityId`、账簿 `id`、币种、账簿 revision、科目、期间和审计日志。
- `Period` 包含期间状态、凭证、来源单据、发布状态和结账 / 报表投影。
- `Voucher` 包含草稿、待复核、已批准、已过账等状态，带凭证 revision、制单人、复核人、审批内容 key 和来源。
- `LedgerService` 已有作用域账簿 key、岗位 duty、expected revision、幂等 requestId 和回执机制。
- Finance 现有岗位包括 `prepare`、`review`、`post`、`close` 等账簿职责，Assistant 角色包括财务负责人、总账会计、复核会计和财务分析师。

### 现有测试

- 领域测试覆盖账簿、凭证状态、审批内容 key、总账、期末、银行、往来、业务子账、权限和协作并发。
- `simulation/fixtures.ts` 提供两期虚构账簿、科目表和来源单据。
- 本次新增 `src/lib/erp-adapter.spec.ts`，验证 Core 引用、只读读取、借贷平衡、关闭期间、未知科目和未平衡阻断。

### 适配器边界

- `toErpLedgerRef`、`toErpAccountingPeriodRef` 和 `toErpVoucherRef` 将 Finance 事实转换为 Core 引用。
- `readExternalDocument` 只从 detached `Book` 快照返回账簿、期间或凭证摘要，重新校验 scope 和 revision。
- `buildPostingPreview` 接收外部来源引用、科目编码、金额和证据，返回 `PostingPreview`。
- 适配器不调用 `LedgerService.dispatch`，不改变 Book，不写凭证，不过账，不付款。

## Procurement Quote Comparison

### 事实模型

- `ProcurementComparisonCase` 是采购比价项目，包含租户、组织、工作区、项目、采购编号、状态和推荐摘要。
- `ProcurementSourceDocument` 保存需求单和供应商报价文件的来源引用、文件句柄、解析状态和角色。
- `ProcurementRequirementItem`、`ProcurementSupplierQuote` 和 `ProcurementQuoteItem` 保存结构化需求、报价头和报价行。
- `ProcurementItemMatch`、`ProcurementRiskItem` 和 `ProcurementRecommendation` 保存匹配、风险和推荐结果。
- `QuoteEvents` 已按报价 series 和 revision 记录报价修订事实。采购项目和推荐实体当前没有独立的通用 revision 字段，因此适配器要求调用者传入已经校验的 revision，避免使用 `updatedAt` 猜版本。

### 现有测试

- Service 测试覆盖作用域项目创建、需求文档、解析消息、供应商报价、报价 series 冲突、失败回写和推荐保存。
- Middleware 和 View Provider 测试覆盖工具清单、项目入口、上传文件、解析状态和删除边界。
- 原有 `test` 脚本执行 TypeScript 契约检查，本次新增 `test:erp-contracts` 运行独立 Vitest 适配器测试。

### 适配器边界

- `toErpComparisonCaseRef`、`toErpSupplierQuoteRef`、`toErpRecommendationRef` 和 `toErpSourceDocumentRef` 只输出稳定引用。
- `toErpEvidenceRef` 只输出来源、角色、版本和 hash，不复制原始报价内容。
- `toErpQuoteDecision` 将已由业务层确认的供应商选择转换为 Core 审批决定。
- `toErpFinancePostingHandoff` 生成 `procurement.buyer → finance.accountant` 的 SOP handoff，供平台 Project Pipeline 调度下一步。
- 适配器不创建采购订单，不改写报价，不读取 Finance 表，也不自动批准推荐。

## 模块内与模块间协作标准

每个模块继续拥有自己的岗位、业务规则、Case 和 SOP。Finance 保留 `prepare / review / post / close` 职责，Procurement 可以在业务层定义 `buyer / reviewer / approver`。Core 只统一跨模块 handoff 的最小事实，包括 `sourceRole`、`targetRole`、`sopKey`、`stepKey`、业务引用、expected revision、证据、scope 和 correlation ID。

平台 Project Pipeline 负责调度、重试、取消、人工等待和执行历史。插件负责业务授权、状态转换、revision 校验和完成事实。这样可以让模块内的岗位 SOP 和模块间的交接使用同一条平台流水线，同时避免每个插件各自实现一套调度器。

## 第一条虚构跨插件链

```text
采购比价项目 revision 3
  → 供应商选择人工批准
  → procurement.buyer / finance.accountant handoff
  → Finance ledger revision 4
  → CNY 1,250.00 借贷平衡预览
```

对应 fixture 见 [`procurement-to-ledger.md`](./fixtures/procurement-to-ledger.md)，Core 契约测试见 `packages/erp-core/test/cross-plugin.spec.ts`。
