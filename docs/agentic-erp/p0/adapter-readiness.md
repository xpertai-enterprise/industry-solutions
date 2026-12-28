# P0-007 / P0-008 适配器盘点、失败矩阵与验收证据

本文记录 Finance General Ledger 和 Purchase & Procurement（当前实现为 Procurement Quote Comparison）只读适配器的边界、失败行为、契约测试和本地验收方法。

## 验收结论

两个适配器均保持只读边界。

- Finance 可以读取账簿、会计期间和凭证的 detached projection，并生成 review-only posting preview。
- Procurement 可以导出比价项目、供应商报价、推荐、来源文件引用和证据，并准备已经批准的 Finance handoff。
- 适配器不写 Finance `Book`，不调用 `LedgerService.dispatch`，不创建采购订单，不改写报价或推荐。
- Project Pipeline 继续负责调度、人工等待、重试、取消和执行历史。插件负责业务作用域、授权、revision、证据和完成事实。

## 适配器边界

### Finance General Ledger

- `toErpLedgerRef`、`toErpAccountingPeriodRef` 和 `toErpVoucherRef` 将 Finance 事实转换为 Core 引用。
- `readExternalDocument` 只从 detached `Book` 快照返回账簿、期间或凭证摘要，并重新校验 scope 和 revision。
- `buildPostingPreview` 接收外部来源引用、科目编码、金额和证据，返回 `PostingPreview`。
- 账簿、期间、凭证、科目和过账事实仍由 Finance 拥有。适配器不执行过账，不付款，不改变 Book。

### Purchase & Procurement

- `toErpComparisonCaseRef`、`toErpSupplierQuoteRef`、`toErpRecommendationRef` 和 `toErpSourceDocumentRef` 只输出稳定引用。
- `toErpEvidenceRef` 只输出来源、角色、版本和内容 hash，不复制原始报价内容。
- `toErpQuoteDecision` 只序列化业务层已经生成的供应商选择决定。决定必须带有作用域内证据。
- `toErpFinancePostingHandoff` 只生成 `procurement.buyer → finance.accountant` 的标准 SOP handoff。handoff 必须带有作用域内、带 digest 或 source revision 的证据。
- Finance handoff 只接受 `approve` 决定和已经存在的 Procurement recommendation。它不批准决定、不创建采购订单、不写 Finance 数据。

## 失败矩阵

### Finance

| 场景 | 适配器行为 | 稳定结果 | 契约测试 |
| --- | --- | --- | --- |
| 合法读取 | 返回 scoped detached projection | `ErpAdapterReadResult` | `erp-adapter.failure-matrix.spec.ts` |
| tenant / organization / project scope 不匹配 | 在读取前拒绝 | `ErpCoreError(scope_mismatch)` | failure matrix |
| 授权回调拒绝 | 在读取或 preview 前拒绝 | `ErpCoreError(not_authorized)` | failure matrix、`erp-adapter.spec.ts` |
| 账簿引用 revision 过期 | 不读取当前聚合 | `ErpCoreError(revision_conflict)` | failure matrix |
| 来源凭证不存在 | detached adapter 不猜测数据 | `undefined`，原生 Tool 映射为 not found | failure matrix、`erp-tools.ts` |
| 会计期间已关闭或非 open | 生成阻断 preview | `status=blocked`，含期间 issue | failure matrix |
| 科目不存在 | 生成阻断 preview | `status=blocked`，含 account issue | failure matrix |
| 借贷不平 | 生成阻断 preview | `status=blocked`，含 balance issue | failure matrix、`erp-adapter.spec.ts` |
| 证据结构不符合 Core schema | 不返回不完整 preview | Core schema parse failure | failure matrix |
| 读取或 preview 后尝试修改 Book | 适配器没有写路径 | Book snapshot 保持 deep equal | failure matrix |

### Purchase & Procurement

| 场景 | 适配器行为 | 稳定结果 | 契约测试 |
| --- | --- | --- | --- |
| 合法导出和 handoff | 返回稳定引用和标准 handoff | Core schema valid | `erp-adapter.failure-matrix.spec.ts`、`erp-adapter.contract.spec.ts` |
| tenant / organization / workspace / project 不匹配 | 在导出前拒绝 | `ErpCoreError(scope_mismatch)` | failure matrix、contract spec |
| 引用缺少持久化 ID | 不生成猜测 ID | `ErpCoreError(invalid_reference)` | failure matrix |
| 比价项目不存在 | 不生成空 projection | `ErpCoreError(invalid_reference)` | failure matrix |
| 供应商决定 revision 过期 | Finance handoff 不继续 | `ErpCoreError(revision_conflict)` | failure matrix |
| 决定为 reject / request_changes | 不继续 Finance handoff | `ErpCoreError(invalid_transition)` | failure matrix |
| recommendation 不存在 | 不继续 Finance handoff | `ErpCoreError(invalid_reference)` | failure matrix |
| handoff 缺少证据 | 不生成 handoff | `ErpCoreError(missing_evidence)` | failure matrix |
| 证据不在当前作用域 | 不生成决定或 handoff | `ErpCoreError(scope_mismatch)` | failure matrix |
| 证据 digest 与已持久化回执不一致 | 由 runtime receipt store 拒绝读取 | `ErpCoreError(receipt_conflict)` | `procurement-erp-runtime.service.spec.ts` |
| 读取、导出或 handoff 后尝试修改采购事实 | 适配器没有写路径 | 原始 projection deep equal | failure matrix |

采购实体当前没有单独的通用 revision 列。Project Pipeline subject revision 是调用边界上的版本事实，工具会把它绑定到 projection 和 approval target，并拒绝不一致的决定。供应商报价 series 的更细粒度过期检查仍由 Procurement 领域服务负责，适配器不会用 `updatedAt` 猜版本。

## 独立契约测试

两边都提供可以脱离全量业务测试运行的适配器测试入口。

```sh
corepack pnpm --filter @xpert-ai/plugin-finance test:erp-adapter
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison test:erp-adapter
```

入口覆盖以下文件。

- Finance `src/lib/erp-adapter.spec.ts`
- Finance `src/lib/erp-adapter.failure-matrix.spec.ts`
- Finance `src/lib/erp-tools.spec.ts`
- Procurement `src/lib/erp-adapter.contract.spec.ts`
- Procurement `src/lib/erp-adapter.failure-matrix.spec.ts`

## 本地验收步骤

### 本轮本地证据摘要（2026-12-28）

以下结果来自本轮实际执行，部署日志和临时 manifest 保存在本机 `/tmp`，没有复制凭据或 deployment receipt 到仓库。可提交的摘要回执见 [`adapter-local-acceptance.md`](./adapter-local-acceptance.md)。

| 层级 | 结果 | 证据 |
| --- | --- | --- |
| Xpert source 环境 | ready | `inspect-xpert-local-environment.mjs --strict`，API `http://localhost:3000/api/health/ready`，Cloud `http://localhost:4200`，workspace allowlisted |
| Finance adapter | 通过 | `verify:erp-adapters` 中 3 files / 11 tests，`VERIFY_ERP_ADAPTERS_EXIT:0` |
| Procurement adapter | 通过 | `verify:erp-adapters` 中 2 files / 10 tests，`VERIFY_ERP_ADAPTERS_EXIT:0` |
| Core / Pipeline 回归 | 通过 | Core 30 tests、Procurement contract 10 tests、Pipeline 6 tests，`VERIFY_ERP_CONTRACTS_EXIT:0` |
| Finance build | 通过 | `FINANCE_BUILD_EXIT:0` |
| Procurement build | 通过 | `PROCUREMENT_BUILD_EXIT:0` |
| Finance local deployment | staged then loaded | manifest `/tmp/erp-p0-007-finance-deployment.json`，API restart 后 `currentVersion=runningVersion=installedVersion=0.13.4`、`loadStatus=loaded`、`effectiveInCurrentScope=true` |
| Procurement local deployment | staged then loaded | manifest `/tmp/erp-p0-008-procurement-deployment-final.json`，API restart 后 `currentVersion=runningVersion=installedVersion=0.2.1`、`loadStatus=loaded`、`effectiveInCurrentScope=true` |

本轮两次部署都使用 `plugin:deploy:local` 的 source-code refresh，随后只重启 Xpert API。重启后的 readiness 返回 `status=ready`。Descriptor 查询返回 `source=code`、`loadError=null`，两个插件均有 `componentSummary.toolsets=1`。

### 1. 适配器独立验证

```sh
corepack pnpm run verify:erp-adapters
```

该命令显式执行 Finance 和 Procurement 的 adapter typecheck、契约测试与 failure matrix。验收要求命令退出码为 `0`。

### 2. 跨插件契约和 Pipeline 回归

```sh
corepack pnpm run verify:erp-contracts
```

该命令额外覆盖 `erp-core`、Procurement Project Pipeline、receipt persistence 和 Finance Tool Provider 契约。验收要求命令退出码为 `0`。

### 3. 插件构建

```sh
corepack pnpm --filter @xpert-ai/plugin-finance build
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison build
```

构建成功只证明产物和类型可以生成。它不替代运行中的 Xpert API readiness、插件 admission 或 UI 验收。

### 4. Xpert 本地运行时验收

1. 使用最新 build 产物部署 Finance 和 Procurement 插件。
2. 重启 Xpert API，使运行时重新加载插件 descriptor、Tool Provider 和 Project Pipeline contribution。
3. 检查 `/api/health/ready` 返回 ready，并确认两个插件的 descriptor `loadStatus` 为 `loaded`。
4. 在 Procurement Workbench 打开一个已有推荐的比价项目，执行只读 projection。
5. 使用采购人角色批准供应商选择，确认 Pipeline 生成 Finance handoff 和执行回执。
6. 在 Finance 侧执行 posting preview，确认期间、科目和借贷平衡结果展示为 `ready` 或明确的 `blocked` issue。
7. 重新加载项目并检查 receipt、evidence digest、scope、revision 和 correlation ID 是否一致。

界面验收要分层记录。契约测试证明适配器的行为，API readiness 证明本地插件已加载，Workbench 操作才证明 Xpert UI 触发了真实 handoff。当前仓库没有把外部 Xpert 运行实例或浏览器截图作为可提交源码，因此未将 UI 运行结果伪装成契约测试结果。

## 模块内和模块间协作

每个 App 继续拥有自己的岗位、Assistant、业务事实和 SOP。Finance 保留 `prepare / review / post / close` 职责，Purchase & Procurement 定义 `buyer / reviewer / approver`。模块之间通过标准 handoff 配置衔接，至少携带 source/target module、role、SOP step、scope、revision、evidence 和 correlation ID。平台 Project Pipeline 统一调度这些步骤，不允许一个插件直接读取另一个插件的数据库表。

当前第一条真实契约链为：

```text
采购比价项目 revision 3
  → 采购人批准供应商选择
  → procurement.buyer / finance.accountant handoff
  → Finance ledger revision 4
  → CNY 1,250.00 借贷平衡预览
```

对应 fixture 见 [`procurement-to-ledger.md`](./fixtures/procurement-to-ledger.md)，Core 契约测试见 `packages/erp-core/test/cross-plugin.spec.ts`。
